"""국가철도공단 2026-06-30 공개 승강장 자료를 여객 노선·역·승강장번호로 대조한다.

원본 CSV 파일을 공공데이터포털 식별자(예: 15041187.csv)로 보관한 디렉터리를 전달한다.
"""
import argparse
import csv
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path


BASE = Path(__file__).resolve().parents[1] / "src/features"
DATA = BASE / "subway/data"
FILES = (15041169,15041181,15041182,15041184,15041187,15041192,15041193,15041194,15041195,
         15041198,15041199,15041200,15041201,15041202,15041203)
LINES = {"공항철도":"AREX","신분당선":"SBD","용인에버라인":"EVER","인천1호선":"IC1","인천2호선":"IC2",
         "의정부경전철":"UJB","경의중앙":"GJ","경강":"GG","경춘":"GC","서해":"SH","수인분당":"SB","9호선":"L9"}


def name(s):
    return re.sub(r"[^가-힣A-Za-z0-9]", "", s.split("(")[0]).removesuffix("역")


def generate(directory):
    stations = {}
    for filename in [*DATA.glob("osm-subway-line-*.json"), *(BASE/"travel-time/data/regional").glob("*.json")]:
        line = json.loads(filename.read_text())
        for s in line["stations"]:
            line_id = line.get("id") or str(s["lineNumber"])
            stations[line_id,name(s["name"])]=s["id"]
    records=defaultdict(dict)
    sources_by_station=defaultdict(set)
    sources={}
    aliases={("7","총신대입구"):"이수",("4","능길"):"신길온천",("SB","능길"):"신길온천"}
    for file_id in FILES:
        file=directory/f"{file_id}.csv"
        count=0
        for row in csv.DictReader(file.read_text(encoding="cp949").splitlines()):
            if row["선명"] in ("대경선","동해"):continue
            line=LINES.get(row["선명"],row["선명"].removesuffix("호선"))
            station=name(row["역명"])
            sid=stations[line,aliases.get((line,station),station)]
            ref=row["승강장번호"].strip()
            level=int(row["역층"]) * (-1 if row["지상구분"]=="지하" else 1)
            entry=(level,row["스크린도어 유무"].strip())
            if ref in records[sid] and records[sid][ref]!=entry:
                raise ValueError(f"승강장 원본 간 차이 확인 필요: {sid} {ref}")
            records[sid][ref]=entry
            sources_by_station[sid].add(file_id)
            count+=1
        sources[file_id]={"rows":count,"sha256":hashlib.sha256(file.read_bytes()).hexdigest()}
    result={}
    for sid,refs in sorted(records.items()):
        screens=sorted(ref for ref,(_,flag) in refs.items() if flag=="Y")
        result[sid]={"levels":sorted({level for level,_ in refs.values()}),"count":len(refs),
                     "confirmedScreenRefs":screens, "allScreens":len(screens)==len(refs), "sources":sorted(sources_by_station[sid])}
    (DATA/"registered-platforms.json").write_text(json.dumps({"asOf":"2026-06-30","sources":sources,"stations":result},
                   ensure_ascii=False,separators=(",",":"))+"\n")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path)
    generate(parser.parse_args().directory)
