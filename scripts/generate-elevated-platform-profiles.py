"""고가 승강장의 지도용 레일 기준면과 양 끝만 추출한다. 원본 심도와 층수 자료는 그대로 둔다."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import runpy
import tempfile


SCRIPTS = Path(__file__).resolve().parent
DATA = SCRIPTS.parent / "src/features/subway/data"
Station = runpy.run_path(str(SCRIPTS / "generate-platform-berths.py"))["Station"]
fetch_elements = runpy.run_path(str(SCRIPTS / "generate-track-positions.py"))["fetch_elements"]


def read(name):
    return json.loads((DATA / f"{name}.json").read_text())


def raised_track_nodes(networks, cache):
    # 역층만으로 선로 높이를 확정할 수 없다. 같은 역점에 연결된 철도 way의 구조 태그로 대조한다.
    relations = {rid for network in networks for rid in network["route"]["osmRelationIds"]}
    ways = {int(m.get("ref")) for rel in fetch_elements("relation", relations, cache)
            for m in rel.findall("member") if m.get("type") == "way"}
    raised = set()
    for way in fetch_elements("way", ways, cache):
        tags = {t.get("k"): t.get("v") for t in way.findall("tag")}
        if tags.get("railway") not in {"subway", "rail", "light_rail"} or tags.get("tunnel", "no") != "no":
            continue
        if (tags.get("bridge", "no") != "no" or tags.get("embankment") == "yes"
                or tags.get("location") in {"elevated", "overhead"}):
            raised.update(int(n.get("ref")) for n in way.findall("nd"))
    return raised


def generate(cache):
    cache.mkdir(parents=True, exist_ok=True)
    networks = [read(f"osm-subway-line-{n}") for n in range(1, 9)]
    raised = raised_track_nodes(networks, cache)
    structures = read("station-structures")
    registers = read("registered-platforms")["stations"]
    areas = read("station-public-metrics")["stations"]
    outlines = defaultdict(list)
    shells = defaultdict(list)
    owners = {s["osm"]: s["station"] for s in read("elevated-station-shells")}
    for item in read("station-facilities")["features"] + read("regional-facilities")["features"]:
        props = item["properties"]
        if item["geometry"]["type"] != "Polygon":
            continue
        ring = item["geometry"]["coordinates"][0][:-1]
        if props["kind"] == "platform" and props["basis"] != "nearby":
            for node in props["stations"]:
                outlines[node].extend(ring)
        elif props["osm"] in owners:
            shells[owners[props["osm"]]].extend(ring)

    profiles = {}
    for network in networks:
        for row in network["stations"]:
            key, node = row["id"], row["osmNodeId"]
            source = structures.get(key, {})
            depth = source.get("depth")
            levels = registers.get(key, {}).get("levels", [])
            if depth is not None and (depth <= -4 or (depth < 0 and source["floor"] == "고가")):
                rail = -source["railDepth"] if source.get("railDepth") is not None else -depth - 1.1
            elif depth is None and len(levels) == 1 and levels[0] > 1 and node in raised:
                # 건물의 기존 층고 모형과 같은 표시값이다. 미터 단위 실측값으로 보관하지 않는다.
                rail = (levels[0] - 1) * 3.5 - 1.1
            else:
                continue
            profile = {"rail": rail}
            points = outlines[node] + shells[key]
            if points:
                station = Station(row, network["route"]["pathSegments"])
                dx, dy = station.axis

                def along(p):
                    x, y = station.local(p)
                    return x * dx + y * dy

                profile["ends"] = [min(points, key=along), max(points, key=along)]
            if not outlines[node]:
                profile["area"] = areas.get(key, {}).get("platformArea")
            profiles[key] = profile
    (DATA / "elevated-platform-profiles.json").write_text(
        json.dumps(profiles, separators=(",", ":"), sort_keys=True) + "\n"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "3d-mapx-track-osm")
    generate(parser.parse_args().cache)
