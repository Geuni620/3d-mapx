"""시간표 지도 생성에서 제외되는 운행을 원인별로 나열한다.

generate-subway-timetable.py의 매칭 함수를 그대로 불러와 같은 판정을 재현하고,
제외된 운행마다 실패한 역 구간·선택된 OSM relation·끊긴 거리를 기록한다.

사용법:
python3 scripts/diagnose-subway-timetable.py timetable.csv osm-output-data [--json report.json]

osm-output-data는 generate-osm-subway-network.mjs가 serviceRoutes를 포함해 출력한 폴더다.
"""
import argparse
import importlib.util
import json
from collections import Counter, defaultdict
from pathlib import Path

GENERATOR = Path(__file__).with_name("generate-subway-timetable.py")


def load_generator():
    spec = importlib.util.spec_from_file_location("generate_subway_timetable", GENERATOR)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def diagnose(gen, source, osm_folder):
    routes = {line: gen.read_routes(osm_folder, line) for line in range(1, 9)}
    connector_routes = {line: gen.read_connector_routes(osm_folder, line, routes[line]) for line in routes}
    coverage = {line: Counter() for line in routes}
    dropped = []
    matches = {}
    for (line, day, direction, code), rows in sorted(gen.read_trips(source).items()):
        stops = [
            (gen.station_name(row["역사명"]), gen.seconds(row["열차도착시간"]), gen.seconds(row["열차출발시간"]))
            for row in rows
        ]
        if len(stops) < 2 or any(arrival is None and departure is None for _, arrival, departure in stops):
            coverage[line]["invalid time"] += 1
            continue
        stops.sort(key=lambda stop: stop[1] if stop[1] is not None else stop[2])
        stations = tuple(name for name, _, _ in stops)
        trip = {
            "line": line, "day": day, "direction": direction, "code": code,
            "origin": rows[0]["출발역"].strip(), "destination": rows[0]["도착역"].strip(),
            "departure": rows[0]["열차출발시간"] if stops[0][2] is not None else None,
            "stations": stations,
        }
        key = line, stations
        if key not in matches:
            matches[key] = gen.make_legs(routes[line], stations, connector_routes[line])
        legs = matches[key]
        if not legs:
            coverage[line]["missing path"] += 1
            candidates = routes[line] + connector_routes[line]
            failed = [pair for pair in zip(stations, stations[1:]) if gen.choose_route(candidates, pair) is None]
            dropped.append({**trip, "reason": "missing path", "failedPairs": failed})
            continue
        previous_departure = stops[0][2]
        if previous_departure is None:
            coverage[line]["invalid time"] += 1
            continue
        previous_endpoint = previous_route = None
        for index, ((name, arrival, departure), (route, start, end)) in enumerate(zip(stops[1:], legs), 1):
            arrival = arrival if arrival is not None else departure
            departure = departure if departure is not None else arrival
            travel, dwell = arrival - previous_departure, departure - arrival
            first, last = route["stops"][start], route["stops"][end]
            begin, finish = first["distanceMeters"], last["distanceMeters"]
            at = [stations[index - 1], name]
            if travel <= 0 or dwell < 0 or finish <= begin or (finish - begin) / travel > 60:
                coverage[line]["invalid leg"] += 1
                dropped.append({**trip, "reason": "invalid leg", "at": at})
                break
            if previous_endpoint and gen.distance_meters(previous_endpoint, first["coordinate"]) > 100:
                coverage[line]["discontinuous path"] += 1
                dropped.append({
                    **trip, "reason": "discontinuous path", "at": at,
                    "gapMeters": round(gen.distance_meters(previous_endpoint, first["coordinate"])),
                    "fromRelation": previous_route, "toRelation": route["osmRelationId"],
                })
                break
            previous_departure = departure
            previous_endpoint = last["coordinate"]
            previous_route = route["osmRelationId"]
        else:
            coverage[line]["included"] += 1
    return coverage, dropped


def summarize(coverage, dropped):
    for line, counts in coverage.items():
        print(f"{line}호선", dict(counts))
    groups = defaultdict(list)
    for trip in dropped:
        key = (trip["line"], trip["reason"], trip["origin"], trip["destination"], trip["direction"],
               tuple(trip.get("at") or ()), tuple(map(tuple, trip.get("failedPairs") or ())),
               trip.get("fromRelation"), trip.get("toRelation"), trip.get("gapMeters"))
        groups[key].append(trip)
    for key, trips in sorted(groups.items(), key=lambda item: -len(item[1])):
        line, reason, origin, destination, direction, at, failed, source, target, gap = key
        days = dict(Counter(trip["day"] for trip in trips))
        print(f"\n{line}호선 {origin}→{destination} {direction} · {reason} · {len(trips)}편 {days}")
        if at:
            print(f"  끊긴 구간 {at[0]}→{at[1]} · {gap}m · relation {source} → {target}")
        if failed:
            print("  경로 없는 역 쌍", ", ".join(f"{a}→{b}" for a, b in failed))
        print("  열차코드", " ".join(sorted({trip["code"] for trip in trips})))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", type=Path)
    parser.add_argument("osm_folder", type=Path)
    parser.add_argument("--json", type=Path)
    args = parser.parse_args()
    coverage, dropped = diagnose(load_generator(), args.source, args.osm_folder)
    summarize(coverage, dropped)
    if args.json:
        args.json.write_text(json.dumps({"coverage": coverage, "dropped": dropped}, ensure_ascii=False, indent=1) + "\n")
