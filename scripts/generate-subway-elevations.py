"""서울교통공사 역사심도정보 CSV를 OSM 역사 ID와 표시 고도·심도 메타데이터로 변환한다."""

import argparse
import csv
import hashlib
import io
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src/features/subway/data"
ADDITIONAL_DEPTHS = ROOT / "src/features/subway/xray/additional-rail-depths.json"
DEFAULT_CSV = ROOT / "scripts/data/seoul-metro-station-depth-20250814.csv"
SOURCE = "https://www.data.go.kr/data/15071319/fileData.do"
DEFAULT_ORIGINAL_FILENAME = "서울교통공사_역사심도정보_20250814.csv"
DEFAULT_REFERENCE_DATE = "2025-08-14"
LICENSE = "이용허락범위 제한 없음"
PROVIDER = "서울교통공사"
DATASET_NAME = "서울교통공사_역사심도정보"
CSV_NAMES = {
    1: {"서울역": "서울"},
    2: {"구로디지털단지": "구로디지털", "을지로3가": "을지3가", "을지로4가": "을지4가"},
    4: {"불암산": "당고개", "미아사거리": "미아삼거리"},
    5: {"동대문역사문화공원": "동대문운동장", "둔촌동": "둔촌", "애오개": "애오게"},
    6: {"디지털미디어시티": "DMC"},
    7: {"광명사거리": "광명", "숭실대입구": "숭실대", "신대방삼거리": "신대방", "자양": "뚝섬유원지"},
}
BYEOLLAE_STATIONS = {"별내", "다산", "동구릉", "구리", "장자호수공원"}
JINJEOP_STATIONS = {"별내별가람", "오남", "진접"}


def station_name(name):
    return name.split("(", 1)[0].strip()


def optional_float(value):
    return None if value in {"", "-"} else float(value)


def unmatched_note(line, name, has_additional):
    if line == 2 and name == "까치산":
        return "Listed under Line 5 in official CSV (remark: 2호선(지선)환승)"
    if has_additional:
        return "Operated outside Seoul Metro; covered by additional-rail-depths.json"
    if line == 8 and name in BYEOLLAE_STATIONS:
        return "Byeollae Line extension (not included in Seoul Metro CSV)"
    if line == 4 and name in JINJEOP_STATIONS:
        return "Jinjeop Line extension (not included in Seoul Metro CSV)"
    return "Outside Seoul Metro operating section (Korail)"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", nargs="?", type=Path, default=DEFAULT_CSV)
    parser.add_argument("--original-filename", default=DEFAULT_ORIGINAL_FILENAME)
    parser.add_argument("--reference-date", default=DEFAULT_REFERENCE_DATE)
    args = parser.parse_args()
    raw = args.csv.read_bytes()
    sha256 = hashlib.sha256(raw).hexdigest()
    rows = list(csv.DictReader(io.StringIO(raw.decode("cp949"))))
    by_name = {(int(row["호선"]), station_name(row["역명"])): row for row in rows}
    additional = json.loads(ADDITIONAL_DEPTHS.read_text()) if ADDITIONAL_DEPTHS.exists() else {}

    structures = {}
    meters = {
        (int(row["호선"]), station_name(row["역명"])):
            (float(row["지반고"]), float(row["레일면고"]))
        for row in rows if row["지반고"] != "-" and row["레일면고"] != "-"
    }
    track_depths = {
        (int(row["호선"]), station_name(row["역명"])): float(row["선로기준정거장깊이"])
        for row in rows if row["선로기준정거장깊이"] != "-"
    }

    groups = {}
    matched_meters = set()
    matched_rows = set()
    altitudes = {}
    by_line = {}
    unmatched_app_stations = []
    total_app_stations = 0

    for line in range(1, 9):
        network = json.loads((DATA / f"osm-subway-line-{line}.json").read_text())
        line_total = len(network["stations"])
        line_matched = 0
        total_app_stations += line_total
        for station in network["stations"]:
            name = station_name(station["name"])
            key = (line, CSV_NAMES.get(line, {}).get(name, name))
            if key in by_name:
                row = by_name[key]
                matched_rows.add(key)
                line_matched += 1
                structures[station["id"]] = {
                    "floor": row["층수"],
                    "layout": row["형식"],
                    "depth": optional_float(row["정거장깊이"]),
                    "railDepth": track_depths.get(key),
                    "groundElevation": optional_float(row["지반고"]),
                    "railElevation": optional_float(row["레일면고"]),
                }
            else:
                has_additional = station["id"] in additional
                unmatched_app_stations.append({
                    "id": station["id"],
                    "line": line,
                    "name": station["name"],
                    "hasAdditionalOfficialDepth": has_additional,
                    "note": unmatched_note(line, name, has_additional),
                })
            if key not in meters:
                if key in track_depths:
                    altitudes[station["id"]] = -track_depths[key]
                continue
            matched_meters.add(key)
            transfer_name = "이수" if line == 4 and name == "총신대입구" else name
            groups.setdefault(transfer_name, []).append((station, *meters[key]))
        by_line[str(line)] = {
            "matched": line_matched,
            "total": line_total,
            "unmatched": line_total - line_matched,
        }

    unmatched_csv_rows = sorted(by_name.keys() - matched_rows)
    if unmatched_csv_rows:
        parser.error(f"OSM 역사와 연결하지 못한 CSV 행: {unmatched_csv_rows}")
    if matched_meters != meters.keys():
        parser.error(f"OSM 역사와 연결하지 못한 지반고·레일면고 CSV 행: {sorted(meters.keys() - matched_meters)}")

    for group in groups.values():
        for station, _, rail in group:
            # 가까운 환승 승강장은 같은 지표 기준으로 레일면고 차이를 보존한다.
            ground = max(other_ground for other, other_ground, _ in group if (
                abs(station["longitude"] - other["longitude"]) < 0.004
                and abs(station["latitude"] - other["latitude"]) < 0.004
            ))
            altitudes[station["id"]] = round(rail - ground, 2)

    payload = {
        "source": SOURCE,
        "originalFilename": args.original_filename,
        "referenceDate": args.reference_date,
        "license": LICENSE,
        "sha256": sha256,
        "stations": dict(sorted(altitudes.items())),
    }
    (DATA / "subway-station-elevations.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    )
    (DATA / "station-structures.json").write_text(
        json.dumps(structures, ensure_ascii=False, separators=(",", ":")) + "\n"
    )

    try:
        local_copy = str(args.csv.resolve().relative_to(ROOT))
    except ValueError:
        local_copy = args.csv.name

    additional_line7 = sum(1 for item in unmatched_app_stations if item["hasAdditionalOfficialDepth"])
    source_meta = {
        "datasetName": DATASET_NAME,
        "originalFilename": args.original_filename,
        "localCopy": local_copy,
        "referenceDate": args.reference_date,
        "sourceUrl": SOURCE,
        "provider": PROVIDER,
        "license": LICENSE,
        "sha256": sha256,
        "summary": {
            "csvRows": len(rows),
            "matchedStations": len(structures),
            "totalAppStationsLines1To8": total_app_stations,
            "unmatchedAppStationsLines1To8": len(unmatched_app_stations),
            "additionalOfficialLine7Stations": additional_line7,
            "byLine": by_line,
        },
        "unmatchedCsvRows": [],
        "unmatchedAppStations": sorted(
            unmatched_app_stations,
            key=lambda item: (item["line"], item["name"], item["id"]),
        ),
    }
    (DATA / "station-depth-source.json").write_text(
        json.dumps(source_meta, indent=2, ensure_ascii=False) + "\n"
    )
    print(
        f"Matched {len(structures)}/{total_app_stations} Lines 1-8 stations "
        f"({len(rows)} CSV rows, {len(unmatched_app_stations)} unmatched, "
        f"{additional_line7} covered by additional-rail-depths.json)"
    )


if __name__ == "__main__":
    main()
