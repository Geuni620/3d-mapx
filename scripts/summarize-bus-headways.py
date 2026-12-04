"""서울시 버스운행노선 정보(OA-15066, 2026-11-02)의 요일·유형별 평균 배차(분).

python3 scripts/summarize-bus-headways.py [서울시버스노선기본정보.xlsx]
앱에는 출력된 평균과 노선 수만 반영한다.
"""

from collections import defaultdict
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from statistics import mean
import sys
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zipfile import ZipFile


def workbook_bytes():
    if len(sys.argv) > 1:
        return Path(sys.argv[1]).read_bytes()
    request = Request("https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?useCache=false",
                      data=b"infId=OA-15066&infSeq=1&seq=75", headers={"Referer": "https://data.seoul.go.kr/"})
    with urlopen(request, timeout=30) as response:
        return response.read()


def main():
    raw = workbook_bytes()
    if sha256(raw).hexdigest() != "6e995f2ff2e58642971be655d948476fcc678db27db6b356cd38198dec0f16ab":
        raise ValueError("2026-11-02 자료와 다릅니다. 기준일과 시트·열 구성을 확인하세요.")
    with ZipFile(BytesIO(raw)) as book:
        strings = ["".join(node.itertext()) for node in ElementTree.fromstring(book.read("xl/sharedStrings.xml"))]
        for index, day in enumerate(("평일", "토요일", "공휴일"), start=1):
            groups = defaultdict(dict)
            sheet = ElementTree.fromstring(book.read(f"xl/worksheets/sheet{index}.xml"))
            for row in sheet.findall(".//{*}row")[1:]:
                cells = {}
                for cell in row.findall("{*}c"):
                    value = cell.findtext("{*}v")
                    if value is not None:
                        cells[cell.attrib["r"].rstrip("0123456789")] = strings[int(value)] if cell.get("t") == "s" else value
                if cells.get("C") not in ("지선", "광역") or not cells.get("G"):
                    continue
                headway = float(cells["G"])
                if headway > 0:
                    routes = groups[cells["C"]]
                    if routes.setdefault(cells["B"], headway) != headway:
                        raise ValueError(f"공동배차 행의 배차간격이 다릅니다: {day} {cells['B']}")
            for kind, routes in groups.items():
                print(f"{day} {kind}: {len(routes)}개 노선, 평균 {mean(routes.values()):.1f}분")


if __name__ == "__main__":
    main()
