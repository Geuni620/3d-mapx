"""Join the Seoul Metro CSV to directional paths from generate-osm-subway-network.mjs."""
import argparse
import csv
import hashlib
import json
import math
import runpy
from collections import Counter, defaultdict
from pathlib import Path

SOURCE = "https://www.data.go.kr/data/15098251/fileData.do"
OUTPUT = Path(__file__).resolve().parents[1] / "src/features/subway/data/subway-timetable.json"
# 연결 선로의 끝점이 운행 경로 위에 있다고 볼 거리. OSM에서는 같은 노드를 공유해 보통 0m다.
CONNECTOR_SNAP_METERS = 20


def seconds(clock):
    # 공표 시각표는 자정을 24:00:00으로, 1호선 급행의 빈 도착 시각은 00:00:00으로 기록한다.
    if not clock or clock == "00:00:00":
        return None
    hours, minutes, remainder = map(int, clock.split(":"))
    return hours * 3600 + minutes * 60 + remainder


def station_name(name):
    name = name.split("(")[0].replace(" ", "").replace("·", "").strip()
    return "응암" if name == "응암순환" else name


def read_trips(source):
    trips = defaultdict(list)
    with source.open(encoding="cp949", newline="") as file:
        for row in csv.DictReader(file):
            line = int(row["호선"])
            if 1 <= line <= 8 and row["방향"] in ("UP", "DOWN"):
                trips[line, row["주중주말"], row["방향"], row["열차코드"]].append(row)
    return trips


def read_connector_routes(folder, line, routes):
    """여객 relation에 없는 연결 선로를 지나는 경로를 만든다. 일반 매칭이 실패한 운행에만 쓴다."""
    connectors = json.loads((folder / f"osm-subway-line-{line}.json").read_text()).get("connectorWays", [])
    joined = []
    for connector in connectors:
        way = [tuple(point) for point in connector["path"]]
        for way_path in [way] if connector["oneway"] else [way, way[::-1]]:
            for before, _ in routes:
                entry = project(way_path[0], before["path"])
                if entry[0] > CONNECTOR_SNAP_METERS:
                    continue
                for after, _ in routes:
                    exit_ = project(way_path[-1], after["path"])
                    if after is before or exit_[0] > CONNECTOR_SNAP_METERS:
                        continue
                    route = join_through_connector(before, after, connector, way_path, entry, exit_)
                    if route:
                        joined.append((route, tuple(station_name(stop["name"]) for stop in route["stops"])))
    return joined


def join_through_connector(before, after, connector, way_path, entry, exit_):
    head = cut_path(before["path"], 0, entry[1])
    tail = cut_path(after["path"], exit_[1], math.inf)
    path = head + way_path[1:-1] + tail
    joined_tail = path_length(path) - path_length(tail)
    stops = [stop for stop in before["stops"] if stop["distanceMeters"] <= entry[1]]
    stops += [{**stop, "distanceMeters": round(stop["distanceMeters"] - exit_[1] + joined_tail, 2)}
              for stop in after["stops"] if stop["distanceMeters"] >= exit_[1]]
    if len(stops) < 2:
        return None
    return {
        "osmRelationId": f"{before['osmRelationId']}+way{connector['osmWayId']}+{after['osmRelationId']}",
        "connectorWayId": connector["osmWayId"],
        "name": f"{before.get('name')} → {connector['name']} → {after.get('name')}",
        "path": [list(point) for point in path],
        "stops": stops,
    }


def haversine(a, b):
    dlon, dlat = (math.radians(y - x) for x, y in zip(a, b))
    lat1, lat2 = math.radians(a[1]), math.radians(b[1])
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * 6_371_008.8 * math.asin(math.sqrt(h))


def path_length(path):
    return sum(haversine(a, b) for a, b in zip(path, path[1:]))


def project(point, path):
    """경로 위 가장 가까운 지점까지의 거리와 경로 시작점부터의 누적 거리를 돌려준다."""
    best, traveled = (math.inf, 0.0), 0.0
    for start, end in zip(path, path[1:]):
        dx, dy = (end[0] - start[0]) * 88_000, (end[1] - start[1]) * 111_000
        px, py = (point[0] - start[0]) * 88_000, (point[1] - start[1]) * 111_000
        ratio = max(0.0, min(1.0, (px * dx + py * dy) / (dx * dx + dy * dy))) if dx or dy else 0.0
        nearest = (start[0] + (end[0] - start[0]) * ratio, start[1] + (end[1] - start[1]) * ratio)
        length = haversine(start, end)
        best = min(best, (haversine(point, nearest), traveled + length * ratio))
        traveled += length
    return best


def cut_path(path, begin, finish):
    """누적 거리 begin~finish 구간의 좌표열을 잘라낸다. 끝점은 선분 위 보간점이다."""
    result, traveled = [], 0.0
    for start, end in zip(path, path[1:]):
        length = haversine(start, end)
        if length and traveled + length >= begin and traveled <= finish:
            for distance in (max(begin, traveled), min(finish, traveled + length)):
                ratio = (distance - traveled) / length
                # OSM 노드와 겹치는 끝점은 원래 좌표를 써야 선로 구조 태그와 다시 맞출 수 있다.
                point = start if ratio <= 0 else end if ratio >= 1 else (
                    start[0] + (end[0] - start[0]) * ratio, start[1] + (end[1] - start[1]) * ratio)
                point = tuple(round(value, 7) for value in point)
                if not result or point != result[-1]:
                    result.append(point)
        traveled += length
    return result


def read_routes(folder, line):
    filename = folder / f"osm-subway-line-{line}.json"
    routes = json.loads(filename.read_text())["serviceRoutes"]
    if line == 2:
        routes = [route for route in routes if route["direction"] not in ("inner-loop", "outer-loop")]
    if line == 6:
        for route in routes:
            add_eungam_return(route)
    return [(route, tuple(station_name(stop["name"]) for stop in route["stops"])) for route in routes]


def add_eungam_return(route):
    stops = route["stops"]
    if station_name(stops[0]["name"]) != "응암":
        return
    for index, (before, after) in enumerate(zip(stops, stops[1:])):
        if (before["name"], after["name"]) != ("구산", "새절"):
            continue
        # OSM 관계가 생략한 두 번째 응암 정차 위치를 순환선 복귀 구간 안에서만 찾는다.
        path = route["path"]
        traveled = 0
        candidates = []
        for start, end in zip(path, path[1:]):
            dlon, dlat = (math.radians(b - a) for a, b in zip(start, end))
            lat1, lat2 = math.radians(start[1]), math.radians(end[1])
            h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
            traveled += 2 * 6_371_008.8 * math.asin(math.sqrt(h))
            if before["distanceMeters"] < traveled < after["distanceMeters"]:
                candidates.append((distance_meters(stops[0]["coordinate"], end), traveled, end))
        if candidates:
            offset, traveled, point = min(candidates)
            if offset < 80:
                stops.insert(index + 1, {"name": "응암", "coordinate": point, "distanceMeters": round(traveled, 2)})
        return


def find_route(routes, stations):
    for route, names in routes:
        indexes = []
        try:
            for station in stations:
                indexes.append(names.index(station, indexes[-1] + 1 if indexes else 0))
        except ValueError:
            continue
        yield route, indexes


def choose_route(routes, stations, previous_endpoint=None):
    return min(
        find_route(routes, stations),
        key=lambda pair: (
            previous_endpoint is not None
            and distance_meters(previous_endpoint, pair[0]["stops"][pair[1][0]]["coordinate"]) > 100,
            pair[1][-1] - pair[1][0],
            len(pair[0]["stops"]) - len(pair[1]),
            relation_order(pair[0]),
        ),
        default=None,
    )


def relation_order(route):
    # 연결 선로 경로의 문자열 ID는 OSM relation 숫자 ID 뒤에 정렬한다.
    return isinstance(route["osmRelationId"], str), route["osmRelationId"]


def make_legs(routes, stations, connector_routes=()):
    legs = match_legs(routes, stations)
    if legs and continuous(legs) or not connector_routes:
        return legs
    alternative = match_legs(routes + list(connector_routes), stations)
    return alternative if alternative and (continuous(alternative) or not legs) else legs


def match_legs(routes, stations):
    matched = choose_route(routes, stations)
    if matched:
        route, indexes = matched
        return [(route, start, end) for start, end in zip(indexes, indexes[1:])]
    return continuous_legs(routes, stations)


def continuous(legs):
    return all(distance_meters(a[0]["stops"][a[2]]["coordinate"], b[0]["stops"][b[1]]["coordinate"]) <= 100
               for a, b in zip(legs, legs[1:]))


def continuous_legs(routes, stations):
    """역 쌍마다 relation을 고르되, 끊김과 relation 전환이 가장 적은 조합을 찾는다.

    한 relation이 정차 노드를 빠뜨리면 정차 순서 전체가 맞지 않는다. 역 쌍마다 따로 고르면
    같은 이름의 다른 승강장(예: 영등포 셔틀 승강장)으로 빠져 경로가 끊기므로 앞뒤 구간을 함께 본다.
    """
    columns = []
    for pair in zip(stations, stations[1:]):
        candidates = [(route, indexes[0], indexes[1]) for route, indexes in find_route(routes, pair)]
        if not candidates:
            return None
        columns.append(candidates)
    for column in columns:
        column.sort(key=lambda candidate: relation_order(candidate[0]))
    # 비용: (끊긴 연결 수, relation 전환 수, 전환 지점의 어긋난 거리, 건너뛴 정차 수, 경로의 남는 정차 수).
    # 동률은 relation 순서로 정한다.
    history = [[((0, 0, 0, end - start, len(route["stops"]) - 2), None) for route, start, end in columns[0]]]
    for previous_column, column in zip(columns, columns[1:]):
        current = []
        for route, start, end in column:
            options = []
            for index, (cost, _) in enumerate(history[-1]):
                before, _, before_end = previous_column[index]
                offset = distance_meters(before["stops"][before_end]["coordinate"], route["stops"][start]["coordinate"])
                switch = before["osmRelationId"] != route["osmRelationId"]
                options.append(((cost[0] + (offset > 100), cost[1] + switch, cost[2] + round(offset),
                                 cost[3] + end - start, cost[4] + len(route["stops"]) - 2), index))
            current.append(min(options))
        history.append(current)
    index = min(range(len(history[-1])), key=lambda i: (history[-1][i][0], i))
    legs = []
    for column, states in zip(reversed(columns), reversed(history)):
        legs.append(column[index])
        index = states[index][1]
    return legs[::-1]


def distance_meters(a, b):
    return math.hypot((a[0] - b[0]) * 88_000, (a[1] - b[1]) * 111_000)


def car_count(line, stations):
    if line == 1 and "광명" in stations:
        return 4
    if line == 2:
        return 4 if "신설동" in stations else 6
    return {1: 10, 3: 10, 4: 10, 5: 8, 6: 8, 7: 8, 8: 6}[line]


def generate(source, osm_folder, edition):
    routes = {line: read_routes(osm_folder, line) for line in range(1, 9)}
    connector_routes = {line: read_connector_routes(osm_folder, line, routes[line]) for line in routes}
    connector_ways = set()
    route_matches = {}
    paths, legs, patterns = {}, {}, {}
    journeys = {}
    days = {day: [] for day in ("DAY", "SAT", "END")}
    coverage = {line: Counter() for line in routes}
    for (line, day, _, _), rows in sorted(read_trips(source).items()):
        stops = [
            (station_name(row["역사명"]), seconds(row["열차도착시간"]), seconds(row["열차출발시간"]))
            for row in rows
        ]
        if len(stops) < 2 or any(arrival is None and departure is None for _, arrival, departure in stops):
            coverage[line]["invalid time"] += 1
            continue
        stops.sort(key=lambda stop: stop[1] if stop[1] is not None else stop[2])
        stations = tuple(name for name, _, _ in stops)
        key = line, stations
        if key not in route_matches:
            route_matches[key] = make_legs(routes[line], stations, connector_routes[line])
        matched = route_matches[key]
        if not matched:
            coverage[line]["missing path"] += 1
            continue
        start_time = previous_departure = stops[0][2]
        if previous_departure is None:
            coverage[line]["invalid time"] += 1
            continue
        previous_endpoint = None
        pattern = []
        for index, ((_, arrival, departure), (route, start, end)) in enumerate(zip(stops[1:], matched), 1):
            passes_station = arrival is None and index < len(stops) - 1
            arrival = arrival if arrival is not None else departure
            departure = departure if departure is not None else arrival
            travel, dwell = arrival - previous_departure, departure - arrival
            first, last = route["stops"][start], route["stops"][end]
            begin, finish = first["distanceMeters"], last["distanceMeters"]
            if travel <= 0 or dwell < 0 or finish <= begin or (finish - begin) / travel > 60:
                coverage[line]["invalid leg"] += 1
                break
            if previous_endpoint and distance_meters(previous_endpoint, first["coordinate"]) > 100:
                coverage[line]["discontinuous path"] += 1
                break
            path_id = paths.setdefault(route["osmRelationId"], (len(paths), route["path"]))[0]
            leg = legs.setdefault((path_id, begin, finish), len(legs))
            pattern.append((leg, travel, dwell, int(passes_station)))
            previous_departure = departure
            previous_endpoint = last["coordinate"]
        else:
            pattern_id = patterns.setdefault(tuple(pattern), len(patterns))
            origin = rows[0]["출발역"].strip() or stations[0]
            destination = rows[0]["도착역"].strip() or stations[-1]
            journey_id = journeys.setdefault((origin, destination), len(journeys))
            days[day].append([line, start_time, previous_departure, pattern_id, car_count(line, stations), journey_id])
            coverage[line]["included"] += 1
            connector_ways.update(route["connectorWayId"] for route, _, _ in matched if "connectorWayId" in route)

    result = {
        "edition": edition,
        "source": SOURCE,
        "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "coverage": coverage,
        "connectorWays": sorted(connector_ways),
        "paths": [entry[1] for entry in paths.values()],
        "legs": list(legs),
        "patterns": list(patterns),
        "journeys": list(journeys),
        "days": {day: sorted(trips, key=lambda trip: trip[1]) for day, trips in days.items()},
    }
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    for line, counts in coverage.items():
        print(f"{line}호선: {dict(counts)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("osm_folder", type=Path)
    parser.add_argument("--edition", required=True)
    args = parser.parse_args()
    generate(args.source, args.osm_folder, args.edition)
    runpy.run_path(str(Path(__file__).with_name("generate-platform-berths.py")), run_name="__main__")
