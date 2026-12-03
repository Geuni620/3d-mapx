"""고가 역사의 OSM 외곽과 같은 노선의 선로가 만나는 곳에만 열차 통과구를 낸다.

uv run --with shapely scripts/generate-elevated-station-shells.py
"""
import json
import math
import subprocess
from pathlib import Path

from shapely import STRtree, get_parts
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import substring, unary_union

ROOT = Path(__file__).resolve().parents[1] / "src/features"
DATA = ROOT / "subway/data"
# 수도권 범위의 미터 평면. 벽 두께와 통과구 여유는 모형 치수다.
EAST = 111320 * math.cos(math.radians(37.5))
NORTH = 111320


def read(path):
    return json.loads(path.read_text())


def meters(point):
    return ((point[0] - 127) * EAST, (point[1] - 37.5) * NORTH)


def geographic(point):
    return [round(127 + point[0] / EAST, 8), round(37.5 + point[1] / NORTH, 8)]


def polygons(geometry):
    return [[[geographic(p) for p in ring.coords] for ring in [poly.exterior, *poly.interiors]]
            for poly in get_parts(geometry) if poly.geom_type == "Polygon" and poly.area > .015]


def rail_levels():
    structures = read(DATA / "station-structures.json")
    registers = read(DATA / "registered-platforms.json")["stations"]
    heights = {}
    for station in structures.keys() | registers.keys():
        record = structures.get(station, {})
        depth = record.get("depth")
        levels = registers.get(station, {}).get("levels", [])
        if depth is not None:
            if depth <= -4 or (depth < 0 and record.get("floor") == "고가"):
                heights[station] = -record["railDepth"] if record.get("railDepth") is not None else -depth - 1.1
        elif len(levels) == 1 and levels[0] > 1:
            heights[station] = (levels[0] - 1) * 3.5 - 1.1
    return heights


def network():
    station_lines, trees = {}, {}
    for file in sorted(DATA.glob("osm-subway-line-*.json")):
        source = read(file)
        line = str(source["route"]["lineNumber"])
        for station in source["stations"]:
            station_lines[station["id"]] = line
        paths = [r["path"] for r in source.get("serviceRoutes", [])] or source["route"]["pathSegments"]
        trees[line] = track_tree(paths)
    for file in sorted((ROOT / "travel-time/data/regional").glob("*.json")):
        source = read(file)
        line = source["id"]
        for station in source["stations"]:
            station_lines[station["id"]] = line
        trees[line] = track_tree(r["path"] for r in source["runs"] if not r["approx"])
    return station_lines, trees


def track_tree(paths):
    # 중복 운행계통의 동일한 선분은 한 번만 쓴다.
    edges = {tuple(sorted((tuple(a), tuple(b)))) for path in paths for a, b in zip(path, path[1:]) if a != b}
    return STRtree([LineString([meters(a), meters(b)]) for a, b in sorted(edges)])


def paired_platform_tracks(features, heights):
    source = read(DATA / "osm-subway-line-2.json")
    ranges = read(DATA / "track-positions.json")["network"]["2"]
    locks = [stop["coordinate"] for r in source["serviceRoutes"] for stop in r["stops"]]
    for path, sections in zip(source["route"]["pathSegments"], ranges):
        if path:
            locks.extend([path[0], path[-1], *(path[index] for index, _ in sections)])
    loops = [r["path"] for r in source["serviceRoutes"] if r["direction"] in ("inner-loop", "outer-loop")]
    # 시간표와 같은 보간 함수를 사용한다. 원본 꼭짓점과 차량 진행선은 곡선에서 달라질 수 있다.
    export = """
import fs from 'node:fs';
import {createRailCurve} from './src/features/subway/rail-curves.ts';
const {paths, locks} = JSON.parse(fs.readFileSync(0, 'utf8'));
const fixed = new Set(locks.map(p => p.join(',')));
process.stdout.write(JSON.stringify(paths.map(p => createRailCurve(p, fixed).points)));
"""
    curves = subprocess.run(["node", "--input-type=module", "-e", export], cwd=ROOT.parents[1],
                            input=json.dumps({"paths": loops, "locks": locks}), text=True, capture_output=True, check=True)
    loops = [LineString([meters(p) for p in path]) for path in json.loads(curves.stdout)]
    by_station, edges = {}, {}
    for station in source["stations"]:
        if station["id"] not in heights:
            continue
        platforms = {f["properties"]["osm"]: Polygon([meters(p) for p in f["geometry"]["coordinates"][0]])
                     for f in features if f["properties"]["kind"] == "platform" and f["geometry"]["type"] == "Polygon"
                     and station["osmNodeId"] in f["properties"]["stations"] and f["properties"]["basis"] != "nearby"}
        if len(platforms) != 2:
            continue
        sides = [min(platforms, key=lambda osm: platforms[osm].distance(line)) for line in loops]
        if len(set(sides)) != 2 or any(platforms[osm].distance(line) > 3 for osm, line in zip(sides, loops)):
            continue
        rails, aprons = [], []
        for osm, line in zip(sides, loops):
            polygon = platforms[osm]
            positions = [line.project(Point(p)) for p in polygon.exterior.coords]
            start, end = min(positions), max(positions)
            path = substring(line, max(0, start-30), min(line.length, end+30))
            for gauge in [-.7175, .7175]:
                rails.extend(polygons(path.offset_curve(gauge).buffer(.065, cap_style="flat")))
            for a, b in [(max(0, start-30), start+5), (end-5, min(line.length, end+30))]:
                aprons.append(substring(line, a, b).buffer(2.52, cap_style="flat"))
            # 원본 면·정점 번호는 유지하고, 차폭과 겹치는 승강장 변의 표시 위치만 조정한다.
            # 양쪽 운행선이 갈라지거나 승강장이 여러 개인 역에는 이를 일반화하지 않는다.
            ring, normals = [], []
            for p in polygon.exterior.coords:
                rail = path.interpolate(path.project(Point(p)))
                dx, dy = p[0]-rail.x, p[1]-rail.y
                d = math.hypot(dx, dy)
                correction = max(0, 1.74-d)/d if d > .05 else 0
                ring.append((p[0]+dx*correction, p[1]+dy*correction))
                normals.append((dx/d,dy/d) if .05 < d < 3.6 else (0,0))
            # 긴 직선 변 사이로 선로가 휘어 들어오면 양 끝 정점만으로는 차폭 여유가 부족하다.
            for _ in range(24):
                shortfall = 1.74 - Polygon(ring).distance(path)
                if shortfall < .005:
                    break
                step = min(shortfall + .01, .15)
                ring = [(x+step*nx, y+step*ny) for (x,y),(nx,ny) in zip(ring,normals)]
            edges[osm] = [[geographic(p) for p in ring]]
        by_station[station["id"]] = {"rails": rails, "approaches": polygons(unary_union(aprons))}
    return {"stations": by_station, "platforms": edges}


def generate():
    station_lines, trees = network()
    heights = rail_levels()
    extra = read(DATA / "regional-facilities.json")
    features = read(DATA / "station-facilities.json")["features"] + extra["features"]
    models = read(DATA / "station-sites-2026.json")
    bespoke = {f"way/{s['way']}" for s in models if s.get("way") and s["kind"] in ("building", "viaduct", "elevated")}
    bespoke.add("way/946455007")
    index, walls = [], {}
    for item in features:
        props = item["properties"]
        osm = props["osm"]
        if props["kind"] != "building" or osm in bespoke or item["geometry"]["type"] != "Polygon":
            continue
        owners = {f"osm-node-{n}" for n in props["stations"]} | set(props.get("regional", [])) | set(extra["shared"].get(osm, []))
        rings = item["geometry"]["coordinates"]
        polygon = Polygon([meters(p) for p in rings[0]], [[meters(p) for p in hole] for hole in rings[1:]])
        if not polygon.is_valid:
            polygon = polygon.buffer(0)
        tracks = []
        crossed = []
        for station in sorted(owners & heights.keys()):
            tree = trees[station_lines[station]]
            nearby = tree.geometries.take(tree.query(polygon.buffer(10)))
            if not len(nearby):
                continue
            path = unary_union(nearby)
            if path.intersection(polygon).length > 12 and path.intersects(polygon.boundary):
                crossed.append(station)
                tracks.append(path)
        if not tracks:
            continue
        corridors = unary_union(tracks).buffer(3.2)
        facade = polygon.difference(polygon.buffer(-.28)).difference(corridors)
        sections = polygons(facade)
        if not sections:
            continue
        w, s, e, n = polygon.bounds
        bounds = [*geographic((w, s)), *geographic((e, n))]
        owner = max(crossed, key=heights.get)
        index.append({"osm": osm, "station": owner, "bounds": bounds,
                      "occupancy": round(polygon.area / box(w, s, e, n).area, 5)})
        walls[osm] = sections
    tracks = paired_platform_tracks(features, heights)
    for name, content in [("elevated-station-shells", index), ("elevated-station-walls", walls),
                          ("elevated-platform-tracks", tracks)]:
        (DATA / f"{name}.json").write_text(json.dumps(content, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    generate()
