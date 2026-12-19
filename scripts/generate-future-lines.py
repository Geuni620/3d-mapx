"""장래 노선 조사 자료(plans.json)를 소요시간 계산용 future-lines.json으로 가공한다.

python3 scripts/generate-future-lines.py PLANS_JSON

원본 조사 파일은 저장소 밖에 보관한다. 해당 원본에 대한 공식 자료 보정은
scripts/data/future-lines-review.json에서 읽고 두 입력의 해시를 별도로 기록한다.

- 반영 기준: 원본과 공식 자료 보정에서 "착공"으로 분류한 사업만 included=true.
- 선형은 plans.json의 OSM 매핑/개략선과 atlas의 옥정–포천 OSM 선형을 사용한다.
- 경로 계산용 역 순서와 역간 거리는 아래 CHAINS에 적은 선형 조각 순서대로 이은 한 줄 위에 역을 투영해 구한다.
  조각 사이 빈틈과 approx 조각은 직선 개략으로 보고 approxMeters에 따로 기록한다.
- 좌표가 없거나 선형에서 1.2km 넘게 떨어진 역은 경로 계산에서 빼고 사유를 남긴다. 위치를 지어내지 않는다.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GRAPH = ROOT / "src/features/travel-time/data/subway-travel-graph.json"
REGIONAL_DIR = ROOT / "src/features/travel-time/data/regional"
OUTPUT = ROOT / "src/features/travel-time/data/future-lines.json"
REVIEW = ROOT / "scripts/data/future-lines-review.json"
ALIGNMENTS = ROOT / "src/features/atlas/data/rail-alignments.json"
SNAP_LIMIT_METERS = 1200

# 경로 계산에 쓰는 선형 조각 순서. (조각 번호, 뒤집기). 여기 없는 노선은 지도 표시만 한다.
CHAINS = {
    "GTXA_LINK": [(0, False)],
    "SINAN": [(0, False)],
    "DONGBUK": [(0, False)],
    "SBD_HOMAESIL": [(0, False)],
    "DOBONG_OKJEONG": [(3, False), (0, False), (1, False)],
    "GTXB": [(0, False), (2, False), (3, False)],
    "GTXC": [(4, False), (2, False), (1, False), (5, False), (6, False), (7, False)],
    "L9EXT": [(0, False)],
    "WOLPAN": [(3, False), (4, False), (1, False)],
    "INDONG": [(0, False)],
}

# 경로 계산에서 제외하는 이유가 자료 밖 판단인 경우만 적는다.
NOT_ROUTED = {
    "DAEJANG": "정거장 좌표 미확보",
    "WIRYE_TRAM": "정거장 좌표 미확보",
}

# 직결 운행: 기존 호선 종점에서 갈아타지 않고 이어 달린다.
# junction 승강장은 장래선 경로의 한 역이 되고, 같은 이름의 장래선 자체 역은 대신 빠진다(replaces).
THROUGH_SERVICE = {
    "DOBONG_OKJEONG": {"service": "7", "junctions": ["7:장암"]},
    "GTXA_LINK": {"service": "GTXA", "junctions": ["GTXA:서울역", "GTXA:수서"], "replaces": ["서울역", "수서"]},
    "SBD_HOMAESIL": {"service": "SBD", "junctions": ["SBD:광교중앙"]},
    "L9EXT": {"service": "L9", "junctions": ["L9:중앙보훈병원"]},
}

# plans.json 정차역 목록에 없지만 근거가 있는 정차역. 기존 역 좌표를 쓰고 그 역과 환승으로 잇는다.
WOLPAN_STATION_SOURCE = "https://www.siheung.go.kr/portal/contents.do?mId=0517020300"
# 정거장 목록은 국토부 첨부 노선도(그림)에서 읽었다. 정차 순서는 선형 위 투영으로 정한다.
GTXB_MAP_SOURCE = "https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=95090830"
GTXB_MAP_BASIS = "국토교통부 보도참고자료 2025-04-01 첨부 GTX-B 노선도의 정거장"
GTXC_MAP_SOURCE = "https://www.molit.go.kr/USR/NEWS/m_72/dtl.jsp?id=95088601"
GTXC_MAP_BASIS = "국토교통부 보도참고자료 2023-07-19 첨부 GTX-C 노선도의 정거장(본문 \"덕정역부터 수원역까지 14개 정거장\")"
SINAN_STATION_SOURCE = "https://www.nextrain.co.kr/railroad/station"
EXTRA_STOPS = {
    "SINAN": [
        {
            "name": "신독산",
            "kind": "신설",
            "coordinate": [126.897849, 37.46805],
            "coordSource": "OSM 신안산선 신독산역 출구공사(way 977858883·977858882) 사이 시흥대로 중점 — 위치 근사",
            "basis": "넥스트레인 정거장 계획 '독산 정거장'(서울시 금천구 독산동 292-3 일대, 1호선 독산역 비환승). 기존 1호선 독산역과 구분해 통칭 '신독산'으로 표기",
            "url": SINAN_STATION_SOURCE,
        },
    ],
    "L9EXT": [
        {"id": "L9EXT:941", "name": "고덕(941)", "at": "5:고덕",
         "basis": "강동구 9호선 4단계 사업 자료의 고덕 정거장(5호선 환승)",
         "url": "https://gangdong.go.kr/web/mayor/bbs/hotissue/58023"},
    ],
    "WOLPAN": [
        {"name": "월곶", "at": "SB:월곶", "basis": "노선명의 기점(월곶∼판교 복선전철)"},
        {"name": "시흥시청", "at": "SH:시흥시청", "basis": "시흥시 사업구간의 시흥시청 정차", "url": WOLPAN_STATION_SOURCE},
        {"name": "광명", "at": "1:광명", "basis": "시흥시 사업구간의 광명KTX 정차", "url": WOLPAN_STATION_SOURCE},
        {"name": "안양", "at": "1:안양", "basis": "시흥시 사업구간의 안양 정차", "url": WOLPAN_STATION_SOURCE},
        {"name": "인덕원", "at": "4:인덕원", "basis": "시흥시 사업구간의 인덕원 정차", "url": WOLPAN_STATION_SOURCE},
        {"name": "판교", "at": "SBD:판교", "basis": "노선명의 종점(월곶∼판교 복선전철)"},
    ],
    "INDONG": [
        {"name": "인덕원", "at": "4:인덕원", "basis": "노선명의 기점(인덕원∼동탄)"},
    ],
    "GTXB": [
        *({"name": name, "at": at, "basis": GTXB_MAP_BASIS, "url": GTXB_MAP_SOURCE} for name, at in [
            ("인천대입구", "IC1:인천대입구"), ("인천시청", "IC1:인천시청"), ("부평", "1:부평"),
            ("부천종합운동장", "7:부천종합운동장"), ("신도림", "1:신도림"), ("여의도", "5:여의도"), ("용산", "1:용산"),
        ]),
        {"name": "청량리", "at": "1:청량리", "basis": "국토교통부 정책브리핑 2024-02-28 \"남양주 마석에서 청량리까지 … 23분\"",
         "url": "https://www.korea.kr/news/policyNewsView.do?newsId=148926423"},
        {"name": "서울역", "at": "1:서울역", "basis": "국토교통부 정책브리핑 2022-03-22 \"마석역에서 서울역까지 약 27분\"",
         "url": "https://www.korea.kr/briefing/policyBriefingView.do?newsId=148900078"},
    ],
    # 상록수는 금정에서 갈라지는 지선이다. 본선 선형에서 멀어 경로 계산 제외 목록에 남는다.
    "GTXC": [
        *({"name": name, "at": at, "basis": GTXC_MAP_BASIS, "url": GTXC_MAP_SOURCE} for name, at in [
            ("광운대", "1:광운대"), ("청량리", "1:청량리"), ("왕십리", "2:왕십리"), ("양재", "3:양재"), ("상록수", "4:상록수"),
        ]),
        {"name": "정부과천청사", "at": "4:정부과천청사", "url": GTXC_MAP_SOURCE,
         "basis": "국토교통부 보도참고자료 2023-07-19 \"창동역부터 정부과천청사역까지 지하 대심도 전용 구간\""},
    ],
}

# 원본 조사 자료가 다른 노선의 역을 정차역으로 붙인 경우. 사유는 공식 자료 보정의 conflicts에 남긴다.
MISASSIGNED_STOPS = {"GTXC": ["과천정보타운"], "SINAN": ["독산"]}

# 화면 칩·범례용 짧은 이름. 9호선 4단계를 "9호선"으로만 쓰면 기존 9호선 전체로 오해된다.
SHORT_NAMES = {
    "GTXA_LINK": "GTX-A 삼성 연결",
    "L9EXT": "9호선 4단계",
    "SBD_HOMAESIL": "신분당선 연장",
    "DOBONG_OKJEONG": "7호선 연장",
    "BYEOLNAE_EXT": "별내선 연장",
}

# 지도 표시에서 뺄 조각. 정차역 목록 밖 구간을 개통 노선처럼 보이지 않게 한다.
HIDDEN_PARTS = {"SINAN": {6: "여의도–서울역(2단계) 선형: plans.json 정차역 목록 밖", 7: "여의도–서울역(2단계) 선형: plans.json 정차역 목록 밖"}}


def haversine(a, b):
    dlon, dlat = (math.radians(y - x) for x, y in zip(a, b))
    h = math.sin(dlat / 2) ** 2 + math.cos(math.radians(a[1])) * math.cos(math.radians(b[1])) * math.sin(dlon / 2) ** 2
    return 2 * 6_371_008.8 * math.asin(math.sqrt(h))


def simplify(points, tolerance_meters=8.0):
    if len(points) < 3:
        return points
    scale = math.cos(math.radians(points[0][1]))

    def xy(p):
        return p[0] * scale * 111_320, p[1] * 110_540

    def offset(p, a, b):
        (ax, ay), (bx, by), (px, py) = xy(a), xy(b), xy(p)
        dx, dy = bx - ax, by - ay
        length = dx * dx + dy * dy
        t = 0 if length == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / length))
        return math.hypot(px - ax - t * dx, py - ay - t * dy)

    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        best, index = 0.0, None
        for i in range(first + 1, last):
            distance = offset(points[i], points[first], points[last])
            if distance > best:
                best, index = distance, i
        if index is not None and best > tolerance_meters:
            keep[index] = True
            stack += [(first, index), (index, last)]
    return [p for p, k in zip(points, keep) if k]


def rounded(points):
    return [[round(p[0], 5), round(p[1], 5)] for p in points]


def build_chain(corridor, chain):
    """선형 조각을 한 줄로 잇고, 점마다 누적거리와 개략 여부를 남긴다."""
    parts = corridor["geometry"]["parts"]
    points, cumulative, approx = [], [], []
    for index, flip in chain:
        part = parts[index]
        coords = list(reversed(part["coords"])) if flip else list(part["coords"])
        is_approx = part["kind"] != "osm"
        for j, coord in enumerate(coords):
            if points:
                gap = haversine(points[-1], coord)
                cumulative.append(cumulative[-1] + gap)
                # 조각 사이 50m 넘는 빈틈은 직선 개략이다.
                approx.append(is_approx or (j == 0 and gap > 50))
            else:
                cumulative.append(0.0)
                approx.append(is_approx)
            points.append(coord)
    return points, cumulative, approx


def project(points, cumulative, coordinate):
    best = None
    scale = math.cos(math.radians(coordinate[1]))
    for i in range(len(points) - 1):
        a, b = points[i], points[i + 1]
        dx, dy = (b[0] - a[0]) * scale, b[1] - a[1]
        px, py = (coordinate[0] - a[0]) * scale, coordinate[1] - a[1]
        length = dx * dx + dy * dy
        t = 0 if length == 0 else max(0, min(1, (px * dx + py * dy) / length))
        point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
        offset = haversine(point, coordinate)
        if best is None or offset < best[0]:
            best = (offset, cumulative[i] + (cumulative[i + 1] - cumulative[i]) * t, i, point)
    return best


def slice_chain(points, cumulative, approx, start, end):
    """누적거리 start~end 사이 선형과 그중 개략 구간 길이."""
    lo, hi = min(start, end), max(start, end)

    def at(meters):
        for i in range(1, len(points)):
            if cumulative[i] >= meters:
                span = max(1e-9, cumulative[i] - cumulative[i - 1])
                r = (meters - cumulative[i - 1]) / span
                a, b = points[i - 1], points[i]
                return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r]
        return points[-1]

    coords = [at(lo)] + [p for p, m in zip(points, cumulative) if lo < m < hi] + [at(hi)]
    approx_meters = 0.0
    for i in range(1, len(points)):
        a, b = max(lo, cumulative[i - 1]), min(hi, cumulative[i])
        if b > a and approx[i]:
            approx_meters += b - a
    if start > end:
        coords.reverse()
    return coords, approx_meters


def approval_for(corridor, stage):
    kind = "사업계획 승인" if "도시철도" in corridor["lineType"] else "실시계획 승인"
    if stage != "착공":
        return {"kind": kind, "note": f"{stage} 단계 — 승인·고시 이전이라 반영 기준 미충족"}
    if corridor["id"] == "GTXB":
        return {
            "kind": kind,
            "notice": "국토교통부고시 제2024-373호",
            "date": "2024-07-11",
            "note": "민자구간 실시계획 승인(기획서 기재). 고시 원문 URL 미대조",
        }
    return {"kind": kind, "note": "착공 확인, 고시번호 미확인"}


def apply_goyang_evidence(lines, by_id, snapshot_date):
    if str(snapshot_date)[:10] > "2026-12-03":
        return
    line = next((item for item in lines if item["id"]=="GOYANG_EP"),None)
    if not line or line["stage"]=="착공":
        return
    lh = "https://www.xn--3-3u6ey6lv7rsa.kr/kor/CMS/Board/Board.do?board_seq=516&mCode=MN024&mgr_seq=12&mode=view"
    city = "https://www.goyang.go.kr/news/user/bbs/BD_selectBbs.do?q_bbsCode=1090&q_bbscttSn=20260126140549401"
    line.update(stage="실시설계",statusNote="새절–고양시청 15.0km, 정거장 8곳 계획. 2027년 1월 착공과 2031년 12월 개통이 목표다.",
                length={"value":"15.0km","src":"LH 2026-09-30"},
                geometryNote="세 환승 예정지의 참고 위치 · 기존 새절·화정역과 GTX-A 창릉 공사 노드. 고양은평선 승강장 좌표 미확보")
    line["approval"]["note"]="실시설계 단계. 2027년 1월 착공 목표."
    line["stations"]=[]
    for label, existing in [("새절","6:새절"),("창릉",None),("화정","3:화정")]:
        coord=by_id[existing]["coordinate"] if existing else [126.8783923,37.6225834]
        line["stations"].append({"id":"GOYANG_EP:"+label,"name":label,"kind":"환승 예정지",
                                 "coordinate":coord,"coordSource":"기존역 위치" if existing else "GTX-A 공사 정거장 OSM node 12455789589",
                                 "sourceUrl":city,"transferTo":[]})
    reviewed=[{"org":"LH","title":"고양은평선 광역철도 건설 추진","date":"2026-09-30","url":lh,"tier":"1차"},
              {"org":"고양특례시","title":"고양은평선 사업 구간 및 3개 환승 계획","date":"2026-01-26","url":city,"tier":"1차"}]
    line["sources"]=reviewed+[s for s in line["sources"] if s["url"] not in (lh,city)]


def apply_official_review(lines, pending, by_id, review):
    by_line = {line["id"]: line for line in lines}
    for cid, fields in review["lines"].items():
        line = by_line[cid]
        reviewed_sources = fields["sources"]
        reviewed_urls = {s["url"] for s in reviewed_sources}
        # 9호선의 2023년 일정과 월판선의 종전 실명제 링크는 이번 공식 자료로 교체한다.
        retained = [s for s in line["sources"] if s["url"] not in reviewed_urls
                    and (cid not in {"L9EXT", "WOLPAN"} or s["tier"] != "1차")]
        changes = fields.copy()
        if "additionalConflicts" in changes:
            changes["conflicts"] = line["conflicts"] + changes.pop("additionalConflicts")
        line.update(changes, sources=reviewed_sources + retained)

    for cid, note in review["delayRiskNotes"].items():
        by_line[cid]["delayRisk"] = {"label": "2029 말 목표 · 지연 위험", "note": note}

    alignments = json.loads(ALIGNMENTS.read_text())
    for new_line in review["newLines"]:
        cid = new_line["id"]
        stations = []
        if cid == "ui-banghak":
            for station_id in ("UI:솔밭공원", "1:방학"):
                station = by_id[station_id]
                stations.append({
                    "id": f"{cid}:{station['name']}", "name": station["name"], "kind": "기존역 위치",
                    "coordinate": station["coordinate"], "coordSource": f"기준망 {station_id}",
                    "transferTo": [], "sources": new_line["sources"],
                })
        lines.append({
            **new_line, "included": new_line["stage"] == "착공", "milestones": [], "hiddenParts": [],
            "geometry": [way["path"] for way in alignments[cid]] if cid == "okjeong-pocheon" else [],
            "stations": stations,
        })

    confirmed = {by_line[cid]["name"] for cid in ("INDONG", "GTXC", "DAEJANG")}
    confirmed.add("창릉")
    pending["noOfficialYear"] = [name for name in pending["noOfficialYear"] if name not in confirmed]
    pending["noOfficialYear"].append("옥정–포천 광역철도")
    pending["noCoordinates"].extend(["옥정–포천 정거장 4곳", "우이신설 연장 중간역 2곳"])
    pending["unassignedStations"].remove("창릉")
    pending["displayOnlyStations"] = review["displayOnlyStations"]
    pending["excluded"] = [entry for entry in pending["excluded"] if entry["name"] != "옥정–포천선"]
    gtx = next(entry for entry in pending["excluded"] if "5호선 김포검단" in entry["name"])
    gtx["name"] = "GTX-D·E·F 등"
    pending["excluded"].append(review["gimpoExclusion"])


def generate(plans_path):
    plans_bytes = plans_path.read_bytes()
    review_bytes = REVIEW.read_bytes()
    review = json.loads(review_bytes)
    plans_sha = hashlib.sha256(plans_bytes).hexdigest()
    if plans_sha != review["plansSha256"]:
        raise ValueError("공식 자료 보정의 기준 plans.json과 SHA-256이 다릅니다.")
    plans = json.loads(plans_bytes)
    graph = json.loads(GRAPH.read_text())
    # 기준망 승강장: 1~8호선 + 수도권 광역·도시철도
    base = [{"id": s["id"], "name": s["complex"], "coordinate": s["coordinate"]} for s in graph["stations"]]
    for path in sorted(REGIONAL_DIR.glob("*.json")):
        base += [{"id": s["id"], "name": s["name"], "coordinate": s["coordinate"]} for s in json.loads(path.read_text())["stations"]]
    by_id = {s["id"]: s for s in base}
    plan_stations = {s["id"]: s for s in plans["stations"]}

    def base_transfers(station):
        result = []
        for candidate in base:
            distance = haversine(candidate["coordinate"], station["coordinates"])
            same_name = candidate["name"] == station["name"].split("(")[0].replace(" ", "")
            if (station["kind"] == "환승정차" and distance <= 500) or (same_name and distance <= 700):
                result.append(candidate["id"])
        return result

    lines = []
    for corridor in plans["corridors"]:
        cid = corridor["id"]
        stage = corridor["status"]
        parts = corridor["geometry"].get("parts") or []
        hidden = HIDDEN_PARTS.get(cid, {})
        display = [rounded(simplify(p["coords"])) for i, p in enumerate(parts) if i not in hidden]
        stations = []
        for sid in corridor["stations"]:
            s = plan_stations[sid]
            stations.append({
                "id": f"{cid}:{s['name']}",
                "sourceId": sid,
                "name": s["name"],
                "kind": s["kind"],
                "coordinate": [round(c, 6) for c in s["coordinates"]] if s.get("coordinates") else None,
                "coordSource": s.get("coordSource"),
                "transferTo": base_transfers(s) if s.get("coordinates") else [],
            })
        through = THROUGH_SERVICE.get(cid)
        if through:
            stations = [st for st in stations if st["name"] not in through.get("replaces", [])]
        stations = [st for st in stations if st["name"] not in MISASSIGNED_STOPS.get(cid, [])]
        for extra in EXTRA_STOPS.get(cid, []):
            kind = extra.get("kind", "환승정차")
            if "coordinate" in extra:
                coordinate = extra["coordinate"]
                coord_source = extra["coordSource"]
            else:
                coordinate = by_id[extra["at"]]["coordinate"]
                coord_source = f"기존 역 좌표({extra['at']}) — {extra['basis']}"
            stop = {"name": extra["name"], "kind": kind, "coordinates": coordinate}
            station = {
                "id": extra.get("id", f"{cid}:{extra['name']}"),
                "name": extra["name"],
                "kind": kind,
                "coordinate": coordinate,
                "coordSource": coord_source,
                "sourceUrl": extra.get("url"),
                "transferTo": [] if kind == "신설" else base_transfers(stop),
            }
            if cid in review["lines"] and extra.get("url"):
                station["basis"] = extra["basis"]
                station["sources"] = [next(s for s in review["lines"][cid]["sources"] if s["url"] == extra["url"])]
            stations.append(station)

        routing = {"enabled": False, "reason": NOT_ROUTED.get(cid, "반영 기준 미충족(지도 참고 표시만)")}
        if stage == "착공" and cid in CHAINS:
            points, cumulative, approx = build_chain(corridor, CHAINS[cid])
            placed, excluded = [], []
            for station in stations:
                if station["coordinate"] is None:
                    excluded.append({"station": station["id"], "reason": "좌표 미확보"})
                    continue
                offset, along, _, _ = project(points, cumulative, station["coordinate"])
                if offset > SNAP_LIMIT_METERS:
                    excluded.append({"station": station["id"], "reason": f"경로 선형에서 {round(offset)}m 떨어짐(지선 선형 미확보)"})
                    continue
                placed.append((along, station["id"], offset))
            for junction_id in (through or {}).get("junctions", []):
                offset, along, _, _ = project(points, cumulative, by_id[junction_id]["coordinate"])
                if offset > SNAP_LIMIT_METERS:
                    raise ValueError(f"{cid} 직결 역 {junction_id}이 선형에서 {round(offset)}m 떨어짐")
                placed.append((along, junction_id, offset))
            placed.sort()
            segments = []
            for (a_along, a, _), (b_along, b, _) in zip(placed, placed[1:]):
                coords, approx_meters = slice_chain(points, cumulative, approx, a_along, b_along)
                segments.append({
                    "from": a,
                    "to": b,
                    "meters": round(b_along - a_along),
                    "approxMeters": round(approx_meters),
                    "path": rounded(simplify(coords)),
                })
            routing = {
                "enabled": True,
                "order": [sid for _, sid, _ in placed],
                "snapOffsets": {sid: round(off) for _, sid, off in placed},
                "segments": segments,
                "excluded": excluded,
            }
            if through:
                routing["through"] = through
            if cid == "L9EXT":
                stations.sort(key=lambda station: station["id"])

        opening = {
            "year": corridor.get("targetYear"),
            "kind": corridor.get("targetKind"),
            "confidence": corridor["confidence"],
        }
        if corridor.get("reportedYear"):
            opening["reportedYear"] = corridor["reportedYear"]
        lines.append({
            "id": cid,
            "name": corridor["name"],
            "shortName": SHORT_NAMES.get(cid, corridor["name"].split(" ")[0]),
            "color": corridor["color"],
            "lineType": corridor["lineType"],
            "stage": stage,
            "statusNote": corridor.get("statusNote", ""),
            "included": stage == "착공",
            "approval": approval_for(corridor, stage),
            "opening": opening,
            "milestones": corridor.get("milestones", []),
            "length": corridor.get("length"),
            "geometryNote": corridor["geometry"].get("coordConfidence"),
            "hiddenParts": list(hidden.values()),
            "geometry": display,
            "stations": stations,
            "routing": routing,
            "sources": [{k: s.get(k) for k in ("org", "title", "date", "url", "tier")} for s in corridor["sources"]],
            "conflicts": corridor["conflicts"],
        })

    apply_goyang_evidence(lines,by_id,plans["meta"]["generated"])
    apply_official_review(lines, plans["pending"], by_id, review)
    result = {
        "source": "plans.json (원본 장래선 조사 자료)",
        "sourceSha256": plans_sha,
        "plansGenerated": plans["meta"]["generated"],
        "reviewSource": str(REVIEW.relative_to(ROOT)),
        "reviewSha256": hashlib.sha256(review_bytes).hexdigest(),
        "sourceGenerated": review["reviewed"],
        "osmAttribution": plans["meta"]["osmAttribution"],
        "confidence": plans["meta"]["confidence"],
        "rules": plans["meta"]["rules"] + [
            "status=착공만 반영(included). 기본계획·예타는 참고 표시만",
            "경로 계산 역간 거리는 선형 위 투영 거리, 빈틈·approx 조각은 approxMeters로 구분",
        ],
        "pending": plans["pending"],
        "lines": lines,
    }
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    for line in lines:
        routing = line["routing"]
        if routing["enabled"]:
            total = sum(s["meters"] for s in routing["segments"])
            approx = sum(s["approxMeters"] for s in routing["segments"])
            print(f"{line['id']}: {' → '.join(routing['order'])} · {total / 1000:.1f}km (개략 {approx / 1000:.1f}km)"
                  f" · 제외 {[e['station'] for e in routing['excluded']]}")
        else:
            print(f"{line['id']}: 표시만 — {routing['reason']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("plans", type=Path)
    args = parser.parse_args()
    generate(args.plans)
