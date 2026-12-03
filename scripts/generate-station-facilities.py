"""Geofabrik 대한민국 PBF의 여객 시설을 기존 1~8호선 역사에 연결한다.

uv run --with osmium scripts/generate-station-facilities.py south-korea-latest.osm.pbf
"""
import argparse
import json
import math
import re
from collections import defaultdict
from pathlib import Path

import osmium


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src/features/subway/data"
# 자양은 고가 역사/승강장과 두 정차 노드, 소요산은 1번 출구 노드가 포함된 역사 외벽을 사진과 대조했다.
REVIEWED_FACILITIES = {946455007: ("building", 6048955206), 946455008: ("platform", 6048955206),
                       946455009: ("platform", 6048955206), 496422723: ("building", 8068257770),
                       191947328: ("building", 5900500305)}


def base_name(name):
    return name.split("(")[0].strip().removesuffix("역").replace(" ", "")


def distance(a, b):
    return math.hypot((a[0] - b[0]) * 88000, (a[1] - b[1]) * 111100)


def generate(pbf):
    stations, routes = {}, {}
    for path in sorted(DATA.glob("osm-subway-line-*.json")):
        network = json.loads(path.read_text())
        stations.update({s["osmNodeId"]: s for s in network["stations"]})
        routes.update(dict.fromkeys(network["route"]["osmRelationIds"], network["route"]["lineNumber"]))

    features, areas = {}, []
    served = defaultdict(set)
    tags = osmium.filter.TagFilter(("railway", "platform"), ("public_transport", "platform"),
        ("railway", "subway_entrance"), ("building", "train_station"), ("railway", "station"),
        ("public_transport", "stop_area"), ("type", "route"))
    for obj in osmium.FileProcessor(pbf).with_locations().with_filter(tags):
        if obj.is_relation():
            if obj.id in routes:
                for member in obj.members:
                    if member.type == "w" and member.role.startswith("platform"):
                        served[("w", member.ref)].add(routes[obj.id])
            if obj.tags.get("public_transport") == "stop_area":
                members = [(m.type, m.ref) for m in obj.members]
                area_stations = [i for t, i in members if t == "n" and i in stations]
                if area_stations:
                    areas.append((area_stations, members))
            continue
        kind = None
        if obj.is_node() and obj.tags.get("railway") == "subway_entrance":
            kind = "entrance"
            coords = [obj.location.lon, obj.location.lat]
        elif obj.is_way():
            if obj.tags.get("railway") == "platform" or (obj.tags.get("public_transport") == "platform"
                    and (obj.tags.get("train") == "yes" or obj.tags.get("subway") == "yes")):
                kind = "platform"
            elif obj.tags.get("building") == "train_station" or (obj.tags.get("railway") == "station"
                    and obj.tags.get("building") not in (None, "no")):
                kind = "building"
            if not kind or len(obj.nodes) < 2 or any(not n.location.valid() for n in obj.nodes):
                continue
            coords = [[round(n.lon, 7), round(n.lat, 7)] for n in obj.nodes]
            if kind == "building" and coords[0] != coords[-1]:
                continue
        if kind:
            features[(obj.type_str(), obj.id)] = (kind, coords, dict(obj.tags))

    linked = defaultdict(set)
    for ids, members in areas:
        for member in members:
            if member in features:
                linked[member].update(ids)

    output = []
    for key, (kind, coords, tags) in features.items():
        points = [coords] if kind == "entrance" else coords
        center = [sum(p[i] for p in points) / len(points) for i in (0, 1)]
        candidates = []
        for sid, s in stations.items():
            offset = distance(center, [s["longitude"], s["latitude"]])
            if offset <= 450:
                candidates.append((offset, sid, s))
        candidates.sort()
        if served[key]:
            candidates = [entry for entry in candidates if entry[2]["lineNumber"] in served[key]]
        if not candidates:
            continue
        explicit = [sid for _, sid, _ in candidates if sid in linked[key]]
        reviewed = REVIEWED_FACILITIES.get(key[1]) if key[0] == "w" else None
        if reviewed and reviewed[0] == kind and any(sid == reviewed[1] for _, sid, _ in candidates):
            ids, basis = [reviewed[1]], "reviewed"
        elif explicit:
            ids, basis = explicit, "stop-area"
        elif served[key]:
            ids, basis = [candidates[0][1]], "route"
        else:
            # 환승역의 다른 노선 승강장을 거리만으로 배정하지 않는다.
            offset, _, nearest = candidates[0]
            nearby = [sid for d, sid, s in candidates if d <= 320 and base_name(s["name"]) == base_name(nearest["name"])]
            if offset > 280 or (kind != "entrance" and base_name(tags.get("name", "")) != base_name(nearest["name"])):
                continue
            ids, basis = nearby, "nearby"
        # 충무로 3호선의 2026-08-31 역이용안내도에 4호선과 공용인 지상 출구 1~8이 표시된다.
        if kind == "entrance" and 6036160335 in ids and tags.get("ref") in set("12345678"):
            ids = sorted(set(ids) | {7171445626})
            basis = "reviewed"
        geometry = (dict(type="Point", coordinates=coords) if kind == "entrance" else
                    dict(type="Polygon", coordinates=[coords]) if coords[0] == coords[-1] and len(coords) >= 4 else
                    dict(type="LineString", coordinates=coords))
        height = tags.get("height", "")
        props = dict(kind=kind, stations=sorted(ids), basis=basis, ref=tags.get("ref", ""),
                     osm=("node/" if key[0] == "n" else "way/") + str(key[1]))
        if kind == "building" and re.fullmatch(r"\d+(\.\d+)?\s*m?", height):
            props["height"] = float(height.rstrip("m "))
        levels = tags.get("building:levels", "")
        if kind == "building" and levels.isdecimal() and 0 < int(levels) <= 100:
            props["levels"] = int(levels)
        output.append(dict(type="Feature", properties=props, geometry=geometry))
    header = osmium.io.Reader(str(pbf)).header()
    payload = dict(type="FeatureCollection", asOf=header.get("osmosis_replication_timestamp")[:10],
                   features=output)
    (DATA / "station-facilities.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"OSM 여객시설 {len(output)}개")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    generate(parser.parse_args().pbf)
