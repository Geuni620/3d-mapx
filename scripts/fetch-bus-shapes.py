"""python3 scripts/fetch-bus-shapes.py <캐시 디렉터리> [--region seoul|gyeonggi] [--delay 0.5]

버스망(bus-network.json.gz)에 있는 노선의 도로 형상을 공식 API에서 미리 받아 노선별 파일로 캐시한다.
- 서울: 서울특별시_노선정보조회 getRoutePath (data.go.kr 15000193, http://ws.bus.go.kr, HTTP 전용)
- 경기: 경기도_버스노선 조회 getBusRouteLineListv2 (data.go.kr 15080662, https://apis.data.go.kr, 개발계정 1,000회/일)
- 경기(권장): --gyeonggi-baseinfo 는 경기도_기반정보 관리 getBaseInfoItemv2 (data.go.kr 15080658) 한 번으로
  전체 노선 형상 파일(routelineYYYYMMDDV2.txt)을 받아 노선별로 나눈다.
인증키는 환경변수 DATA_GO_KR_SERVICE_KEY 에서만 읽는다. 키를 출력·저장하지 않으며 오류 메시지에서도 지운다.
이미 받은 노선은 건너뛰므로 일일 호출 한도에 걸리면 다음 날 같은 명령으로 이어 받는다.
앱은 이 API를 호출하지 않는다. 결과는 pack-bus-shapes.py 가 정적 파일로 압축한다.
"""

import argparse
import gzip
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import urlopen
from xml.etree import ElementTree as ET

NETWORK = Path(__file__).resolve().parents[1] / "src/features/travel-time/data/bus-network.json.gz"
SEOUL = "http://ws.bus.go.kr/api/rest/busRouteInfo/getRoutePath"
GYEONGGI = "https://apis.data.go.kr/6410000/busrouteservice/v2/getBusRouteLineListv2"
QUOTA = ("LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS", "LIMITED NUMBER OF SERVICE REQUESTS")
AUTH = ("SERVICE_KEY_IS_NOT_REGISTERED", "SERVICE ACCESS DENIED", "등록되지 않은", "유효하지 않은", "인증")


class Stop(Exception):
    """한도·인증 문제처럼 계속 호출해도 소용없는 응답."""


def service_key():
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "").strip()
    if not key:
        sys.exit("DATA_GO_KR_SERVICE_KEY 환경변수가 비어 있습니다.")
    # 포털의 Encoding 키(이미 % 인코딩)는 그대로, Decoding 키는 인코딩해서 보낸다.
    return key if "%" in key else quote(key, safe="")


def request(url):
    try:
        with urlopen(url, timeout=30) as response:
            return response.read().decode("utf-8", "replace")
    except HTTPError as error:
        body = error.read().decode("utf-8", "replace")
        check(body)
        raise Stop(f"HTTP {error.code}") from None
    except URLError:
        raise Stop("API 접속 실패") from None


def check(text):
    if any(word in text for word in QUOTA):
        raise Stop("일일 호출 한도 초과")
    if any(word in text for word in AUTH) and "<itemList>" not in text and "busRouteLineList" not in text:
        raise Stop("인증 오류")


def seoul(route_id, key):
    text = request(f"{SEOUL}?serviceKey={key}&busRouteId={route_id}")
    check(text)
    root = ET.fromstring(text)
    code = root.findtext(".//headerCd")
    if code not in ("0", "4"):
        raise Stop(f"서울 API 오류 headerCd={code if code and code.isdecimal() and len(code) <= 3 else 'unknown'}")
    points = sorted((int(item.findtext("no")), float(item.findtext("gpsX")), float(item.findtext("gpsY")))
                    for item in root.iter("itemList"))
    return [[x, y] for _, x, y in points]


def gyeonggi(route_id, key):
    text = request(f"{GYEONGGI}?serviceKey={key}&routeId={route_id}&format=json")
    check(text)
    body = json.loads(text)["response"]
    code = int(body["msgHeader"]["resultCode"])
    if code not in (0, 4):
        raise Stop(f"경기 API 오류 resultCode={code}")
    items = (body.get("msgBody") or {}).get("busRouteLineList") or []
    if isinstance(items, dict):
        items = [items]
    points = sorted((int(item["lineSeq"]), float(item["x"]), float(item["y"])) for item in items)
    return [[x, y] for _, x, y in points]


BASEINFO = "https://apis.data.go.kr/6410000/baseinfoservice/v2/getBaseInfoItemv2"


def gyeonggi_baseinfo(folder, ids, key):
    """기반정보 노선형상 파일 하나를 받아 버스망에 있는 노선별로 나눈다."""
    text = request(f"{BASEINFO}?serviceKey={key}&format=json")
    check(text)
    response = json.loads(text)["response"]
    code = int(response["msgHeader"]["resultCode"])
    if code != 0:
        raise Stop(f"경기 기반정보 API 오류 resultCode={code}")
    item = response["msgBody"]["baseInfoItem"]
    url, version = item["routeLineDownloadUrl"], item.get("routeLineVersion")
    raw = request(url)
    # GBIS는 행 끝에 개행 대신 ^를 붙이기도 한다. 열 구분자는 헤더의 첫 두 열에서 확인한다.
    separators = re.match(r"\s*routeId([^\w\r\n]+)lineSeq\b", raw.lstrip("\ufeff"), re.I)
    if not separators:
        raise Stop("경기 노선형상 파일의 헤더를 인식할 수 없습니다.")
    delimiter = separators[1]
    records = raw.replace("^", "\n") if delimiter != "^" else raw
    lines = [line for line in records.splitlines() if line.strip()]
    header = [h.strip().lstrip("\ufeff") for h in lines[0].split(delimiter)]
    try:
        col = {name: header.index(name) for name in ("routeId", "lineSeq", "x", "y")}
    except ValueError:
        raise Stop("경기 노선형상 파일에 필수 열이 없습니다.") from None
    routes = {}
    for line in lines[1:]:
        cells = line.split(delimiter)
        try:
            route_id, seq = int(cells[col["routeId"]]), int(cells[col["lineSeq"]])
            x, y = float(cells[col["x"]]), float(cells[col["y"]])
        except (IndexError, ValueError):
            raise Stop("경기 노선형상 행의 순번 또는 좌표를 읽을 수 없습니다.") from None
        if not (124 < x < 132 and 33 < y < 39):
            raise Stop("경기 노선형상 파일의 좌표가 한국 경위도 범위를 벗어납니다.")
        routes.setdefault(route_id, []).append((seq, x, y))
    wanted = set(ids)
    for route_id, points in routes.items():
        if route_id in wanted:
            (folder / f"{route_id}.json").write_text(
                json.dumps([[x, y] for _, x, y in sorted(points)], separators=(",", ":")))
    (folder / "_baseinfo.json").write_text(json.dumps(dict(url=url.split("?")[0], version=version)))
    return len(wanted & routes.keys())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    parser.add_argument("--region", choices=["seoul", "gyeonggi"], action="append")
    parser.add_argument("--delay", type=float, default=0.5, help="호출 간격(초)")
    parser.add_argument("--gyeonggi-baseinfo", action="store_true", help="경기는 기반정보 파일 1회로 받기")
    parser.add_argument("--limit", type=int, default=0, help="이번 실행 최대 호출 수(0=무제한)")
    args = parser.parse_args()
    key = service_key()
    network = json.loads(gzip.decompress(NETWORK.read_bytes()))
    regions = args.region or ["seoul", "gyeonggi"]
    calls = 0
    for region in regions:
        index = 0 if region == "seoul" else 1
        ids = sorted({p[1] for p in network["patterns"] if p[0] == index})
        folder = args.cache / region
        folder.mkdir(parents=True, exist_ok=True)
        done = empty = 0
        try:
            if region == "gyeonggi" and args.gyeonggi_baseinfo:
                calls += 1
                print(f"[gyeonggi] 기반정보 파일에서 {gyeonggi_baseinfo(folder, ids, key)}/{len(ids)}개 노선 형상 분리")
            for route_id in ids:
                path = folder / f"{route_id}.json"
                if path.exists():
                    done += 1
                    continue
                if region == "gyeonggi" and args.gyeonggi_baseinfo:
                    continue  # 기반정보 파일에 없는 노선은 노선별 API로 보충하지 않는다.
                if args.limit and calls >= args.limit:
                    break
                points = (seoul if region == "seoul" else gyeonggi)(route_id, key)
                calls += 1
                path.write_text(json.dumps(points, separators=(",", ":")))
                done += 1
                empty += not points
                time.sleep(args.delay)
        except Stop as reason:
            print(f"[{region}] 중단: {reason}")
        print(f"[{region}] {done}/{len(ids)}개 노선 캐시됨 (이번 실행 빈 형상 {empty}개, 누적 호출 {calls}회)")


if __name__ == "__main__":
    main()
