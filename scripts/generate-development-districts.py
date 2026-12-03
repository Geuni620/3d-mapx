"""수도권 사업지구 목록과 지도에서 같은 사업번호의 경계를 결합한다.

uv run --with shapely scripts/generate-development-districts.py
"""
import argparse
import html
import json
import re
from datetime import date
from pathlib import Path
from urllib.request import urlopen

from shapely import from_wkt, get_parts, set_precision
from shapely.geometry import mapping
from shapely.ops import transform


INDEX = "https://www.jigu.go.kr/index.do"
GEOMETRY = "https://map.jigu.go.kr/map/selectDstrcData.json?dstrcNo="
DETAIL = "https://map.jigu.go.kr/dstrc/dstrcInfo.do?gubun=detailInfo&dstrcAppnNo="
DEST = Path(__file__).resolve().parents[1] / "src/features/atlas/data/development-districts.json"
STAGES = {"지구지정", "지구변경", "개발계획", "개발변경", "실시계획", "실시변경", "부분준공"}


def category(name):
    for term, kind in [("택지개발", "택지개발"), ("공공주택지구", "공공주택"), ("도시개발", "도시개발")]:
        if term in name.replace(" ", ""):
            return kind
    return None


def planned_population(page, code):
    detail = re.search(r'id="dstrcInfo" value="([^"]*)"', page)
    if not detail or not re.search(r"dstrcAppnNo=" + re.escape(code) + r"(?:,|})", html.unescape(detail[1])):
        raise ValueError(f"계획인구 사업번호 불일치: {code}")
    field = re.search(r"<th[^>]*>\s*<strong>계획인구</strong>\s*</th>\s*<td[^>]*>(.*?)</td>", page, re.S)
    if not field:
        raise ValueError(f"계획인구 항목 누락: {code}")
    value = re.sub(r"[\s,]", "", html.unescape(re.sub("<[^>]*>", "", field[1])))
    if value in ("", "-", "고시문미기재"):
        return None
    match = re.fullmatch(r"(\d+)(?:명|인)?", value)
    if not match:
        raise ValueError(f"계획인구 단위 확인 필요: {code} {value}")
    return int(match[1])


def generate(cache):
    cache.mkdir(exist_ok=True, parents=True)
    def fetch(name, url):
        path = cache / name
        if not path.exists():
            with urlopen(url, timeout=45) as response:
                path.write_bytes(response.read())
        return path.read_text()

    page = fetch("index.html", INDEX)
    as_of = re.search(r"반영일자\s*:\s*([\d.]+)", page)[1].replace(".", "-")
    entries = json.loads(html.unescape(re.search(r'id="autoDstrcNmList" value="([^"]+)', page)[1]))
    features, missing = [], []
    for item in entries:
        code, name = item["code"], item["dstrcNm"]
        kind = category(name)
        if code[:2] not in {"11", "28", "41"} or item["codeNm"] not in STAGES or not kind:
            continue
        record = json.loads(fetch(f"{code}.json", GEOMETRY + code)).get("dstrc") or {}
        metadata = dict(id=code, name=name, kind=kind, stage=item["codeNm"], location=item["lcNm"])
        metadata["plannedPopulation"] = planned_population(fetch(f"{code}-population.html", DETAIL + code), code)
        if not record.get("WKT"):
            missing.append(metadata)
            continue
        if record["ZONECODE"] != code:
            raise ValueError(f"사업번호 불일치: {code}")
        # 지도 응답의 WKT 축은 위도·경도 순서다. 내부 고리와 떨어진 구역을 보존한다.
        area = transform(lambda lat, lon: (lon, lat), from_wkt(record["WKT"]))
        outline = set_precision(area.simplify(0.000035, preserve_topology=True), 0.000001)
        if outline.is_empty or not outline.is_valid or outline.geom_type not in {"Polygon", "MultiPolygon"}:
            raise ValueError(f"경계 오류: {code}")
        west, south, east, north = outline.bounds
        if not (124 < west <= east < 130 and 35 < south <= north < 39):
            raise ValueError(f"좌표계 오류: {code}")
        point = max(get_parts(outline), key=lambda part: part.area).representative_point()
        metadata.update(period=(record.get("BSNS_OPERTN_PD") or "").strip(), mapStage=record.get("STEP_NM"),
                        area=record.get("AR"), law=record.get("LAWORD_NM"), operator=record.get("OPERTN_PROFS_NM"),
                        center=[round(point.x, 6), round(point.y, 6)], bounds=[west, south, east, north])
        features.append(dict(type="Feature", properties=metadata, geometry=mapping(outline)))
    if not features:
        raise ValueError("사업지구 경계가 없습니다.")
    result = dict(asOf=as_of, type="FeatureCollection", features=features, missing=missing)
    DEST.parent.mkdir(parents=True, exist_ok=True)
    DEST.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{as_of} · 경계 {len(features)} · 경계 미등록 {len(missing)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path("/tmp") / f"mapx-districts-{date.today()}")
    generate(parser.parse_args().cache)
