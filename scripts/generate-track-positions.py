"""Match OSM railway structure tags to the checked-in network and timetable edges."""
import argparse
import hashlib
import json
import tempfile
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path
from urllib.request import Request, urlopen

DATA = Path(__file__).resolve().parents[1] / "src/features/subway/data"
API = "https://api.openstreetmap.org/api/0.6"


def fetch_elements(kind, ids, cache):
    ids = sorted(set(ids))
    for start in range(0, len(ids), 350):
        batch = ",".join(map(str, ids[start:start + 350]))
        url = f"{API}/{kind}s?{kind}s={batch}"
        file = cache / f"{kind}-{hashlib.sha256(batch.encode()).hexdigest()}.xml"
        if not file.exists():
            request = Request(url, headers={"User-Agent": "3d-mapx railway map data generator"})
            with urlopen(request, timeout=60) as response:
                raw = response.read()
            ET.fromstring(raw)
            file.write_bytes(raw)
        yield from ET.parse(file).getroot().findall(kind)


def position(tags):
    underground = tags.get("location") in {"underground", "underwater"} or tags.get("tunnel") in {
        "yes", "building_passage", "avalanche_protector",
    }
    surface = tags.get("location") in {"surface", "overground", "overhead", "elevated"} or (
        tags.get("bridge", "no") != "no" or tags.get("embankment") == "yes"
        or tags.get("cutting") == "yes" or tags.get("tunnel") == "no"
    )
    if underground and surface:
        return "unknown"
    if underground:
        return "underground"
    if surface:
        return "surface"
    # 구조 태그가 생략된 일반 철도는 지상으로 추정한다. 층위나 복개만으로는 판정하지 않는다.
    if tags.get("layer", "0") == "0" and not tags.get("location") and not tags.get("tunnel") and not tags.get("covered"):
        return "open"
    return "unknown"


def read_edges(networks, cache, extra_way_ids=()):
    relation_ids = {rid for network in networks for rid in network["route"]["osmRelationIds"]}
    way_ids = {int(m.get("ref")) for relation in fetch_elements("relation", relation_ids, cache)
               for m in relation.findall("member") if m.get("type") == "way"}
    # 시간표가 여객 relation 밖의 연결 선로를 지나면 그 선로의 구조 태그도 함께 읽는다.
    way_ids |= set(extra_way_ids)
    ways = []
    for way in fetch_elements("way", way_ids, cache):
        tags = {t.get("k"): t.get("v") for t in way.findall("tag")}
        if tags.get("railway") in {"subway", "rail", "light_rail"}:
            ways.append(([int(n.get("ref")) for n in way.findall("nd")], position(tags)))
    node_ids = {node for nodes, _ in ways for node in nodes}
    coords = {int(n.get("id")): (float(n.get("lon")), float(n.get("lat")))
              for n in fetch_elements("node", node_ids, cache)}
    edges = defaultdict(set)
    for nodes, kind in ways:
        for a, b in zip(nodes, nodes[1:]):
            edges[tuple(sorted((coords[a], coords[b])))].add(kind)
    return edges


def ranges(path, edges):
    spans = []
    for end, (a, b) in enumerate(zip(path, path[1:]), 1):
        kinds = edges.get(tuple(sorted((tuple(a), tuple(b)))))
        kind = next(iter(kinds)) if kinds and len(kinds) == 1 else "unknown"
        if spans and spans[-1][1] == kind:
            spans[-1][0] = end
        else:
            spans.append([end, kind])
    return spans


def generate(cache, timetable_only=False):
    cache.mkdir(parents=True, exist_ok=True)
    networks = [json.loads(file.read_text()) for file in sorted(DATA.glob("osm-subway-line-*.json"))]
    timetable = json.loads((DATA / "subway-timetable.json").read_text())
    edges = read_edges(networks, cache, timetable.get("connectorWays", []))
    result = {
        "network": {str(n["route"]["lineNumber"]): [ranges(p, edges) for p in n["route"]["pathSegments"]]
                    for n in networks},
        "service": {r["id"]: ranges(r["path"], edges) for n in networks for r in n.get("serviceRoutes", [])},
        "timetable": [ranges(p, edges) for p in timetable["paths"]],
    }
    if timetable_only:
        # 노선 JSON을 최신 OSM으로 바꾸지 않았다면 노선도 구간은 기존 판정을 유지한다.
        # 커밋된 선형과 최신 OSM 노드 좌표가 어긋나면 새 판정이 '구간 미확인'으로 바뀌기 때문이다.
        previous = json.loads((DATA / "track-positions.json").read_text())
        result.update(network=previous["network"], service=previous["service"])
    (DATA / "track-positions.json").write_text(json.dumps(result, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "3d-mapx-track-osm")
    parser.add_argument("--timetable-only", action="store_true", help="시간표 경로 판정만 갱신한다")
    args = parser.parse_args()
    generate(args.cache, args.timetable_only)
