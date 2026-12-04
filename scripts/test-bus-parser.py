"""축약 XLSX를 생성기와 브라우저 디코더가 함께 읽는 왕복 테스트용 입력으로 바꾼다."""

import json
import runpy
import tempfile
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

generator = runpy.run_path(str(Path(__file__).with_name("generate-bus-network.py")))
network = generator["Network"]()
rows = generator["rows"]
headers = ["순번", "노드ID", "정류소명", "정류소번호", "경도"]
records = [["3", "103", "회차장", "01003", "127.04"], ["1", "101", "출발", "01001", "127"],
           ["4", "104", "도착", "01004", "127.06"], ["2", "102", "분기점(미정차)", "", "127.02"]]
root = ET.Element("worksheet", xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main")
sheet = ET.SubElement(root, "sheetData")
strings = ET.Element("sst")
for i, fields in enumerate([headers, *records], 1):
    row = ET.SubElement(sheet, "row", r=str(i))
    for j, value in enumerate(fields):
        if not value:
            continue
        cell = ET.SubElement(row, "c", r=f"{chr(65+j)}{i}", t="s")
        ET.SubElement(cell, "v").text = str(len(strings))
        ET.SubElement(ET.SubElement(strings, "si"), "t").text = value

with tempfile.TemporaryDirectory() as directory:
    path = Path(directory) / "test.xlsx"
    with ZipFile(path, "w") as book:
        book.writestr("xl/sharedStrings.xml", ET.tostring(strings))
        book.writestr("xl/worksheets/sheet1.xml", ET.tostring(root))
    calls = []
    for r in rows(path):
        code = network.stop(0, r["노드ID"], r["정류소명"], r["정류소번호"], r["경도"], 37.5)
        calls.append((int(r["순번"]), r["노드ID"], code))
    service = [[12, 360, 1200], [None, 380, 1210], None]
    network.route(0, "1", "0017", "지선", calls, [3], [service, service])
    # 명시된 마지막 정류장에서 한 바퀴가 끝난다. 다음 회차의 정류장으로 건너뛰지 않는다.
    loop = [(1, "103", calls[0][2]), (2, "104", calls[2][2]), (3, "101", calls[1][2]), (4, "103", calls[0][2])]
    network.route(0, "2", "순환", "순환", loop, [4], [service, service])
    print(json.dumps(dict(version=1, stops=network.stops, patterns=network.patterns)))
