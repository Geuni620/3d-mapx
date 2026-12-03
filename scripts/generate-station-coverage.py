"""현재 배포하는 자료로 노선별 수록·미확보 목록과 사진 출처표를 갱신한다."""
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import quote


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src/features/subway/data"
PUBLIC = ROOT / "public"
LICENSES = {
    "공공누리 제1유형": "https://www.kogl.or.kr/info/licenseType1.do",
    "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
    "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
}
ORDER = "L9 GJ GC SB GG SH AREX SBD GTXA UI SL GOLD UJB EVER IC1 IC2".split()


def read(path):
    return json.loads(path.read_text())


def attribution(photo):
    url = photo.get("sourceUrl") or "https://commons.wikimedia.org/wiki/File:" + quote(photo["file"].replace(" ", "_"))
    lines = [f"{photo['taken']}  {photo['author']}  {photo['license']}  {LICENSES[photo['license']]}", url]
    if photo.get("editNote"):
        lines.append(photo["editNote"])
    return lines


def generate():
    photos = read(DATA / "station-photos-2026.json")
    guides = set(read(DATA / "station-guides-2026.json"))
    surfaces = read(DATA / "station-surface-materials.json")
    areas = read(DATA / "station-facilities.json")["features"]
    extras = read(DATA / "regional-facilities.json")
    sites = read(DATA / "station-sites-2026.json")
    metrics = read(DATA / "station-public-metrics.json")["stations"]
    roofs = read(DATA / "station-canopy-footprints.json")["features"]
    registered_exits = [e for s in metrics.values() for e in s.get("entrances", {}).values()]
    by_page = {p["page"]: p for p in photos}
    by_stop = defaultdict(list)
    for photo in photos:
        for id_ in photo["stations"]:
            by_stop[id_].append(photo)
    exterior = {"osm-node-6048955206"} | {sid for s in sites for sid in s["stations"]}
    materials = {m["page"] for m in surfaces["materials"]}
    floor_ids = set()
    textured_ways = set()
    with_geometry = set()
    directly_linked = set()
    edge_ways = read(DATA / "photo-platform-edges-2026.json")
    official_edges = read(DATA / "registered-platform-edges.json")
    platforms = read(DATA / "registered-platforms.json")["stations"]
    screen_stations = set()
    official_screen_stations = set()
    exits_by_ref = defaultdict(set)
    for f in areas + extras["features"]:
        prop = f["properties"]
        ids = [f"osm-node-{i}" for i in prop["stations"]] + prop.get("regional", extras["shared"].get(prop["osm"], []))
        with_geometry.update(ids)
        directly_linked.update(ids)
        if prop["kind"]=="entrance" and prop["ref"]:
            for sid in ids:exits_by_ref[sid,prop["ref"]].add(prop["osm"])
        with_geometry.update(extras.get("interchange", {}).get(prop["osm"], {}).get("stations", []))
        if prop["osm"] in edge_ways:
            screen_stations.update(ids)
        if prop["osm"] in official_edges:official_screen_stations.update(ids)
        if prop["kind"] != "platform" or f["geometry"]["type"] != "Polygon" or prop["basis"] == "nearby":
            continue
        if any(p["subject"] in ("승강장", "공용 승강장") and str(p["page"]) in surfaces["floors"]
               and all(s in p["stations"] for s in ids) for p in by_stop.get(ids[0], [])):
            floor_ids.update(ids)
            textured_ways.add(prop["osm"])
    models = {s for s, records in by_stop.items() if any(p["page"] in materials or p.get("publicSpace") or
              p.get("facade") or (p.get("platform", {}).get("floor") and p.get("platform", {}).get("roof")) for p in records)} | exterior
    shaped = {sid for sid,records in by_stop.items() if any(p.get("publicSpace") or p.get("facade") or
              any(p.get("platform",{}).get(key) for key in ("roof","pillar","screenDoors")) for p in records)} | exterior
    lines = []
    for i in range(1, 9):
        lines.append((f"{i}호선", read(DATA / f"osm-subway-line-{i}.json")["stations"]))
    for key in ORDER:
        line = read(ROOT / f"src/features/travel-time/data/regional/{key.lower()}.json")
        lines.append((line["shortName"], line["stations"]))
    all_ids = {s["id"] for _, stations in lines for s in stations}
    numbered_ids = {s["id"] for _,stations in lines[:8] for s in stations}
    photo_exits = {}
    for photo in photos:
        if photo["subject"] not in ("공용 출입구","출입구"):continue
        refs={a or b for a,b in re.findall(r"(\d+(?:-\d+)?)\s*번\s*(?:출입구|출구|입구)|\bExit\s+(\d+(?:-\d+)?)\b",photo["file"],re.I)}
        if len(refs)!=1:continue
        ref=next(iter(refs))
        nodes=set().union(*(exits_by_ref[sid,ref] for sid in photo["stations"]))
        if len(nodes)==1:photo_exits[photo["page"]]=next(iter(nodes))
    observations = read(DATA / "station-field-observations.json")
    linked = {sid for r in observations for sid in [r["station"],*r.get("sharedStations",[])]}
    if not linked <= all_ids:
        raise ValueError("현장 취재 원문의 역 ID를 확인하세요.")
    evidence = by_stop.keys() | linked
    models |= linked
    shaped |= linked
    missing = all_ids - evidence
    no_images = missing - guides
    kinds = Counter(f["properties"]["kind"] for f in areas + extras["features"])
    report = ["# 수도권 전철 역사 자료 현황", "", "2026년 12월 4일 기준. 환승역은 노선별로 세며 공용 시설 도형과 사진 파일은 한 번씩 센다.", "",
              f"- 운행 노선 {len(lines)}개, 호선별 역사 {len(all_ids)}곳. OSM 여객시설이 연결된 곳은 {len(with_geometry)}곳이다. 이 중 {len(with_geometry-directly_linked)}곳은 같은 환승역 단지의 지상 출입구만 연결했다.",
              f"- 도형 {sum(kinds.values()):,}개에 승강장 {kinds['platform']:,}개, 출입구 {kinds['entrance']:,}개, 건물 {kinds['building']:,}개가 포함된다.",
              f"- 앱에 수록한 촬영본은 {len(by_stop)}곳 {len(photos)}장이다. 현장 사진 원문과 관찰 모형을 연결한 {len(linked)}곳을 포함해 사진 근거를 확인한 역은 {len(evidence)}곳이다. 공식 안내도 {len(guides)}곳 중 안내도만 있는 곳은 {len(missing & guides)}곳이다.",
              f"- 2026년 촬영으로 확인한 사진이 없는 곳은 {len(missing)}곳이다. 이 중 사진과 안내도가 모두 없는 곳은 {len(no_images)}곳이다.",
              f"- 원근 보정한 촬영면 {len(surfaces['materials'])}개, 원본 사진 {len(materials)}장. 지도에서 촬영 근거가 있는 형상·재질을 볼 수 있는 역은 {len(models)}곳이다. "
              f"이 중 {len(shaped & models)}곳에서 관찰된 외관·단면·표지 등의 형태를 함께 구성했고, {len(models-shaped)}곳은 보정한 면 견본을 볼 수 있다.",
              f"- 지도 외관·출입구 {len(exterior)}곳, 지도 바닥 {len(floor_ids)}곳({len(textured_ways)}개 승강장 도형), 사진으로 확인한 안전문 경계 {len(screen_stations)}곳. 항목 사이에 같은 역이 포함될 수 있다.",
              f"- 출입구 사진 {len(photo_exits)}장에 OSM 출구 {len(set(photo_exits.values()))}곳을 연결했다. 지도에서 표시하는 위치는 사진에 나오는 출구다.",
              f"- 국가철도공단의 2026년 6월 30일 승강장 자료 {sum(s['count'] for s in platforms.values()):,}건, 노선별 역 {len(platforms)}곳의 지상·지하 층을 연결했다. 촬영본 외에 공단 자료로 설치를 확인한 {len(official_screen_stations)}곳의 승강장 도형 {len(official_edges)}개에 선로 쪽 안전문 경계를 표시한다.",
              f"- 1~8호선 {len(numbered_ids)}곳 중 2026년 사진 근거 확인 {len(numbered_ids & evidence)}곳, 미확보 {len(numbered_ids - evidence)}곳. 서울교통공사 등록자료로 여객 면적 {len(metrics)}곳, 출구·차양 {len(registered_exits):,}건을 대조했다.", "",
              "| 노선 | 역사 | 여객시설 도형 있음 | 2026 사진 | 사진과 3D 비교 | 지도 외관 | 지도 바닥 | 안내도만 | 사진·안내도 미확보 |",
              "|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for label, stations in lines:
        ids = {s["id"] for s in stations}
        counts = [len(ids), *(len(ids & group) for group in (with_geometry, evidence, models, exterior, floor_ids, missing & guides, no_images))]
        report.append("| " + " | ".join([label, *map(str, counts)]) + " |")
    report.extend(["", "## 노선별 반영 및 추가로 필요한 자료", "",
                   "현장 사진은 2026년 촬영일·장소·이용허락을 확인한 자료를 수록했다. 아래 목록의 역에서도 일반 지도에서 운행 노선과 역 위치를 확인할 수 있다. 지도에 직접 적용하려면 해당 촬영면을 식별할 공용 출입구나 승강장·건물 외곽의 근거도 필요하다.", ""])
    for label, stations in lines:
        report.extend([f"### {label}", ""])
        for title, group in (("지도 외관·출구 실사",exterior), ("지도 승강장 바닥 실사",floor_ids),
                             ("현장 사진 수록",by_stop.keys()), ("촬영 원문과 관찰 모형",linked), ("공식 안내도만 있음", missing & guides), ("사진·안내도 미확보", no_images),
                             ("환승역 단지 출입구만 연결", with_geometry-directly_linked), ("연결된 시설 도형 미확보", all_ids - with_geometry)):
            names = sorted(s["name"] for s in stations if s["id"] in group)
            if names: report.append(f"- **{title} {len(names)}곳**  " + ", ".join(names))
        report.append("")
    report.extend(["## 원문에서 확인한 여객 공간","",
                   "다음 모형은 현장 사진을 원문으로 열람하고 확인한 공개 공간을 자체 도형·재질로 구성했다. 지도에서 대응하는 출구가 확인되면 그 좌표에, 실내 촬영 지점을 특정하기 어려우면 해당 호선 역 중심에 관찰 구간으로 표시한다. 실측 외관과 원근 보정 재질은 별도로 집계한다.",""])
    for r in observations:
        photo = f" · [촬영본]({r['photoSource']})" if r.get("photoSource") else ""
        timing = f" · [촬영 시기 대조 자료]({r['dateSource']})" if r.get("dateSource") else ""
        frontage = f" · [건물 경계](https://www.openstreetmap.org/{r['frontage']['way']})" if r.get("frontage") else ""
        report.append(f"- **{r['label']}** · {r['dated']}. {r['scale']} [현장 사진 원문]({r['source']}){photo}{timing}{frontage}")
    report.extend(["", "## 노선 및 출입구 대조 근거","",
                   f"서울교통공사 2026년 8월 31일 등록자료에는 출구 폭이 있는 {sum(e['width'] is not None for e in registered_exits):,}건과 측정 예정 {sum(e['width'] is None for e in registered_exits)}건이 있다. "
                   f"OSM 차양 외곽 {len(roofs)}개는 공사 등록 출구와 노드를 공유하거나 위치·폭이 일치한 경우다. 지붕 높이를 모르는 곳은 평면 외곽을 표시한다. [공사 출구·차양 등록자료](https://www.data.go.kr/data/15082999/fileData.do) · [대합실·승강장 면적](https://www.data.go.kr/data/15060120/fileData.do)","",
                   "국가철도공단 역사정보의 수도권 전철 운영기관 791행을 지도 역 ID 786개에 대응시켰다. 이 중 코레일 수도권 12개 구간은 303행이다. 7호선 총신대입구(이수)와 인천2호선 서구청(현 서해구청)은 역번호·위치와 함께 대조했다. [국가철도공단 역사정보](https://data.kric.go.kr/rips/M_01_01/detail.do?id=32) · [코레일 수도권 노선도](https://info.korail.com/info/contents.do?key=2950)","",
                   "등록자료와의 차이 14건은 GTX-A 9개 역, 2호선 까치산, 경춘선 청량리·회기, 수인분당선 청량리, 경의중앙선 도라산이다. GTX-A 두 구간은 별도로 확인했다. 도라산은 예약 관광 운행으로 표시한다. [GTX-A 북부](https://cppr.koti.re.kr/site/railwyDetail?railwyId=RID241201000022) · [GTX-A 남부](https://cppr.koti.re.kr/site/railwyDetail?railwyId=RID241201000009) · [도라산 관광 운행](https://info.korail.com/info/selectBbsNttView.do?bbsNo=199&key=911&nttNo=26549)","",
                   "인천교통공사 출구 등록자료에서 70개 역 323개 출구 번호를 연결했다. 60개 역에는 역 안의 여러 출구에 동일한 위경도가 기재돼 있어 개별 출구 위치는 OSM 도형을 사용한다. [공사 출구 원본](https://www.data.go.kr/data/15166820/fileData.do)",""])
    (ROOT / "docs/station-coverage-2026.md").write_text("\n".join(report))
    credits = ["2026년 역사 현장 사진", "열람용으로 축소하여 WebP로 변환했다. 각 원본의 이용허락이 적용된다.", ""]
    for photo in sorted(photos, key=lambda p: p["page"]):
        credits.extend([f"{photo['page']}.webp  {photo['file']}", *attribution(photo), ""])
    (PUBLIC / "station-photos-2026/credits.txt").write_text("\n".join(credits))
    credits = ["수도권 역사 실사 모형", "촬영면을 분리하여 원근을 보정하고 지도 좌표에 배치했다. 기하와 촬영되지 않은 면은 근사다.", ""]
    for site in sites:
        credits.extend([site["file"] + " · " + site["label"], "https://www.openstreetmap.org/" + (site.get("source") or f"way/{site['way']}")])
        if site.get("source") and site.get("way"):
            credits.append(f"https://www.openstreetmap.org/way/{site['way']}")
        for page in site.get("referencePages", [site["page"]]):
            photo = by_page[page]
            credits.extend([photo["file"], *attribution(photo)])
        credits.append("")
    credits.extend(["현장 사진 원문을 보고 자체 도형과 재질로 구성한 모형", ""])
    for record in observations:
        credits.extend([record["file"] + " · " + record["label"], record["author"] + " · " + record["dated"], record["source"]])
        if record.get("photoSource"):
            credits.append(record["photoSource"])
        if record.get("frontage"):
            credits.append("https://www.openstreetmap.org/" + record["frontage"]["way"])
        credits.append("")
    (PUBLIC / "station-models/photograph-credits.txt").write_text("\n".join(credits))


if __name__ == "__main__":
    generate()
