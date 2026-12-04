"""서울 열린데이터광장 OA-13252의 2026년 6월 XLSX에서 대여소 좌표만 추출한다.

실행: python3 scripts/generate-ddareungi-docks.py [내려받은.xlsx]
원본: https://data.seoul.go.kr/dataList/OA-13252/F/1/datasetView.do (이용허락범위 제한 없음)
"""

import hashlib
import io
import json
from pathlib import Path
import sys
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zipfile import ZipFile


OUTPUT = Path(__file__).resolve().parents[1] / "src/features/travel-time/data/ddareungi-docks.json"
DIGEST = "a2dcee10a341ac9d6beaf14f83c1e46b38bc96ffc8289340508b01cac0d464f1"


def fetch():
    request = Request(
        "https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?useCache=false",
        data=b"infId=OA-13252&infSeq=2&seq=24",
        headers={"Referer": "https://data.seoul.go.kr/"},
    )
    with urlopen(request, timeout=30) as response:
        return response.read()


def main():
    raw = Path(sys.argv[1]).read_bytes() if len(sys.argv) > 1 else fetch()
    if hashlib.sha256(raw).hexdigest() != DIGEST:
        raise ValueError("공개 파일이 변경되었습니다. 자료 기준일과 열 구성을 확인하세요.")
    with ZipFile(io.BytesIO(raw)) as book:
        strings = ["".join(node.itertext()) for node in ElementTree.fromstring(book.read("xl/sharedStrings.xml"))]
        rows = ElementTree.fromstring(book.read("xl/worksheets/sheet1.xml")).findall(".//{*}row")
    docks = set()
    for row in rows:
        cells = {}
        for cell in row.findall("{*}c"):
            value = cell.findtext("{*}v")
            if value is not None:
                cells[cell.attrib["r"].rstrip("0123456789")] = strings[int(value)] if cell.get("t") == "s" else value
        if not cells.get("A", "").strip().isdigit():
            continue
        lon, lat = float(cells["F"]), float(cells["E"])
        if not (126 < lon < 128 and 37 < lat < 38):
            raise ValueError(f"수도권 밖 대여소 좌표: {cells['A']}")
        docks.add((round(lon, 5), round(lat, 5)))
    # 위도순으로 저장하면 앱에서 보행 반경에 해당하는 행만 이진 탐색할 수 있다.
    ordered = sorted(docks, key=lambda dock: (dock[1], dock[0]))
    OUTPUT.write_text(json.dumps(ordered, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(ordered)}개 위치, {OUTPUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
