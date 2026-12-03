"""KRIC 표준데이터 역사(자료 32)의 수도권 코레일 구간을 지도 역 ID와 대조한다.

uv run --with openpyxl scripts/generate-korail-registry.py 역사정보.xlsx
"""
import argparse
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path

import openpyxl


ROOT = Path(__file__).resolve().parents[1]
LINES = {"경부선": "1", "경인선": "1", "장항선": "1", "일산선": "3", "안산과천선": "4",
         "분당선": "SB", "수인선": "SB", "서해선": "SH", "경강선": "GG", "경춘선": "GC", "경의중앙선": "GJ", "경원선": "1"}
CITY_LINES = {"신분당선":"SBD","에버라인":"EVER","인천국제공항선":"AREX","김포도시철도":"GOLD",
              "수도권 경량도시철도 신림선":"SL","진접선":"4","우이신설선":"UI","의정부":"UJB",
              "인천지하철 1호선":"IC1","인천지하철 2호선":"IC2"}


def name(raw):
    text = re.sub(r"[^가-힣A-Za-z0-9]", "", raw.split("(")[0])
    return "서울역" if text in {"서울", "서울역"} else text.removesuffix("역")


def generate(file):
    keys = {}
    for path in (ROOT / "src/features/subway/data").glob("osm-subway-line-*.json"):
        for s in json.loads(path.read_text())["stations"]:
            keys[(str(s["lineNumber"]), name(s["name"]))] = s["id"]
    for path in (ROOT / "src/features/travel-time/data/regional").glob("*.json"):
        line = json.loads(path.read_text())
        keys.update({(line["id"], name(s["name"])): s["id"] for s in line["stations"]})
    ranges = defaultdict(list)
    operators = defaultdict(list)
    rows = iter(openpyxl.load_workbook(file, read_only=True, data_only=True).active.values)
    header = next(rows)
    for raw in rows:
        item = dict(zip(header, raw))
        physical = item["노선명"]
        operator = item["운영기관명"]
        if operator != "한국철도공사":
            if operator.startswith(("광주","대구","대전","부산")) or physical=="자기부상철도":
                continue
            display = CITY_LINES.get(physical)
            if not display:
                number = re.search(r"(\d+)호선", physical)
                if not number: raise ValueError(f"운행 노선 확인 필요: {physical}")
                display = "L9" if number[1]=="9" else number[1]
            station = name(item["역사명"])
            station = {("7","총신대입구"):"이수",("IC2","서구청"):"서해구청"}.get((display,station),station)
            operators[operator].append(keys[display, station])
            continue
        if physical not in LINES:
            continue
        display, station = LINES[physical], name(item["역사명"])
        if station == "능길" and display in {"4", "SB"}:
            station = "신길온천"
        # 경원선 용산~청량리는 경의중앙선 여객 계통으로 탄다. 광운대는 경춘선 일부 계통이 경유한다.
        if physical == "경원선" and station in {"용산","이촌","서빙고","한남","옥수","응봉","왕십리","청량리"}:
            display = "GJ"
        if physical == "경의중앙선" and station == "광운대":
            display = "GC"
        matched = keys.get((display, station))
        if not matched:
            raise ValueError(f"미매칭: {physical} {display} {station}")
        ranges[physical].append(matched)
        operators[operator].append(matched)
    result = {"source": "https://data.kric.go.kr/rips/M_01_01/detail.do?id=32",
              "sha256": hashlib.sha256(file.read_bytes()).hexdigest(), "sections": ranges,"operators":operators}
    target = ROOT / "src/features/atlas/data/korail-registry.json"
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2)+"\n")
    print(f"{len(ranges)}개 구간, {sum(map(len,ranges.values()))}행")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    generate(parser.parse_args().workbook)
