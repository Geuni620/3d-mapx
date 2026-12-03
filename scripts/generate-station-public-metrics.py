"""서울교통공사의 2026-08-31 역사운영·면적·외부출입구 자료를 노선별 역 ID에 연결한다."""
import argparse
import csv
import hashlib
import json
import re
from pathlib import Path


DATA = Path(__file__).resolve().parents[1] / "src/features/subway/data"
ALIASES = {("2","신천"):"잠실새내", ("2","구로디지털"):"구로디지털단지",
           ("4","성신여대"):"성신여대입구", ("4","한성대"):"한성대입구"}


def name(raw):
    return re.sub(r"[\s.·ㆍ‧]", "", raw.split("(")[0]).removesuffix("역")


def numeric(raw):
    value = raw.strip().replace(",", "")
    if not re.fullmatch(r"\d+(?:\.\d+)?", value):
        return None
    return float(value) if "." in value else int(value)


def generate(operations, areas, exits):
    index = {}
    for file in DATA.glob("osm-subway-line-*.json"):
        for station in json.loads(file.read_text())["stations"]:
            index[str(station["lineNumber"]), name(station["name"])] = station["id"]
    sources, records = {}, {}
    for kind, number, path in (("operations","15044440",operations), ("areas","15060120",areas), ("exits","15082999",exits)):
        rows = list(csv.DictReader(path.read_text(encoding="cp949").splitlines()))
        sources[kind] = {"source":f"https://www.data.go.kr/data/{number}/fileData.do", "rows":len(rows),
                         "sha256":hashlib.sha256(path.read_bytes()).hexdigest()}
        for row in rows:
            line, station_name = row["호선"].replace("호선", "").strip(), name(row["역명"])
            station_id = index[line, ALIASES.get((line,station_name), station_name)]
            station = records.setdefault(station_id, {})
            if kind == "operations":
                if "totalArea" in station: raise ValueError(f"중복 운영자료 {station_id}")
                station.update(totalArea=numeric(row["면적"]), levels=row["층수"].strip(), exitCount=numeric(row["출입구"]))
            elif kind == "areas":
                if "platformArea" in station: raise ValueError(f"중복 면적 {station_id}")
                station.update(hallArea=numeric(row["대합실면적"]), platformArea=numeric(row["승강장면적"]))
            else:
                ref = row["출입구 번호"].strip()
                entrances = station.setdefault("entrances", {})
                if ref in entrances: raise ValueError(f"중복 출구 {station_id} {ref}")
                entrances[ref] = {"width":numeric(row["출입구폭(m)"]), "type":row["캐노피 종류"].strip(),
                                  "year":numeric(row["설치년도"]), "manager":row["관리주체"].strip()}
    result = {"asOf":"2026-08-31","sources":sources,"stations":records}
    (DATA / "station-public-metrics.json").write_text(json.dumps(result,ensure_ascii=False,separators=(",",":"))+"\n")


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ("operations", "areas", "exits"): parser.add_argument(key,type=Path)
    args=parser.parse_args()
    generate(args.operations,args.areas,args.exits)
