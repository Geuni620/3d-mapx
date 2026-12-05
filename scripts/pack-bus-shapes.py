"""python3 scripts/pack-bus-shapes.py <fetch-bus-shapes.py 캐시 디렉터리> [--tolerance 4]

노선별 도로 형상(서울 getRoutePath, 경기 노선형상)을 버스망의 패턴(방향·구간)마다 잘라
src/features/travel-time/data/bus-shapes.json.gz 로 압축한다. 키나 API는 쓰지 않는다.

형식(version 1):
  networkPatterns: bus-network.json.gz 의 patterns 길이(다르면 앱은 형상을 무시하고 정류장 꺾은선을 쓴다)
  shapes: [patternIndex, coords, anchors][]
    coords  = 1e-5도 정수 [x0, y0, dx1, dy1, ...] 델타 인코딩
    anchors = 패턴의 calls[k] 정류장이 놓인 coords 꼭짓점 번호(비감소). 승차 k~하차 m 구간은 꼭짓점 anchors[k]..anchors[m].
형상과 정류장이 맞지 않는 패턴(정류장 투영 거리 초과)은 빼서 정류장 꺾은선으로 남긴다.
"""

import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "src/features/travel-time/data"
R = 6371008.8
MAX_STOP_GAP = 80.0  # 정류장과 형상 사이 허용 거리(m)
MAX_BAD_SHARE = 0.1  # 허용 거리 넘는 정류장 비율 상한


def to_xy(points, lat0):
    k = math.cos(math.radians(lat0))
    return [(math.radians(x) * R * k, math.radians(y) * R) for x, y in points]


def project(p, a, b):
    ax, ay = a
    dx, dy = b[0] - ax, b[1] - ay
    length = dx * dx + dy * dy
    t = 0.0 if not length else max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / length))
    qx, qy = ax + t * dx, ay + t * dy
    return math.hypot(p[0] - qx, p[1] - qy), t, (qx, qy)


def match(stops, shape, cum):
    """정류장을 형상 위 진행 위치(구간 번호+비율)에 순서대로 놓는다. 반환: [(seg, t, point, gap)] 또는 None."""
    n = len(shape) - 1
    def walk(seg0, t0, first):
        result = []
        seg, t = seg0, t0
        for i, stop in enumerate(stops):
            if i == 0:
                result.append(first)
                continue
            straight = math.hypot(stop[0] - stops[i - 1][0], stop[1] - stops[i - 1][1])
            here = cum[seg] + t * (cum[seg + 1] - cum[seg])
            limit = here + straight * 4 + 1500
            best = None
            s = seg
            while s < n and cum[s] <= limit:
                gap, tt, q = project(stop, shape[s], shape[s + 1])
                if s == seg and tt < t:  # 같은 구간에서는 뒤로 가지 않는다.
                    a, b = shape[s], shape[s + 1]
                    tt, q = t, (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
                    gap = math.hypot(stop[0] - q[0], stop[1] - q[1])
                if best is None or gap < best[3]:
                    best = (s, tt, q, gap)
                elif best[3] < MAX_STOP_GAP / 2 and cum[s] > cum[best[0] + 1] + 300:
                    break  # 가까운 첫 지점을 찾았으면 고리 노선의 나중 재방문 지점으로 건너뛰지 않는다.
                s += 1
            if best is None:
                return None
            result.append(best)
            seg, t = best[0], best[1]
        return result
    # 첫 정류장은 왕복 형상의 반대편 차로에도 가까울 수 있어 가까운 후보 몇 개를 모두 시도한다.
    candidates = sorted((project(stops[0], shape[s], shape[s + 1]) + (s,) for s in range(n)), key=lambda c: c[0])
    tried, best = [], None
    for gap, t, q, s in candidates:
        if gap > MAX_STOP_GAP * 2 or len(tried) >= 6:
            break
        if any(abs(cum[s] - cum[o]) < 200 for o in tried):
            continue
        tried.append(s)
        result = walk(s, t, (s, t, q, gap))
        if result is not None:
            score = sum(min(r[3], 500) for r in result)
            if best is None or score < best[0]:
                best = (score, result)
    return best[1] if best else None


def simplify(points, keep, tolerance):
    """Douglas-Peucker. keep 꼭짓점은 항상 남긴다."""
    marked = [False] * len(points)
    for i in keep:
        marked[i] = True
    marked[0] = marked[-1] = True
    anchors = sorted(set(keep) | {0, len(points) - 1})
    def dp(a, b):
        stack = [(a, b)]
        while stack:
            a, b = stack.pop()
            worst, index = 0.0, -1
            for i in range(a + 1, b):
                gap = project(points[i], points[a], points[b])[0]
                if gap > worst:
                    worst, index = gap, i
            if worst > tolerance:
                marked[index] = True
                stack += [(a, index), (index, b)]
    for a, b in zip(anchors, anchors[1:]):
        dp(a, b)
    return [i for i, m in enumerate(marked) if m]


def pack_pattern(pattern, stops, route_shape, tolerance):
    if len(route_shape) < 2:
        return None, "empty"
    calls = pattern[5]
    lonlat = [stops[c >> 2] for c in calls]
    lat0 = sum(p[1] for p in lonlat) / len(lonlat)
    shape = to_xy(route_shape, lat0)
    dedup = [0]
    for i in range(1, len(shape)):
        if math.hypot(shape[i][0] - shape[dedup[-1]][0], shape[i][1] - shape[dedup[-1]][1]) > 0.5:
            dedup.append(i)
    shape = [shape[i] for i in dedup]
    route_shape = [route_shape[i] for i in dedup]
    if len(shape) < 2:
        return None, "empty"
    cum = [0.0]
    for a, b in zip(shape, shape[1:]):
        cum.append(cum[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    xy = to_xy(lonlat, lat0)
    placed = match(xy, shape, cum)
    if placed is None:
        return None, "unmatched"
    bad = sum(gap > MAX_STOP_GAP for *_, gap in placed)
    if bad > MAX_BAD_SHARE * len(placed) or max(gap for *_, gap in placed) > MAX_STOP_GAP * 4:
        return None, "far"
    # 첫 정류장~끝 정류장 구간의 형상 꼭짓점에 정류장 투영점을 끼워 넣는다.
    points, keep = [], []
    k = 0
    first_seg, last_seg = placed[0][0], placed[-1][0]
    for s in range(first_seg, last_seg + 1):
        if s > first_seg:
            points.append(shape[s])
        while k < len(placed) and placed[k][0] == s:
            keep.append(len(points))
            points.append(placed[k][2])
            k += 1
    pts = simplify(points, keep, tolerance)
    position = {v: i for i, v in enumerate(pts)}
    anchors = [position[i] for i in keep]
    k = math.cos(math.radians(lat0))
    coords, px, py = [], 0, 0
    for i in pts:
        x, y = points[i]
        qx = round(math.degrees(x / (R * k)) * 1e5)
        qy = round(math.degrees(y / R) * 1e5)
        coords += [qx - px, qy - py] if coords else [qx, qy]
        px, py = qx, qy
    return (coords, anchors), "ok"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    parser.add_argument("--tolerance", type=float, default=4.0, help="단순화 허용 오차(m)")
    args = parser.parse_args()
    raw = (DATA / "bus-network.json.gz").read_bytes()
    network = json.loads(gzip.decompress(raw))
    stops = [(s[3] / 1e5, s[4] / 1e5) for s in network["stops"]]
    cache = {}
    stats = {r: dict.fromkeys(("ok", "far", "unmatched", "missing", "empty"), 0) for r in ("seoul", "gyeonggi")}
    routes = {"seoul": set(), "gyeonggi": set()}
    shapes = []
    for index, pattern in enumerate(network["patterns"]):
        region = "gyeonggi" if pattern[0] else "seoul"
        key = (region, pattern[1])
        if key not in cache:
            path = args.cache / region / f"{pattern[1]}.json"
            cache[key] = json.loads(path.read_text()) if path.exists() else None
        if cache[key] is None:
            status = "missing"
        else:
            packed, status = pack_pattern(pattern, stops, cache[key], args.tolerance)
            if packed:
                shapes.append([index, *packed])
                routes[region].add(pattern[1])
        stats[region][status] += 1
    output = dict(version=1, networkPatterns=len(network["patterns"]),
                  networkSha256=hashlib.sha256(raw).hexdigest(), shapes=shapes)
    text = json.dumps(output, separators=(",", ":"))
    compressed = gzip.compress(text.encode(), 9, mtime=0)
    (DATA / "bus-shapes.json.gz").write_bytes(compressed)
    report = dict(patterns=stats,
                  routesCached={r: sum(region == r and points is not None for (region, _), points in cache.items()) for r in stats},
                  routesWithShape={r: len(v) for r, v in routes.items()},
                  jsonBytes=len(text), gzipBytes=len(compressed), tolerance=args.tolerance)
    metadata = args.cache / "gyeonggi" / "_baseinfo.json"
    if metadata.exists():
        report["gyeonggiRouteLineVersion"] = json.loads(metadata.read_text())["version"]
    (DATA / "bus-shapes-report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
