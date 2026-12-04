"""python3 scripts/generate-bus-network.py <원본 캐시 디렉터리>

서울 2026-11-02판과 GBIS 홈페이지 공개 파일을 읽는다. 경기 파일은 같은 URL에서
교체되므로 같은 판을 재현하려면 원본 캐시를 보관한다. 새 판은 빈 캐시로 생성한다.
"""

import argparse
import csv
import gzip
import hashlib
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET
from zipfile import ZipFile

OUTPUT = Path(__file__).resolve().parents[1] / "src/features/travel-time/data"
SEOUL = "https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?useCache=false"
GBIS = "https://gbis.go.kr"
KST = timezone(timedelta(hours=9))


class Sources:
    def __init__(self, directory):
        self.directory = directory
        self.records = []

    def get(self, filename, url, form=None, expected=None):
        path = self.directory / filename
        if not path.exists():
            request = Request(url, data=form.encode() if form else None,
                              headers={"Referer": "https://data.seoul.go.kr/"} if form else {})
            with urlopen(request, timeout=45) as response:
                raw = response.read()
            path.write_bytes(raw)
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if expected and digest != expected:
            raise ValueError(f"{filename} 기준판 해시가 다릅니다. 자료 날짜와 열을 확인하세요.")
        self.records.append(dict(file=filename, url=url, sha256=digest))
        if form:
            self.records[-1]["post"] = form
        return path


def rows(book, sheet=1):
    """빈 셀·공동배차·분할 시트를 열 위치로 읽어 0017 같은 문자 노선번호를 보존한다."""
    with ZipFile(book) as z:
        strings = ["".join(node.itertext()) for node in ET.fromstring(z.read("xl/sharedStrings.xml"))]
        header = {}
        with z.open(f"xl/worksheets/sheet{sheet}.xml") as xml:
            for _, row in ET.iterparse(xml, events=("end",)):
                if not row.tag.endswith("}row"):
                    continue
                values = {}
                for cell in row:
                    value = cell.findtext("{*}v")
                    if value is not None:
                        col = cell.get("r").rstrip("0123456789")
                        values[col] = strings[int(value)] if cell.get("t") == "s" else value
                if header:
                    yield {name: values.get(col, "").strip() for col, name in header.items()}
                else:
                    header = values
                row.clear()


def minutes(value):
    if not value or value == "-":
        return None
    hour, minute = map(int, value.split(":"))
    return (hour * 60 + minute) % 1440


def headway(value):
    if not value:
        return None
    bounds = re.fullmatch(r"(\d+(?:\.\d+)?)분?(?:~(\d+(?:\.\d+)?)분)?", value)
    if not bounds:
        raise ValueError(f"배차 표기 확인 필요: {value}")
    low, high = bounds.groups()
    values = [float(n) for n in (low, high) if n is not None and float(n) > 0]
    return sum(values) / len(values) if values else None


def permissions(name):
    if re.search(r"미정차|가상|무정차|\(통과\)|\(경유\)", name):
        return 0
    if re.search(r"하차전용|하차만|하차홈|하차장", name):
        return 2
    if re.search(r"승차전용|승차만|승차홈|승차장", name):
        return 1
    return 3


def timetable(row):
    windows = {}
    for direction, block in re.findall(r"<td>\s*<!--\s*(상행|하행)\s*-->(.*?)</td>", row, re.S):
        days = {}
        for day, first, last in re.findall(r"(평일|주말|토요일|공휴일)\s*:\s*(\d{2}:\d{2})?\s*~\s*(\d{2}:\d{2})?", block):
            days[day] = [minutes(first), minutes(last)]
        if any(first is not None for first, _ in days.values()):
            windows[direction] = days
    return windows


def gg_services(sources):
    result = {}
    for kind, page, search in (("metro", "metroBus", "searchMetroCenter"), ("town", "townBus", "townBus")):
        url = f"{GBIS}/service/busInfo/{page}.action?cmd="
        index = sources.get(f"{kind}.html", url + ("metroBusList" if kind == "metro" else search))
        centers = re.findall(r'<option value="(\d{10})"', index.read_text())
        if not centers:
            raise ValueError("GBIS 시군 목록 확인 필요")
        for center in centers:
            html = sources.get(f"{kind}-{center}.html", url + search + "&centerId=" + center).read_text()
            for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", html, re.S):
                route = re.search(r"""href="javascript:busInfoView\('.*?',\s*'(\d+)'\)""", row)
                if route:
                    label = "마을" if kind == "town" else re.search(r'<span class="[^"]+">([^<>]+)</span>', row)[1]
                    result[route[1]] = ({"직좌": "직행좌석", "광역": "광역급행"}.get(label, label), timetable(row))
            if "busInfoView(" not in html and "등록된 내용이 없습니다" not in html:
                raise ValueError(f"GBIS {center} 유형 목록 확인 필요")
    return result


class Network:
    def __init__(self):
        self.stops = []
        self.index = {}
        self.patterns = []
        self.audit = Counter()

    def stop(self, region, id_, name, ars, x, y):
        key = (region, id_)
        if key not in self.index:
            x, y = float(x), float(y)
            if not (120 < x < 135 and 32 < y < 40):
                raise ValueError(f"좌표 확인 필요: {id_}")
            self.index[key] = len(self.stops)
            self.stops.append([int(id_), name, ars if ars and ars not in ("0", "~") else "",
                               round(x * 100000), round(y * 100000)])
        return self.index[key] * 4 + permissions(name)

    def route(self, region, id_, name, kind, calls, turns, schedules, initial_direction=0):
        # 중간 회차점은 양쪽 방향이 공유한다. 순번 누락을 가로지르거나 끝에서 처음으로 이어 타지 않는다.
        part = []
        direction = initial_direction
        start_seq = min(seq for seq, _, _ in calls)
        def emit():
            if sum(bool(code % 4) for code in part) >= 2:
                self.patterns.append([region, int(id_), name, kind, schedules[direction], part.copy()])
        previous = None
        for seq, _, code in sorted(calls):
            if previous is not None and seq != previous + 1:
                if seq == previous:
                    raise ValueError(f"중복 순번: {id_} {seq}")
                emit()
                part = []
                self.audit["sequenceGaps"] += 1
            previous = seq
            if code is not None:
                part.append(code)
            if seq in turns and seq != start_seq:
                emit()
                part = [code] if code is not None else []
                direction = 1
        emit()


def seoul(net, sources):
    stop_file = sources.get("stops.xlsx", SEOUL, "infId=OA-1095&infSeq=2&seq=61",
                            expected="f69a815276cc8208138f53e28f5a6b6a1de86d7cf3c604eec8bdcb2478d4c039")
    hw_file = sources.get("headways.xlsx", SEOUL, "infId=OA-15066&infSeq=1&seq=75",
                          expected="6e995f2ff2e58642971be655d948476fcc678db27db6b356cd38198dec0f16ab")
    turn_file = sources.get("turn.csv", "https://t-data.seoul.go.kr/dataprovide/download.do?id=10247",
                            expected="54e150ec3f439b1c631f0e4a56a98fc3732d8dc1e04fc391c560102c392a8358")
    turns = {r["노선ID"]: r for r in csv.DictReader(turn_file.read_text().replace("\ufeff", "").splitlines())}
    by_day = []
    for sheet in range(1, 4):
        info = {}
        for row in rows(hw_file, sheet):
            name = row["노선번호"]
            service = [headway(row["배차간격"]), minutes(row["첫차시간"]), minutes(row["막차시간"])]
            info[name] = row["유형"] or "미분류", service
        by_day.append(info)
    groups = defaultdict(list)
    for r in rows(stop_file):
        code = net.stop(0, r["NODE_ID"], r["정류소명"], r["ARS_ID"], r["X좌표"], r["Y좌표"])
        groups[r["ROUTE_ID"], r["노선명"]].append((int(r["순번"]), r["NODE_ID"], code))
    for (id_, name), calls in sorted(groups.items()):
        turn = turns.get(id_, {})
        matches = [seq for seq, node, _ in calls if node == turn.get("회차정류장ID")]
        official = int(turn.get("회차정류장순번", 0))
        if official in matches:
            matches = [official]
        if not matches:
            net.audit["seoulUnverifiedTurnExcluded"] += 1
            continue
        days = [info[name][1] if name in info else None for info in by_day]
        kind = next(info[name][0] for info in by_day if name in info)
        net.route(0, id_, name, kind, calls, matches, [days, days])


def gyeonggi(net, sources):
    files = {}
    dates = set()
    for file in ("RouteInfo", "RouteStationInfo", "StationInfo"):
        url = f"{GBIS}/service/adm/banner/download.action?cmd=download&fName=GGD_{file}_M.xlsx"
        path = sources.get(file + ".xlsx", url)
        files[file] = path
        with ZipFile(path) as z:
            created = ET.fromstring(z.read("docProps/core.xml")).findtext("{*}created")
            dates.add(datetime.fromisoformat(created.replace("Z", "+00:00")).astimezone(KST).date().isoformat())
    if len(dates) != 1:
        raise ValueError("GBIS 파일 생성일이 서로 다릅니다")
    services = gg_services(sources)
    info = {r["노선ID"]: r for r in rows(files["RouteInfo"])}
    stops = {r["STATION_ID"]: r for r in rows(files["StationInfo"])}
    groups = defaultdict(list)
    with ZipFile(files["RouteStationInfo"]) as z:
        count = len([name for name in z.namelist() if re.fullmatch(r"xl/worksheets/sheet\d+.xml", name)])
    for sheet in range(1, count + 1):
        for r in rows(files["RouteStationInfo"], sheet):
            id_ = r["STATION_ID"]
            stop = stops.get(id_)
            if stop:
                code = net.stop(1, id_, r["STATION_NM"], r["MOBILE_NO"], stop["X"], stop["Y"])
            elif permissions(r["STATION_NM"]) == 0:
                code = None
                net.audit["gyeonggiPassWithoutCoordinate"] += 1
            else:
                raise ValueError(f"승하차 정류장 좌표 누락: {id_}")
            groups[r["ROUTE_ID"]].append((int(r["STA_ORDER"]), id_, code))
    for id_, calls in sorted(groups.items()):
        r = info.get(id_)
        if not r or re.search(r"예약|똑버스", r["노선번호"]):
            net.audit["gyeonggiMissingMetadataOrReservationExcluded"] += 1
            continue
        turns = [seq for seq, node, _ in calls if node == r["종점_STATION_ID"]]
        if not turns:
            raise ValueError(f"종점 누락: {id_}")
        kind, windows = services.get(id_, ("미분류", {}))
        schedules = []
        for direction in ("상행", "하행"):
            days = []
            published = windows.get(direction, {})
            for day, period in (("평일", "주중"), ("토요일", "주말"), ("공휴일", "주말")):
                window = published.get(day, published.get(period))
                if window == [None, None]:
                    days.append(None)
                    continue
                first, last = window or [minutes(r[direction + key]) for key in ("첫차", "막차")]
                days.append([headway(r[period + "배차간격"]), first, last])
            schedules.append(days)
        first_stop = min(calls)[1]
        returning = int(first_stop == r["종점_STATION_ID"] and first_stop != r["기점_STATION_ID"])
        net.route(1, id_, r["노선번호"], kind, calls, turns, schedules, returning)
    return dates.pop()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    cache = parser.parse_args().cache
    cache.mkdir(parents=True, exist_ok=True)
    sources, net = Sources(cache), Network()
    seoul(net, sources)
    date = gyeonggi(net, sources)
    # 제외 노선에서만 등장한 좌표·정류장 이름은 배포하지 않는다.
    used = sorted({code >> 2 for pattern in net.patterns for code in pattern[-1]})
    index = {old: new for new, old in enumerate(used)}
    for pattern in net.patterns:
        pattern[-1] = [index[code >> 2] * 4 + code % 4 for code in pattern[-1]]
    raw = json.dumps(dict(version=1, stops=[net.stops[i] for i in used], patterns=net.patterns),
                     separators=(",", ":"), ensure_ascii=False).encode()
    compressed = gzip.compress(raw, compresslevel=9, mtime=0)
    manifest = dict(seoul="2026-11-02", seoulTurnUpdated="2026-12-04", gyeonggi=date,
                    sources=sources.records, audit=net.audit, rawBytes=len(raw), gzipBytes=len(compressed))
    for region, name in enumerate(("seoul", "gyeonggi")):
        pats = [p for p in net.patterns if p[0] == region]
        manifest[name + "Counts"] = dict(routes=len({p[1] for p in pats}), patterns=len(pats),
                                         passengerStops=len({n // 4 for p in pats for n in p[-1] if n % 4}))
    (OUTPUT / "bus-network.json.gz").write_bytes(compressed)
    (OUTPUT / "bus-network-sources.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print({k: v for k, v in manifest.items() if k != "sources"})


if __name__ == "__main__":
    main()
