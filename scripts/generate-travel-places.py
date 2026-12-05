"""OSM에 이름이 등록된 수도권 주거단지의 검색용 대표점을 만든다."""
import gzip
import json
import sys
from pathlib import Path

import osmium

out = Path(__file__).resolve().parents[1] / "public/street-network/places.json.gz"
places = []
for way in osmium.FileProcessor(sys.argv[1]).with_locations().with_filter(osmium.filter.TagFilter(("landuse", "residential"))):
    if not way.is_way() or not way.tags.get("name") or len(way.nodes) < 4:
        continue
    nodes = way.nodes
    if not nodes[0].location.valid() or not (126.1 <= nodes[0].lon <= 128 and 36.7 <= nodes[0].lat <= 38.3):
        continue
    points = [(n.lon, n.lat) for n in nodes if n.location.valid()]
    if len(points) < 4 or points[0] != points[-1]:
        continue
    # 경계 안을 가로지르는 가장 긴 수평 구간의 중점을 공용 대표점으로 쓴다.
    lat = (min(p[1] for p in points) + max(p[1] for p in points)) / 2
    crossings = sorted(x + (lat-y) * (xx-x) / (yy-y) for (x,y),(xx,yy) in zip(points, points[1:])
                       if min(y,yy) <= lat < max(y,yy))
    if len(crossings) < 2:
        continue
    left, right = max(zip(crossings[::2], crossings[1::2]), key=lambda pair: pair[1]-pair[0])
    address = " ".join(way.tags.get(key, "") for key in ["addr:city", "addr:street", "addr:housenumber"]).strip()
    places.append([way.tags["name"], address, round((left+right)/2, 5), round(lat, 5), way.id])
places.sort()
out.parent.mkdir(exist_ok=True)
out.write_bytes(gzip.compress(json.dumps(places, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0))
print(len(places), "places")
