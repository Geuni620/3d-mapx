"""인천교통공사 2026-09-21 출구 등록자료에서 호선별 공식 출구 번호를 연결한다."""
import argparse
import csv
import hashlib
import json
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1] / "src/features"
DATA = ROOT / "subway/data"


def generate(source):
    files = {"1": ROOT / "travel-time/data/regional/ic1.json", "2": ROOT / "travel-time/data/regional/ic2.json",
             "7": DATA / "osm-subway-line-7.json"}
    lookup = {(line, s["name"]): s["id"] for line, filename in files.items()
              for s in json.loads(filename.read_text())["stations"]}
    stops = defaultdict(set)
    with source.open(encoding="cp949", newline="") as file:
        for row in csv.DictReader(file):
            station = lookup[row["역번호"][0], row["역명"].strip()]
            stops[station].add(row["출구번호"].strip())
    # 같은 역의 여러 출구에 같은 위경도가 반복된다. 위치는 관찰된 개별 도형을 사용한다.
    result = {"asOf": "2026-09-21", "source": "https://www.data.go.kr/data/15166820/fileData.do",
              "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
              "stops": {s: sorted(nums, key=lambda n: (int(n.split("-")[0]), n)) for s, nums in sorted(stops.items())}}
    (DATA / "incheon-entrances.json").write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    generate(parser.parse_args().csv)
