"""방향별 선로에 OSM 승강장 외곽 또는 지도에 그리는 대표 승강장 양 끝을 투영한다."""
import bisect
import json
import math
import struct
from collections import defaultdict
from functools import cached_property
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "src/features/subway/data"
WINDOW_METERS = 650


def read(name):
    return json.loads((DATA / f"{name}.json").read_text())


def distance(a, b):
    lon, lat, other_lon, other_lat = map(math.radians, (*a, *b))
    v = math.sin((other_lat-lat)/2)**2 + math.cos(lat)*math.cos(other_lat)*math.sin((other_lon-lon)/2)**2
    return 12742017.6 * math.asin(min(1, math.sqrt(v)))


class Station:
    def __init__(self, row, paths):
        self.point = (row["longitude"], row["latitude"])
        self.east = 111320 * math.cos(math.radians(self.point[1]))
        self.paths = paths
        self.polygons = []
        self.has_polygon = False
        self.node = row["osmNodeId"]

    def local(self, point):
        return (point[0]-self.point[0])*self.east, (point[1]-self.point[1])*111320

    @cached_property
    def axis(self):
        # station-map-geometry.stationBearing과 같은 역점·노선·선분 순서다.
        best = math.inf
        axis = None
        for path in self.paths:
            for a, b in zip(path, path[1:]):
                x, y = self.local(a)
                dx, dy = (b[0]-a[0])*self.east, (b[1]-a[1])*111320
                square = dx*dx + dy*dy
                if square < .04:
                    continue
                t = max(0, min(1, -(x*dx+y*dy)/square))
                offset = (x+t*dx)**2 + (y+t*dy)**2
                if offset < best:
                    best = offset
                    axis = dx / math.sqrt(square), dy / math.sqrt(square)
        return axis


def project(point, segments):
    px, py = point
    best = (math.inf, 0)
    for x, y, dx, dy, start, length in segments:
        t = max(0, min(1, ((px-x)*dx+(py-y)*dy)/(dx*dx+dy*dy)))
        best = min(best, (math.hypot(px-x-t*dx, py-y-t*dy), start+t*length))
    return best


def schematic_anchor(station, segments):
    # 실제 길이는 렌더러가 station-platform-span.schematicPlatformSize에서 한 번만 결정한다.
    if not station.axis:
        return None
    offset, measure = project((0, 0), segments)
    if offset > 32:
        return None
    _, _, dx, dy, _, _ = segment_at(measure, segments)
    ax, ay = station.axis
    alignment = (dx*ax+dy*ay) / math.hypot(dx, dy)
    if abs(alignment) < .85:
        return None
    direction = 1 if alignment > 0 else -1
    return [round(measure, 3), station.node, round(math.atan2(direction*ax, direction*ay), 6)]


def surveyed_span(station, nominal, segments):
    candidates = []
    for osm, ring in station.polygons:
        projections = [project(station.local(p), segments) for p in ring[:-1]]
        offsets, positions = zip(*projections)
        lo, hi = min(positions), max(positions)
        mean = sum(offsets) / len(offsets)
        # 광명 5·6번처럼 4량 셔틀이 쓰는 400m 이상의 긴 플랫폼도 있다.
        if (lo-35 <= nominal <= hi+35 and 0 < hi-lo <= 550 and
                min(offsets) <= 12 and max(offsets) < 50 and mean <= 24):
            candidates.append((mean, round(lo, 2), round(hi, 2), osm))
    if candidates:
        _, lo, hi, osm = min(candidates)
        return [lo, hi, osm]


def segment_at(measure, segments):
    return min(segments, key=lambda s: max(s[4]-measure, measure-s[4]-s[5], 0))


def end_plane(measure, station, segments):
    x, y, dx, dy, start, length = segment_at(measure, segments)
    t = (measure-start)/length
    lng = station.point[0] + (x+t*dx)/station.east
    lat = station.point[1] + (y+t*dy)/111320
    return [round(lng, 9), round(lat, 9), round(math.atan2(dx, dy), 6)]


def spans(path, stops, stations, closed=False):
    measures = [0.0]
    for a, b in zip(path, path[1:]):
        measures.append(measures[-1]+distance(a, b))
    total = measures[-1]
    result = {}
    for stop in sorted(stops):
        i = max(0, min(len(path)-2, bisect.bisect_right(measures, stop)-1))
        t = (stop-measures[i]) / max(.00001, measures[i+1]-measures[i])
        point = [a+(b-a)*t for a, b in zip(path[i], path[i+1])]
        nearby = sorted(((math.hypot(*s.local(point)), s) for s in stations), key=lambda v: v[0])
        if nearby[0][0] > 400 or (len(nearby) > 1 and nearby[1][0]-nearby[0][0] < 35):
            continue
        station = nearby[0][1]
        segments = []
        for shift in ([-total, 0, total] if closed else [0]):
            lo = max(0, bisect.bisect_left(measures, stop-shift-WINDOW_METERS)-1)
            hi = min(len(path)-1, bisect.bisect_right(measures, stop-shift+WINDOW_METERS))
            for j in range(lo, hi):
                x, y = station.local(path[j])
                u, v = station.local(path[j+1])
                dx, dy = u-x, v-y
                length = measures[j+1]-measures[j]
                if length <= .00001:
                    continue
                # 운행 관계가 역 정차점에서 잘려도 승강장 안쪽은 양 끝 선분의 접선으로 이어진다.
                start = measures[j]+shift
                before = WINDOW_METERS/length if not closed and measures[j] == 0 else 0
                after = WINDOW_METERS/length if not closed and measures[j+1] == total else 0
                factor = 1+before+after
                segments.append((x-before*dx, y-before*dy, factor*dx, factor*dy,
                                 start-before*length, factor*length))
        if station.has_polygon:
            berth = surveyed_span(station, stop, segments)
            if berth:
                lo, hi, _ = berth
                result[f"{stop:.2f}"] = [*berth, *(end_plane(d, station, segments) for d in (lo, hi))]
        else:
            anchor = schematic_anchor(station, segments)
            if anchor:
                result[f"{stop:.2f}"] = anchor
    return result


def cab_envelope(line):
    """배포 GLB의 -Z가 진행 방향이다. 앞쪽 횡단면에 닿을 수 있는 실제 꼭짓점만 남긴다."""
    asset = (DATA.parents[3]/f"public/rolling-stock/line-{line}.glb").read_bytes()
    header_length = struct.unpack_from("<I", asset, 12)[0]
    model = json.loads(asset[20:20+header_length])
    cab = next(node for node in model["nodes"] if node["name"] == "cab")
    points = set()
    for index in cab["children"]:
        node = model["nodes"][index]
        for primitive in model["meshes"][node["mesh"]]["primitives"]:
            accessor = model["accessors"][primitive["attributes"]["POSITION"]]
            view = model["bufferViews"][accessor["bufferView"]]
            start = 28+header_length+view.get("byteOffset", 0)+accessor.get("byteOffset", 0)
            stride = view.get("byteStride", 12)
            for i in range(accessor["count"]):
                x, y, z = struct.unpack_from("<fff", asset, start+i*stride)
                points.add((x, -z, y))
    exposed = set()
    for side in (-1, 1):
        for up in (-1, 1):
            frontier = []
            for x, y, z in sorted(points, key=lambda p: (p[1], side*p[0], up*p[2]), reverse=True):
                u, v = side*x, up*z
                if any(a >= u and b >= v for a, b in frontier):
                    continue
                frontier = [(a, b) for a, b in frontier if a > u or b > v]
                frontier.append((u, v))
                exposed.add((x, y, z))
    return [[round(v, 6) for v in p] for p in sorted(exposed)]


def path_joins(timetable):
    # 한 운행이 다른 OSM 관계로 이어질 때 정차 중 승강장을 바꾸지 않도록 실제 공통 선분에서 넘긴다.
    paths = timetable["paths"]
    legs = timetable["legs"]
    measures = []
    for path in paths:
        length = [0]
        for a, b in zip(path, path[1:]):
            length.append(length[-1]+distance(a, b))
        measures.append(length)
    pairs = {(a[0], b[0]) for pattern in timetable["patterns"] for a, b in zip(pattern, pattern[1:])
             if legs[a[0]][0] != legs[b[0]][0]}
    joins = {}
    for before, after in pairs:
        p, _, stop = legs[before]
        q, departure, end = legs[after]
        edges = {(tuple(a), tuple(b)): d for a, b, d in zip(paths[p], paths[p][1:], measures[p][1:])
                 if stop-300 < d < stop+1200}
        options = []
        for a, b, d in zip(paths[q], paths[q][1:], measures[q][1:]):
            previous = edges.get((tuple(a), tuple(b)))
            if previous is not None and departure-300 < d < min(end-200, departure+1200):
                options.append((abs(d-departure-300), round(previous, 5), round(d, 5)))
        if options:
            _, previous, following = min(options)
            joins[f"{before}:{after}"] = [previous, following]
    return joins


# 전체 길이와 방향별 선로를 대조한 미등록 역만 대상으로 한다.
STRAIGHT_STATIONS = {
    355173451,    # 6호선 버티고개
    5916874385,   # 6호선 응암
    5935738062,   # 2호선 시청
    6033544418,   # 3호선 동대입구
    6041674922,   # 6호선 연신내
    6048954854,   # 7호선 장승배기
}
CURVED_STATIONS = {5937884722, 3429566621}  # 2호선 신촌, 6호선 합정
CURVE_STEP = 10


def schematic_axes(out, routes, by_id):
    headings = defaultdict(dict)
    profiles = defaultdict(dict)
    for key, records in out.items():
        entries = [entry for entry in records.values() if len(entry) == 3 and
                   entry[1] in STRAIGHT_STATIONS | CURVED_STATIONS]
        if not entries:
            continue
        path, closed = routes[key]
        measures = [0.0]
        for a, b in zip(path, path[1:]):
            measures.append(measures[-1] + distance(a, b))
        total = measures[-1]

        def sample(measure):
            if closed:
                measure %= total
            i = min(len(path)-2, max(0, bisect.bisect_right(measures, measure)-1))
            f = (measure-measures[i]) / (measures[i+1]-measures[i])
            return [a + f*(b-a) for a, b in zip(path[i], path[i+1])]

        for center, node, heading in entries:
            station = by_id[node]
            if station.has_polygon:
                continue
            ax, ay = station.axis
            sign = 1 if math.sin(heading)*ax + math.cos(heading)*ay > 0 else -1
            lo, hi = center-100, center+100
            if not closed:
                lo, hi = max(0, lo), min(total, hi)
            if hi-lo < 50:
                continue
            start, end = station.local(sample(lo)), station.local(sample(hi))
            dx, dy = sign*(end[0]-start[0]), sign*(end[1]-start[1])
            length = math.hypot(dx, dy)
            # 같은 선로를 공유하는 중복 운행 관계가 축을 한쪽으로 끌어당기지 않게 한다.
            ends = tuple(round(v, 1) for point in ([start, end] if sign > 0 else [end, start]) for v in point)
            headings[node][ends] = (dx/length, dy/length)
            if node in CURVED_STATIONS and (closed or (center >= 120 and center+120 <= total)):
                points = [station.local(sample(center+sign*d)) for d in range(-120, 121, CURVE_STEP)]
                profiles[node][ends] = points, sign

    axes = {}
    for node, directions in headings.items():
        dx, dy = map(sum, zip(*directions.values()))
        heading = math.atan2(dx, dy)
        if any(x*math.sin(heading) + y*math.cos(heading) < .85 for x, y in directions.values()):
            continue
        axis = {"bearing": round(math.degrees(heading), 6)}
        if node in CURVED_STATIONS:
            traces = list(profiles[node].values())
            if {sign for _, sign in traces} != {-1, 1}:
                continue
            sections = list(zip(*(points for points, _ in traces)))
            # 양방향이 실제 점을 갖고 역 구간 내내 나란한 경우만 공통 곡선을 사용한다.
            if max(math.dist(a, b) for section in sections for a in section for b in section) > 16:
                continue
            centers = [(sum(x for x, _ in section)/len(section), sum(y for _, y in section)/len(section))
                       for section in sections]
            cx, cy = centers[len(centers)//2]
            points = []
            for i, ((x, y), section) in enumerate(zip(centers, sections)):
                # 곡선 안쪽 선로도 같은 유효 길이를 갖도록 두 선로의 같은 누적거리 중 더 먼 단면을 쓴다.
                before = centers[max(0, i-1)]
                after = centers[min(len(centers)-1, i+1)]
                tx, ty = after[0]-before[0], after[1]-before[1]
                length = math.hypot(tx, ty)
                tx, ty = tx/length, ty/length
                x, y = x-cx, y-cy
                reaches = [0, *((east-x)*tx + (north-y)*ty for east, north in section)]
                correction = min(reaches) if i < len(centers)//2 else max(reaches)
                if i == len(centers)//2:
                    correction = 0
                points.append([round(x+tx*correction, 3), round(y+ty*correction, 3)])
            axis["points"] = points
        axes[f"osm-node-{node}"] = axis

    for records in out.values():
        for entry in records.values():
            if len(entry) != 3:
                continue
            axis = axes.get(f"osm-node-{entry[1]}")
            if axis:
                heading = math.radians(axis["bearing"])
                if math.cos(heading-entry[2]) < 0:
                    heading += math.pi
                entry[2] = round(math.atan2(math.sin(heading), math.cos(heading)), 6)
    return {"stepMeters": CURVE_STEP, "stations": axes}


def seoul_origin_predecessor(timetable, lines, out, station):
    paths = timetable["paths"]
    origins = [p for p, line in lines.items() if line == 1 and paths[p][0] == list(station.point)
               and "0.00" not in out[f"t{p}"]]
    result = {}
    for target in origins:
        matches = []
        for p, line in sorted(lines.items()):
            if line != 1 or p == target:
                continue
            path = paths[p]
            for i in range(1, len(path)-2):
                if path[i:i+3] != paths[target][:3]:
                    continue
                measure = sum(distance(a, b) for a, b in zip(path[:i], path[1:i+1]))
                berth = out[f"t{p}"].get(f"{measure:.2f}")
                matches.append((p, i, measure, berth))
        if len(matches) < 2 or any(not b or len(b) != 5 or b[2] != "way/1300439434" for _, _, _, b in matches):
            continue
        p, origin, measure, berth = matches[0]
        relative = [round(berth[k]-measure, 2) for k in (0, 1)]
        if any(abs(b[k]-m-relative[k]) > .02 for _, _, m, b in matches for k in (0, 1)):
            continue
        # 시점 뒤로는 모든 통과 관계에서 순서와 좌표가 같은 꼭짓점만 채택한다.
        path = paths[p]
        back, length = 0, 0
        while length < WINDOW_METERS and all(i > back for _, i, _, _ in matches):
            back += 1
            if any(paths[q][i-back] != path[origin-back] for q, i, _, _ in matches):
                back -= 1
                break
            length += distance(path[origin-back], path[origin-back+1])
        if length < -relative[0]:
            continue
        out[f"t{target}"]["0.00"] = [*relative, *berth[2:]]
        result[target] = {"path": p, "first": origin-back, "origin": origin, "measure": round(measure, 6)}
    return result


def main():
    timetable = read("subway-timetable")
    stations = defaultdict(list)
    by_id = {}
    for n in range(1, 9):
        network = read(f"osm-subway-line-{n}")
        for row in network["stations"]:
            station = Station(row, network["route"]["pathSegments"])
            stations[n].append(station)
            by_id[row["osmNodeId"]] = station

    regional = read("regional-facilities")
    for f in [*read("station-facilities")["features"], *regional["features"]]:
        p = f["properties"]
        if p["kind"] != "platform" or f["geometry"]["type"] != "Polygon":
            continue
        for node in p["stations"]:
            if node in by_id:
                by_id[node].has_polygon = True
                if p["basis"] != "nearby":
                    by_id[node].polygons.append((p["osm"], f["geometry"]["coordinates"][0]))
        for key in regional["interchange"].get(p["osm"], {}).get("stations", []):
            if key.startswith("osm-node-") and int(key[9:]) in by_id:
                by_id[int(key[9:])].has_polygon = True

    lines = {}
    for n, pattern in {(v[0], v[3]) for day in timetable["days"].values() for v in day}:
        for leg, *_ in timetable["patterns"][pattern]:
            lines[timetable["legs"][leg][0]] = n
    stops = defaultdict(set)
    for path, start, end in timetable["legs"]:
        stops[path].update((start, end))
    out = {}
    routes = {}
    for path, measures in stops.items():
        if path in lines:
            routes[f"t{path}"] = timetable["paths"][path], False
            out[f"t{path}"] = spans(timetable["paths"][path], measures, stations[lines[path]])
    for route in read("osm-subway-line-2")["serviceRoutes"]:
        if route["direction"] in ("inner-loop", "outer-loop"):
            routes[route["id"]] = route["path"], True
            out[route["id"]] = spans(route["path"], [s["distanceMeters"] for s in route["stops"]], stations[2], True)
    axes = schematic_axes(out, routes, by_id)
    (DATA/"schematic-station-axes.json").write_text(json.dumps(axes, separators=(",", ":"), sort_keys=True)+"\n")
    predecessors = seoul_origin_predecessor(timetable, lines, out, by_id[8675959918])
    data = {"paths": out, "joins": path_joins(timetable), "predecessors": predecessors,
            "cabEnvelopes": {n: cab_envelope(n) for n in stations}}
    (DATA/"platform-berths.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True)+"\n")


if __name__ == "__main__":
    main()
