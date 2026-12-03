"""2026년 현장 사진의 안전문 표현을 놓을 수 있는 OSM 승강장 변을 찾는다."""
import json
import math
from pathlib import Path


DATA = Path(__file__).resolve().parents[1] / "src/features/subway/data"
MAX_OFFSET = 4.5
MIN_PARALLEL = math.cos(math.radians(15))


def along_track(a, b, tracks, winding):
    x, y = a
    dx, dy = b[0] - x, b[1] - y
    length = math.hypot(dx, dy)
    if length < 2:
        return False
    # 한가운데만 가까운 굽은 선로, 승강장 뒤쪽에 있는 평행 선로를 제외한다.
    for fraction in (0.2, 0.5, 0.8):
        px, py = x + fraction * dx, y + fraction * dy
        for sx, sy, tx, ty, norm in tracks:
            if abs(dx*tx + dy*ty) < MIN_PARALLEL * length * norm:
                continue
            t = max(0, min(1, ((px-sx)*tx + (py-sy)*ty) / norm**2))
            ox, oy = sx + t*tx - px, sy + t*ty - py
            if (dx*oy - dy*ox) * winding < 0 and math.hypot(ox, oy) <= MAX_OFFSET:
                break
        else:
            return False
    return True


def generate():
    photos = json.loads((DATA / "station-photos-2026.json").read_text())
    photographed = {s for p in photos if p.get("platform", {}).get("screenDoors") for s in p["stations"]}
    registered = json.loads((DATA/"registered-platforms.json").read_text())["stations"]
    eligible = photographed | {sid for sid,row in registered.items() if row["confirmedScreenRefs"]}
    sources = {}
    for filename in DATA.glob("osm-subway-line-*.json"):
        data = json.loads(filename.read_text())
        for s in data["stations"]:
            if s["id"] in eligible:
                sources[s["id"]] = data["route"]["pathSegments"]
    for filename in (DATA.parents[1] / "travel-time/data/regional").glob("*.json"):
        line = json.loads(filename.read_text())
        for run in line["runs"]:
            if not run["approx"]:
                for stop in (run["from"], run["to"]):
                    if stop in eligible:
                        sources.setdefault(stop, []).append(run["path"])
    output = {}
    official_edges = {}
    facilities = json.loads((DATA / "station-facilities.json").read_text())
    regional = json.loads((DATA / "regional-facilities.json").read_text())
    for f in facilities["features"] + regional["features"]:
        p = f["properties"]
        station_ids = [f"osm-node-{n}" for n in p["stations"]] + p.get("regional", regional["shared"].get(p["osm"], []))
        if p["kind"] != "platform" or len(station_ids) != 1 or p["basis"] == "nearby":
            continue
        sid=station_ids[0]
        record=registered.get(sid)
        refs=[s.strip() for s in p["ref"].split(";") if s.strip()]
        confirmed=record and (record["allScreens"] or (refs and all(ref in record["confirmedScreenRefs"] for ref in refs)))
        if sid not in photographed and not confirmed:continue
        paths = sources.get(sid)
        if not paths or f["geometry"]["type"] != "Polygon":
            continue
        ring = f["geometry"]["coordinates"][0]
        lon, lat = ring[0]
        east = 111320 * math.cos(math.radians(lat))
        def local(point):
            return ((point[0]-lon)*east, (point[1]-lat)*111320)
        xy = list(map(local, ring))
        xs, ys = zip(*xy)
        west, south, east_bound, north = min(xs)-5, min(ys)-5, max(xs)+5, max(ys)+5
        tracks = []
        for path in paths:
            points = list(map(local, path))
            for (x, y), (bx, by) in zip(points, points[1:]):
                if max(x,bx) < west or min(x,bx) > east_bound or max(y,by) < south or min(y,by) > north:
                    continue
                dx, dy = bx-x, by-y
                if math.hypot(dx,dy) > 0:
                    tracks.append((x,y,dx,dy,math.hypot(dx,dy)))
        winding = sum(a[0]*b[1] - a[1]*b[0] for a,b in zip(xy, xy[1:]))
        edges = [i for i,(a,b) in enumerate(zip(xy, xy[1:])) if along_track(a,b,tracks,winding)]
        if edges:
            if sid in photographed:output[p["osm"]] = edges
            elif confirmed:official_edges[p["osm"]] = edges
    (DATA / "photo-platform-edges-2026.json").write_text(json.dumps(output, separators=(",", ":"))+"\n")
    (DATA / "registered-platform-edges.json").write_text(json.dumps(official_edges, separators=(",", ":"))+"\n")


if __name__ == "__main__":
    generate()
