"""고가 역사와 일치하는 OSM 건물 부재와 z14 경계 조각만 추출한다.

uv run --with osmium --with shapely scripts/generate-native-station-fragments.py south-korea.osm.pbf
"""
import argparse
import json
import math
from pathlib import Path

import osmium
from shapely import STRtree
from shapely.geometry import Point, Polygon, box, shape


DATA = Path(__file__).resolve().parents[1] / "src/features/subway/data"
TILES = 2**14
# OpenFreeMap building 레이어의 extent 4096 중 양쪽 64단위가 타일 밖으로 연장된다.
BUFFER = 64 / 4096


def project(lng, lat):
    return ((lng + 180) / 360 * TILES,
            (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * TILES)


def geographic(x, y):
    return [round(x / TILES * 360 - 180, 9),
            round(math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / TILES)))), 9)]


def fragments(owner, osm, polygon):
    rings = [polygon.exterior, *polygon.interiors]
    outer, *holes = [[project(*p) for p in ring.coords] for ring in rings]
    projected = Polygon(outer, holes)
    west, north, east, south = projected.bounds
    for x in range(math.floor(west - BUFFER), math.floor(east + BUFFER) + 1):
        for y in range(math.floor(north - BUFFER), math.floor(south + BUFFER) + 1):
            area = box(x - BUFFER, y - BUFFER, x + 1 + BUFFER, y + 1 + BUFFER)
            if osm == owner and area.covers(projected):
                continue  # 온전한 외곽은 기본 역사 인덱스에 이미 있다.
            clipped = projected.intersection(area)
            for piece in getattr(clipped, "geoms", [clipped]):
                if piece.geom_type != "Polygon" or piece.is_empty:
                    continue
                w, n, e, s = piece.bounds
                if min(e - w, s - n) * 4096 < 3:
                    continue  # 양자화 오차만으로 다른 윤곽과 구별할 수 없는 조각
                # 작은 부재는 꼭짓점의 반올림만으로 점유율이 크게 바뀐다.
                quantized = [[(round((px - x) * 4096), round((py - y) * 4096)) for px, py in r.coords]
                             for r in [piece.exterior, *piece.interiors]]
                tile_polygon = Polygon(quantized[0], quantized[1:])
                if tile_polygon.area == 0:
                    continue
                yield {"shell": owner, "osm": osm, "x": x, "y": y,
                       "bounds": geographic(w, s) + geographic(e, n),
                       "occupancy": round(tile_polygon.area / tile_polygon.envelope.area, 5)}


def generate(pbf):
    read = lambda name: json.loads((DATA / name).read_text())
    owners = {s["osm"] for s in read("elevated-station-shells.json")}
    facilities = read("station-facilities.json")["features"] + read("regional-facilities.json")["features"]
    shells = {f["properties"]["osm"]: shape(f["geometry"]) for f in facilities if f["properties"]["osm"] in owners}
    result = [item for osm, polygon in shells.items() for item in fragments(osm, osm, polygon)]
    ids = list(shells)
    tree = STRtree(list(shells.values()))
    for way in osmium.FileProcessor(pbf).with_locations().with_filter(osmium.filter.KeyFilter("building:part")):
        if not way.is_way() or way.tags.get("building:part") == "no" or not way.is_closed() or len(way.nodes) < 4:
            continue
        first = way.nodes[0].location
        if not first.valid():
            continue
        candidates = tree.query(Point(first.lon, first.lat), predicate="intersects")
        if not len(candidates) or any(not n.location.valid() for n in way.nodes):
            continue
        part = Polygon([(n.lon, n.lat) for n in way.nodes])
        if not part.is_valid:
            continue
        # 외곽 안에 온전히 속하고 외벽 노드를 공유하는 building:part만 같은 건물로 본다.
        nodes = set(part.exterior.coords)
        matches = [ids[i] for i in candidates if shells[ids[i]].covers(part)
                   and len(nodes.intersection(shells[ids[i]].exterior.coords)) >= 2]
        if len(matches) == 1:
            result.extend(fragments(matches[0], f"way/{way.id}", part))
    result.sort(key=lambda r: (r["shell"], r["osm"], r["x"], r["y"], r["bounds"]))
    (DATA / "native-station-fragments.json").write_text(json.dumps(result, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    generate(parser.parse_args().pbf)
