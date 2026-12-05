"""수도권 길찾기용 OSM 도로 조각을 생성한다. 사용법: python generate-street-network.py korea.osm.pbf"""
import gzip
import json
import struct
import sys
from collections import defaultdict
from pathlib import Path

import osmium


OUT = Path(__file__).resolve().parents[1] / "public/street-network"
WALK, CAR, REVERSE_CAR, BIKE, REVERSE_BIKE = 1, 2, 4, 8, 16
STREETS = set("residential living_street unclassified service tertiary secondary primary trunk motorway road".split())
PATHS = set("footway pedestrian steps path cycleway track".split())
DENIED = {"no", "private", "customers", "permit", "agricultural", "forestry"}


def directions(tags, key, allowed, forward, reverse):
    if not allowed:
        return 0
    one = tags.get(key, tags.get("oneway", "yes" if tags.get("junction") == "roundabout" else "no"))
    if one in {"yes", "1", "true"}:
        return forward
    if one == "-1":
        return reverse
    return forward | reverse


def flags(tags):
    road = tags["highway"].removesuffix("_link")
    if road not in STREETS | PATHS or tags.get("area") == "yes":
        return 0
    access = tags.get("access", "yes")
    vehicle = tags.get("vehicle", access)
    walk = tags.get("foot", access if road not in {"motorway", "trunk", "cycleway"} else "no") not in DENIED
    drive = tags.get("motorcar", tags.get("motor_vehicle", vehicle if road in STREETS else "no")) not in DENIED
    bike = tags.get("bicycle", vehicle if road not in {"motorway", "trunk", "footway", "steps", "pedestrian"} else "no") not in DENIED
    modes = (WALK if walk else 0) | directions(tags, "oneway:motor_vehicle", drive, CAR, REVERSE_CAR)
    modes |= directions(tags, "oneway:bicycle", bike, BIKE, REVERSE_BIKE)
    if not modes:
        return 0
    rank = 0 if road in {"motorway", "trunk"} else 1 if road in {"primary", "secondary"} else 2 if road in {"tertiary", "unclassified"} else 3
    return modes | (rank << 5)


def generate(source):
    OUT.mkdir(exist_ok=True)
    tiles = defaultdict(bytearray)
    ids = {}
    def index(node):
        return ids.setdefault(node.ref, len(ids))

    reader = osmium.FileProcessor(source).with_locations().with_filter(osmium.filter.KeyFilter("highway"))
    for way in reader:
        if not way.is_way() or len(way.nodes) < 2:
            continue
        first = way.nodes[0]
        if not first.location.valid() or not (126.1 <= first.lon <= 128 and 36.7 <= first.lat <= 38.3):
            continue
        modes = flags(way.tags)
        if not modes:
            continue
        # 교차로는 좌표 일치가 아니라 OSM 노드 ID가 같을 때만 연결한다.
        previous = None
        for node in way.nodes:
            if not node.location.valid():
                previous = None
                continue
            current = (index(node), round(node.lon * 100000), round(node.lat * 100000))
            if previous and current[0] != previous[0]:
                tile = ((previous[1] + current[1]) // 50000, (previous[2] + current[2]) // 50000)
                tiles[tile].extend(struct.pack("<iiiiiiB", *previous, *current, modes))
            previous = current
    for (x, y), edges in sorted(tiles.items()):
        (OUT / f"{x}-{y}.bin.gz").write_bytes(gzip.compress(edges, compresslevel=6, mtime=0))
    stamp = osmium.io.Reader(source).header().get("osmosis_replication_timestamp")
    (OUT / "index.json").write_text(json.dumps({
        "source": "https://download.geofabrik.de/asia/south-korea.html", "license": "ODbL",
        "timestamp": stamp, "tiles": [f"{x}-{y}" for x, y in sorted(tiles)],
    }, indent=2) + "\n")
    print(f"{len(tiles)} tiles, {len(ids)} nodes", flush=True)


if __name__ == "__main__":
    generate(sys.argv[1])
