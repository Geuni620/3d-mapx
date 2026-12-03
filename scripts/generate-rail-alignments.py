"""대한민국 OSM PBF에서 사업명으로 식별되는 추가 철도 선형과 원본 way 번호를 보존한다.

uv run --with osmium scripts/generate-rail-alignments.py south-korea-latest.osm.pbf
"""
import argparse
import json
from pathlib import Path

import osmium


def generate(pbf):
    projects = {"옥정포천선": "okjeong-pocheon", **{f"동탄트램 {i}호선": "dongtan-tram" for i in (1, 2, 3)}}
    ways = {key: [] for key in sorted(set(projects.values()))}
    planned = osmium.filter.TagFilter(("railway", "construction"), ("railway", "proposed"))
    for way in osmium.FileProcessor(pbf).with_locations().with_filter(planned):
        project = projects.get(way.tags.get("name"))
        if project and way.is_way():
            path = [[round(node.lon, 6), round(node.lat, 6)] for node in way.nodes]
            ways[project].append({"way": way.id, "path": path})
    if not all(ways.values()):
        raise ValueError("사업명과 일치하는 OSM 선형을 확인하세요.")
    output = Path(__file__).resolve().parents[1] / "src/features/atlas/data/rail-alignments.json"
    output.write_text(json.dumps(ways, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    generate(parser.parse_args().pbf)
