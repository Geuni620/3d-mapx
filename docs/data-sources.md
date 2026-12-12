# 데이터 출처와 이용 조건

2026년 12월 6일, `main`의 `9b3d114`에 들어 있는 자료를 기준으로 정리했다. **제공처**는 원자료를 만든 곳이고, **사용한 판본**은 앱에 반영한 자료의 날짜다. 기관이 파일을 갱신해도 이미 배포한 지도의 데이터는 자동으로 바뀌지 않는다. 실시간 조회를 사용하는 기능은 별도로 표시했다.

| 지도에서 궁금한 것 | 찾아볼 자료 |
| --- | --- |
| 선로·도로·주거단지의 위치는 어디에서 왔나? | [지도와 도로망](#지도와-도로망) |
| 열차 시각과 위치를 어디까지 알 수 있나? | [철도 운행과 실시간 위치](#철도-운행과-실시간-위치) |
| 이 버스는 어떤 길로 다니며 지금 위치는 어떻게 정했나? | [서울·경기 버스](#서울경기-버스) |
| 역까지 걷거나 자전거를 탈 때 몇 분으로 계산하나? | [길찾기와 환승](#길찾기와-환승) |
| 역의 깊이·승강장·출입구는 실제 크기인가? | [역사와 여객시설](#역사와-여객시설) |
| 장래선이 어느 해 경로에 왜 들어갔나? | [장래 철도](#장래-철도) |
| 사진이나 차량 모형을 다시 쓸 때 누구를 표시하나? | [사진과 3D 자산](#사진과-3d-자산) |

표의 **제한 없음**은 해당 제공처가 게시한 ‘이용허락범위 제한 없음’을 줄인 표현이다. **확인 불가**는 해당 항목의 원문이나 스냅샷에서 값을 확인할 수 없었다는 뜻이다. 사진·모형·지도 데이터에는 각각의 이용 조건이 적용된다.

## 지도와 도로망

| 원본과 제공처 | 사용한 판본·이용 조건 | 화면에 반영하는 방법과 범위 |
| --- | --- | --- |
| [OpenFreeMap](https://openfreemap.org/quick_start/)의 기본 지도, [OpenMapTiles](https://openmaptiles.org/) 스키마, [OpenStreetMap 기여자](https://www.openstreetmap.org/copyright) | 화면을 열 때 공급자의 `planet` 타일·글꼴·스프라이트를 요청한다. OSM 지리 데이터는 ODbL 1.0, OpenMapTiles 지도 스키마는 CC BY 4.0. | 도로·물·건물·지명 등 배경을 그린다. [지도 스타일](../src/app/map-style.ts)에서 실제 요청 주소를 확인할 수 있다. 배경과 아래의 자체 철도·길찾기 자료는 갱신 시점이 다를 수 있다. |
| [OSM 철도 관계 원본 예시 · 2호선](https://www.openstreetmap.org/relation/7625892) | 1~8호선 묶음에 기록된 수집일 2026-07-01. 추가 16개 노선 중 공항철도·GTX-A는 2026-12-03, 나머지는 2026-11-28. ODbL 1.0. | 노선 관계의 운행 계통, 정차 노드, 선로 way를 읽어 역 순서와 선형을 만든다. 추가 노선에서 이어지지 않는 선로의 거리는 근사로 표시한다. [1~8호선 관계 ID와 생성 과정](osm-subway-network.md) · [광역 노선별 자료](../src/features/travel-time/data/regional) |
| [Geofabrik 대한민국 OSM 추출본](https://download.geofabrik.de/asia/south-korea.html) | 도로 원본 시각 2026-12-01 20:58:13 UTC. 국내 파일에서 수도권을 추출. ODbL 1.0. | 도로 종류, 통행 제한, 일방통행, 공유 노드로 보행·차량 등의 방향별 연결을 만든다. 65개 압축 타일을 필요할 때 읽는다. 공사·실시간 정체·회전 제한 관계는 반영하지 않는다. [타일 목록](../public/street-network/index.json) · [추출 코드](../scripts/generate-street-network.py) |
| 같은 OSM 추출본의 주거단지 경계 | 위 도로망과 함께 만든 자료. ODbL 1.0. | 이름이 있는 닫힌 주거 경계에서 명칭·등록 주소·경계 내부 대표점·OSM way ID를 추출했다. 검색 후보 12,457개이며 주소가 빈 곳도 있다. 대표점은 길찾기의 출발·도착 후보로 쓴다. [단지 추출 기준](../scripts/generate-travel-places.py) |

## 철도 운행과 실시간 위치

| 원본과 제공처 | 사용한 판본·이용 조건 | 필드·가공·제약 |
| --- | --- | --- |
| [서울교통공사 서울 도시철도 열차운행시각표 · 15098251](https://www.data.go.kr/data/15098251/fileData.do) | 데이터 기준 2026-09-01, 포털 수정 2026-09-14. 수시 갱신, 제한 없음. | 영업일, 요일 종류, 열차번호, 방향, 역 코드, 도착·출발 시각, 종착역, 급행 여부를 OSM 정차 순서에 맞춘다. 24시 이후 표기는 같은 영업일의 다음 날로 처리한다. 2호선 본선은 [전용 시간표](../src/features/subway/data/line-2-timetable.json), 나머지 1~8호선 운행과 2호선 지선은 [통합 시간표](../src/features/subway/data/subway-timetable.json)에 있다. 역 사이 위치는 시간표와 선형을 이용한 추정이다. |
| [서울 열린데이터광장 실시간 지하철 위치정보 · OA-12601](https://data.seoul.go.kr/dataList/OA-12601/A/1/datasetView.do) | 실시간 API, 제한 없음. 서울시 인증키를 설정한 서버에서 2호선만 조회한다. | 열차번호, 역 ID·이름, 방향, 행선지, 진입·도착·출발 상태, 수신 시각으로 시간표를 보정한다. GPS 좌표는 제공받지 않는다. 번호가 다른 편성은 조건에 맞는 후보 한 개만 추정 연결한다. 키가 없으면 시간표를 쓰고, 관측이 오래되면 시간표로 복귀한다. [서버 중계](../server/subway-position.ts) · [응답 필드](../shared/subway-position.ts) |
| [한국천문연구원 2026년 월력자료](https://astro.kasi.re.kr/kor/life/post/calendarData?year=2026) · [2027년](https://astro.kasi.re.kr/kor/life/post/calendarData?year=2027) | 2026·2027년 공휴일. 원문 재배포 조건 확인 불가. | 한국 시각의 영업일을 평일·토요일·휴일로 나눠 시간표를 선택한다. 임시 운행 변경은 별도다. [영업일 코드](../src/features/subway/subway-service-day.ts) |
| [서울교통공사 관할 대조 · OA-22482](https://data.seoul.go.kr/dataList/OA-22482/F/1/datasetView.do), [코레일 광역 운영노선](https://info.korail.com/info/contents.do?key=1446), [광명셔틀 운행 안내](https://info.korail.com/info/selectBbsNttView.do?bbsNo=199&key=911&nttNo=7670) | 구간 대조일 2026-11-28. OA-22482는 제한 없음. 코레일 안내문 재배포 조건 확인 불가. | 서울역~청량리와 코레일 직결 선로의 관할, 지선·셔틀을 구분한다. OSM 선로 태그와 시간표의 운행 계통을 결합한다. 선로 관할만으로 개별 열차 소속을 지정하지 않는다. [구간별 근거와 원본 해시](../src/features/subway/data/line-1-sections.json) |
| [국가철도공단 철도산업정보센터(KRIC) 표준데이터 역사 · 32](https://data.kric.go.kr/rips/M_01_01/detail.do?id=32) | 원본 해시는 저장돼 있다. 자료 기준일·갱신 주기·이용 조건은 등록 파일에서 확인 불가. | 역명·운영기관·노선을 지도 역 ID와 대조한다. 코레일 구간과 다른 운영사의 중복·예외를 보존한다. [기관·구간별 목록](../src/features/atlas/data/korail-registry.json) · [역별 대조 결과](station-coverage-2026.md#노선-및-출입구-대조-근거) |

### 광역·도시철도 열차 시각

추가 16개 노선 중 14개는 공표 시간표를 역간 주행시간·시간대별 배차로 변환했다. 아래 날짜는 앱에서 사용한 파일의 기준이며, 원문 파일명과 SHA-256은 [노선별 결과의 `source.files`](../src/features/travel-time/data/regional-timing)에 있다. 원본이 평일·휴일만 구분하면 토요일에 휴일표를 쓰며, 신분당선과 9호선은 토요일표를 따로 사용한다. KRIC 개별 파일의 이용 조건과 정기 갱신 주기는 확인 불가다. [변환 규칙](../scripts/generate-regional-timing.py)

| 적용 노선 | 원본 | 사용한 판본 |
| --- | --- | --- |
| 9호선 | [서울교통공사 15098251](https://www.data.go.kr/data/15098251/fileData.do)의 9호선 행 | 2026-09-01. 노선 파일의 `dataDate`에는 `1509-82-51`이 잘못 들어 있다. [9호선 파일](../src/features/travel-time/data/regional-timing/l9.json)의 원본 SHA-256이 1~8호선 시간표와 일치하며 포털에도 기준일이 명시돼 있다. |
| 경의중앙·경춘·수인분당·경강·서해선 | [KRIC 한국철도공사 운행정보 · 6](https://data.kric.go.kr/rips/M_01_01/detail.do?id=6) | 2026-05-31 |
| 공항철도 | [KRIC 공항철도 · 7](https://data.kric.go.kr/rips/M_01_01/detail.do?id=7) | 2025-12-31 |
| 신분당선 | [KRIC 신분당선 · 15](https://data.kric.go.kr/rips/M_01_01/detail.do?id=15) | 2026-09-30 |
| 인천1호선 | [KRIC 인천교통공사 · 816](https://data.kric.go.kr/rips/M_01_01/detail.do?id=816) | 2026-02-28 |
| 인천2호선 | 인천교통공사 [평일 상선](https://www.data.go.kr/data/15051210/fileData.do)·[하선](https://www.data.go.kr/data/15051208/fileData.do), [휴일 상선](https://www.data.go.kr/data/15051209/fileData.do)·[하선](https://www.data.go.kr/data/15051207/fileData.do) | 2025-06-30. 수시 갱신, 4종 모두 제한 없음. |
| 우이신설선 | [KRIC 우이신설선 · 911](https://data.kric.go.kr/rips/M_01_01/detail.do?id=911) | 2023-01-06 |
| 신림선 | [KRIC 신림선 · 1221](https://data.kric.go.kr/rips/M_01_01/detail.do?id=1221) | 2025-09-30 |
| 김포골드라인 | [KRIC 김포도시철도 · 903](https://data.kric.go.kr/rips/M_01_01/detail.do?id=903) | 2026-06-30 |
| 의정부경전철 | [KRIC 의정부경전철 · 17](https://data.kric.go.kr/rips/M_01_01/detail.do?id=17) | 2023-09-12 |

**GTX-A와 에버라인**은 구간 소요시간과 배차로 계산한다. GTX-A는 국토교통부가 발표한 운정중앙~서울역 22분, 수서~동탄 21분, 북부 첨두 배차 6.25분을 사용한다. 북부 비첨두와 남부 배차에는 앱의 가정이 들어간다. 에버라인은 KRIC 자료의 전 구간 28분과 운행시격을 사용한다. [국토교통부 2025-04-01 발표](https://www.korea.kr/news/policyNewsView.do?newsId=148941217) · [KRIC 용인경량전철 2025-03-31판](https://data.kric.go.kr/rips/dataset/download.file?type=filedata&id=16&operation=1) · [노선별 계산값](../src/features/travel-time/travel-time-parameters.ts)

## 서울·경기 버스

버스를 누르면 나오는 **정류장 순서**, 지도 위의 **도로 모양**, 화면에서 움직이는 **차량 위치**는 각각 다른 자료와 계산에서 나온다.

| 제공처·원본 | 사용한 판본·이용 조건 | 사용하는 필드와 처리 |
| --- | --- | --- |
| [서울시 노선별 정류소 · OA-1095](https://data.seoul.go.kr/dataList/OA-1095/S/1/datasetView.do) | 2026-11-02판. 수시 갱신, 제한 없음. | 노선 ID·이름, 정류소 순번, 노드 ID, ARS ID, 이름, 경위도를 읽어 승하차 순서를 구성한다. |
| [서울시 버스운행노선 정보 · OA-15066](https://data.seoul.go.kr/dataList/OA-15066/F/1/datasetView.do) | 2026-11-02판. 월간 갱신, 제한 없음. | 평일·토요일·휴일 배차, 첫차·막차, 유형을 결합한다. 배차가 비어 있는 노선에는 같은 요일·유형의 집계값을 대용한다. |
| [서울 교통데이터의 BIS 회차 정보](https://t-data.seoul.go.kr/dataprovide/trafficdataviewfile.do?data_id=54) | 앱에 기록한 갱신일 2026-12-04. 원문 표기 월 1회, 저작권자 표시(BY). | 회차 정류장 ID와 순번을 정류소 목록에 맞춰 방향을 나눈다. 회차를 검증하지 못한 서울 노선 6개는 제외했다. [사용한 CSV](https://t-data.seoul.go.kr/dataprovide/download.do?id=10247) |
| [경기버스정보 GBIS](https://gbis.go.kr/) | XLSX 3종 생성일 2026-12-04. 고정 주소의 파일은 교체될 수 있다. 파일별 이용 조건·주기 확인 불가. | 노선(`RouteInfo`), 노선별 경유 순서(`RouteStationInfo`), 정류소 위치(`StationInfo`)를 ID로 묶고 시군·노선 유형별 운행정보를 대조한다. 메타데이터 누락·예약형 등 제외 기록을 남긴다. [파일별 URL·해시·제외 건수](../src/features/travel-time/data/bus-network-sources.json) |
| [서울시 노선정보조회 · 15000193](https://www.data.go.kr/data/15000193/openapi.do) | `getRoutePath` 정적 수집. 원본 API 갱신 주기는 실시간이며 서울 형상 자체의 버전은 확인 불가. **공공누리 제1유형·출처표시, 제3자 저작권 표시 포함.** | 순서 있는 경로점을 정류장 진행 순서와 맞춰 방향별로 자른다. 1,429개 방향 패턴 중 1,357개에 도로 형상을 연결했다. |
| [경기도 기반정보 관리 · 15080658](https://www.data.go.kr/data/15080658/openapi.do) | `getBaseInfoItemv2`가 제공한 일괄 노선형상 버전 **20261205**. 원본 API 갱신 주기 실시간, 제한 없음. | 공식 노선형상 파일을 방향별로 자르고 단순화했다. 5,536개 패턴 중 5,524개에 도로 형상을 연결했다. [수집 경로](../scripts/fetch-bus-shapes.py) · [형상 가공](../scripts/pack-bus-shapes.py) |

현재 버스망에는 **서울 709개·경기 2,938개 노선**이 있다. 6,965개 방향 패턴 중 6,881개에 도로 형상이 연결됐다. 나머지 84개는 선택 경로에서 정류장을 이은 선으로 표시한다. 광역 화면의 움직이는 차량은 매칭된 도로 위에 나타난다. 시간표처럼 생성한 출발 시각과 유형별 평균 속도로 위치를 추정하므로, 특정 버스가 그 시각에 그 정류장을 지났는지는 알 수 없다. [버스망 생성](../scripts/generate-bus-network.py) · [지역별 형상 매칭 결과](../src/features/travel-time/data/bus-shapes-report.json)

## 길찾기와 환승

| 계산 항목 | 원자료·판본 | 적용 방식과 한계 |
| --- | --- | --- |
| 역간 차내시간과 대기 | 서울교통공사·광역 운영사 시간표, 위 철도 항목의 판본 | 현재 노선의 역간 시간과 시간대별 배차를 정차 기록에서 집계한다. 대기시간은 배차의 절반이라는 문헌 가정이다. [철도 경로 그래프](../src/features/travel-time/data/subway-travel-graph.json) · [대기시간 연구, 2021](https://www.kci.go.kr/kciportal/ci/sereArticleSearch/ciSereArtiView.kci?sereArticleSearchBean.artiId=ART002704467) |
| 환승거리와 보행 | [서울교통공사 환승역거리 소요시간 · 15044419](https://www.data.go.kr/data/15044419/fileData.do), 2026-08-31. 수시 갱신, 제한 없음. | 방향별 145행의 최단환승거리와 원문 보행속도 1.2m/s를 사용한다. 한쪽만 있으면 반대 방향에 같은 거리를 쓴다. 측정 거리가 없는 환승에는 앱 기본값이 적용된다. [수록 CSV](../scripts/data/seoul-metro-transfer-distance-20260831.csv) · [그래프 생성](../scripts/generate-subway-travel-graph.py) |
| 역 진입·진출과 장래 환승 | [신성일 외 연구, 2019](https://doi.org/10.12815/kits.2019.18.5.49), [국가철도공단 KR T-03011, 2025-07-04](http://www.kric.go.kr/jsp/board/portal/sub02/bui/railBuildList.jsp?q_type=KR003&q_bulid=1007) | 논문의 분석 가정에서 진입 3분·진출 1분을 가져왔다. 공단 기준의 환승통로 권고 길이 180m를 참고해 장래 환승의 기본값을 150초로 둔다. 개별 역 실측은 따로 표시한다. 원문 이용 조건은 자료별 확인이 필요하다. |
| 버스·승용차 통행속도 | [서울시 2025년 차량통행속도 보고서](https://news.seoul.go.kr/traffic/archives/417), 앱 확인일 2026-12-04 | 버스는 유형별 평균 속도, 승용차는 보조간선·도시고속도로 속도를 주행거리 구간에 적용한다. 경기 등에도 서울 값을 대용한다. 결행·정체·주차 가능 여부는 확인하지 않는다. 보고서 재배포 조건 확인 불가. |
| 자전거·따릉이 | [서울시·한양대 자전거 이용행태 연구, 2022](https://opengov.seoul.go.kr/research/26057146) · [서울시 따릉이 대여소 · OA-13252](https://data.seoul.go.kr/dataList/OA-13252/F/1/datasetView.do) | 연구의 도시부 평균 11.35km/h를 적용한다. 대여소는 2026년 6월 XLSX에서 좌표 2,789개를 추출했다. 대여소 자료는 제한 없음. 화면은 자전거·반납 거치대의 잔여 수량을 조회하지 않는다. [좌표 추출](../scripts/generate-ddareungi-docks.py) |

보행·승용차 경로는 연결된 OSM 도로를 사용한다. 세부 경로를 찾지 못한 구간, 보행·자전거 우회계수, 승하차·주차 시간은 추정이 포함된다. 비교 연도마다 같은 도로망과 버스망을 쓰며 장래 철도망을 바꿔 계산한다. 앱의 **소요시간 → 계산 근거**는 경로가 쓴 값의 이름·값·상태만 보인다. 항목별 단위·출처·확인일과 대용값 설명은 [연도별 소요시간 모델](travel-time-model.md#계산-모델)의 상수 표와 [계산 상수](../src/features/travel-time/travel-time-parameters.ts)에서 확인할 수 있다.

## 역사와 여객시설

수도권 24개 노선의 역 800건을 노선별로 집계했다. 환승역 단지에서는 같은 출입구나 건물의 OSM 객체를 여러 노선이 공유한다. 시설의 수록 여부와 역별 사진 확보 범위는 [역사 자료 현황](station-coverage-2026.md)에 있다.

| 원본과 제공처 | 사용한 판본·이용 조건 | 어디에 쓰였나 |
| --- | --- | --- |
| [Geofabrik OSM 여객시설](https://download.geofabrik.de/asia/south-korea.html) | 시설 파일 기준 2026-12-01, ODbL 1.0. | 승강장·출입구·역사 건물·환승 단지 관계를 역 ID와 연결했다. 3,898개 도형 중 승강장 704개, 출입구 3,067개, 건물 127개다. 출구만 공유하는 역도 있다. [1~8호선 시설](../src/features/subway/data/station-facilities.json) · [추가 노선 시설](../src/features/subway/data/regional-facilities.json) |
| [서울교통공사 역사심도정보 · 15071319](https://www.data.go.kr/data/15071319/fileData.do) | 포털 판본 2025-08-14. 수시 갱신, 제한 없음. | 지반고·레일면고·층수·승강장 형식과 선로/승강장 기준 심도를 구분한다. 환승역은 같은 지표 기준으로 레일 높이 차를 보존한다. 카드에는 레일면 기준값을 사용한다. [고도 생성](../scripts/generate-subway-elevations.py) · [역사 구조](../src/features/subway/data/station-structures.json) |
| [9호선 2·3단계 역사 심도 · OA-22446](https://data.seoul.go.kr/dataList/OA-22446/L/1/datasetView.do) · [인천교통공사 역사심도및높이 · 15102668](https://www.data.go.kr/data/15102668/fileData.do) | 9호선 2026-01-31, 인천 2025-06-30. 두 자료 모두 제한 없음. | 9호선 언주~중앙보훈병원 13곳과 인천교통공사 관할 지하역 63곳의 값을 추가한다. 인천 자료에는 서울 7호선 인천·부천 구간도 포함된다. 역 사이는 양끝에 값이 있을 때만 보간한다. 층수만 있으면 미터 수를 비워 둔다. [추가 심도](../src/features/subway/xray/additional-rail-depths.json) · [심도 표시 규칙](../src/features/subway/xray/station-depth.ts) |
| [서울교통공사 역사운영 현황 · 15044440](https://www.data.go.kr/data/15044440/fileData.do) · [역사면적정보 · 15060120](https://www.data.go.kr/data/15060120/fileData.do) | 2026-08-31. 두 자료 모두 수시 갱신, 제한 없음. | 운영 현황 276행과 대합실·승강장 면적 277행을 호선별 역에 연결한다. 등록 면적만으로 실제 평면이나 내부 동선을 복원할 수는 없다. [대조 결과 및 원본 해시](../src/features/subway/data/station-public-metrics.json) |
| [서울교통공사 외부출입구·캐노피 · 15082999](https://www.data.go.kr/data/15082999/fileData.do) | 2026-08-31. 반기 갱신, 제한 없음. | 출구·차양 1,447건 중 폭 등록 1,434건, 측정 예정 13건이다. 출구 번호·위치·폭을 OSM과 대조해 차양 외곽 44개를 연결했다. 높이 근거가 없으면 평면만 표시한다. [차양 도형](../src/features/subway/data/station-canopy-footprints.json) |
| [인천교통공사 역 출입구 주변정보 · 15166820](https://www.data.go.kr/data/15166820/fileData.do) | 2026-09-21. 연간 갱신, 제한 없음. | 70개 역, 323개 출구 번호를 대조했다. 60개 역에서는 같은 역의 여러 출구에 동일 좌표가 등록돼 개별 출구 위치에 OSM 도형을 사용한다. [연결 결과](../src/features/subway/data/incheon-entrances.json) |
| [서울시메트로9호선 역 정보 · 구반포 예시](https://www.metro9.co.kr/prog/subwayInfo/kor/sub01_01/infoAjax.do?sbwyNo=4121) | 역별 운영사 안내 페이지. 기준일·갱신 주기·재배포 조건 확인 불가. | 운영사 역 코드와 승강장 형식(상대식 등)을 대조했다. 공간 치수나 시설물 위치는 별도의 근거가 필요하다. [역별 코드와 형식](../src/features/subway/data/line-nine-platform-layouts.json) |
| [2호선 객실 안내도 촬영 자료](https://knowck.com/portfolio/prt00030) · [서울시 현장 자료](https://mediahub.seoul.go.kr/archives/2014434) | 설치업체 사업기간 2022년 5~12월, 2024·2025년 자료로 일부 재대조. 개별 사진의 재배포 조건 확인 불가. | 본선의 문 열림 방향을 판독했다. 편성별 승강장 배정이 달라지는 성수·신도림은 자동 개방에서 제외한다. [근거 사진 및 방향표](../src/features/subway/line-2-platform-side.ts) |

**국가철도공단 승강장 정보**는 2026-06-30판 CSV 15개를 사용했다. 각 원문의 갱신 주기는 연간, 이용허락범위는 제한 없음이다. 운영사·노선·역·승강장 번호와 층을 대조해 지도 역 734곳에 승강장 1,535건을 연결했다. 안전문 설치가 등록돼 있고 선로 쪽 모서리를 식별할 수 있는 승강장에 표시한다. [등록자료와 파일별 해시](../src/features/subway/data/registered-platforms.json) · [결합 코드](../scripts/generate-registered-platforms.py)

| 원본 묶음 | 공공데이터포털 개별 데이터셋 |
| --- | --- |
| 서울 지하철 | [1호선 15041192](https://www.data.go.kr/data/15041192/fileData.do) · [2호선 15041195](https://www.data.go.kr/data/15041195/fileData.do) · [3호선 15041193](https://www.data.go.kr/data/15041193/fileData.do) · [4호선 15041194](https://www.data.go.kr/data/15041194/fileData.do) · [5호선 15041198](https://www.data.go.kr/data/15041198/fileData.do) · [6호선 15041199](https://www.data.go.kr/data/15041199/fileData.do) · [7호선 15041200](https://www.data.go.kr/data/15041200/fileData.do) · [8호선 15041201](https://www.data.go.kr/data/15041201/fileData.do) · [9호선 15041202](https://www.data.go.kr/data/15041202/fileData.do) |
| 광역·도시철도 | [공항철도 15041169](https://www.data.go.kr/data/15041169/fileData.do) · [신분당선 15041181](https://www.data.go.kr/data/15041181/fileData.do) · [에버라인 15041182](https://www.data.go.kr/data/15041182/fileData.do) · [인천교통공사 15041184](https://www.data.go.kr/data/15041184/fileData.do) · [코레일 15041187](https://www.data.go.kr/data/15041187/fileData.do) · [의정부경전철 15041203](https://www.data.go.kr/data/15041203/fileData.do) |

선로의 지상·지하 분류에는 OSM의 터널·교량 태그를, 승강장 정차 위치에는 선로·정차 노드·승강장 외곽을 사용한다. 자료가 부족한 구간에는 대표 치수가 들어간다. 터널 단면과 고가교의 구조 치수는 앱의 근사값이다. [선로 구분 가공](../scripts/generate-track-positions.py) · [정차 위치 대조 결과](platform-berth-audit.json)

## 장래 철도

| 원본과 제공처 | 사용한 판본·이용 조건 | 사용하는 필드와 처리 |
| --- | --- | --- |
| 국토교통부·국가철도공단·LH·지자체의 고시, 사업계획, 보도자료. 사업에 따라 언론 보도도 보조 근거로 기록 | 조사 입력 `plans.json` 생성일 2026-11-26, 검토표 2026-12-05, GTX-B·C 정차역 보강 2026-12-12. 발표일·기관·원문 URL·근거 등급은 사업별로 다르다. 문서·첨부 도면의 재이용 조건도 원문별로 확인한다. | 19개 장래선에 사업 단계와 승인·고시, 목표 시점, 준공·영업개통 구분, 정거장, 선형 출처, 불일치 근거, 경로 계산 가능 여부를 기록한다. 입력 해시는 남아 있고 원본 `plans.json`은 저장소에 없다. [사업별 검토표](../scripts/data/future-lines-review.json) · [최종 19개 사업·원문 목록](../src/features/travel-time/data/future-lines.json) · [생성기](../scripts/generate-future-lines.py) |
| [국토교통부 제5차 국가철도망 구축계획안 공청회](https://www.korea.kr/news/policyNewsView.do?newsId=148977224) · 사업별 정거장 자료 | 공청회 발표 2026-12-04. 월곶판교선은 [시흥시 사업구간](https://www.siheung.go.kr/portal/contents.do?mId=0517020300) 대조. | 2026·2030·2035·2040 비교 연도마다 계산에 쓸 수 있는 네트워크를 구성한다. 사업 단계·운행 가정·정거장 연결에 따라 지도 표시와 경로 반영 범위가 달라진다. 2040은 앱의 장기 비교 연도다. |
| 토지이음·LH·지자체 사업자료와 OSM 공사 위치 | 창릉역, GTX-A 평택지제 연장, 동탄 도시철도, 5호선 김포·검단 연장, 서부권 광역급행철도, 면목선 등. 사업별 기준일·문서 조건은 다르다. OSM 선형은 ODbL 1.0. | 지도 탐색에서 장래 철도 사업과 정거장을 보여준다. 창릉역은 LH의 2030년 목표와 OSM 공사 위치를 표시한다. 끝점·계획만 확인된 사업에는 실제 중간 선형이나 환승을 추가하지 않는다. [프로젝트별 출처 목록](../src/features/atlas/atlas-data.ts) · [추가 OSM 선형 추출](../scripts/generate-rail-alignments.py) |

**소요시간에 들어가는 근거의 예.** GTX-B는 마석~청량리 23분(2024-02-28), 인천대입구~서울역 약 30분·용산~상봉 15분(2022-03-22), GTX-C는 덕정~삼성 29분·수원~삼성 27분(2024-01-25), 신안산선은 한양대~여의도 25분(급행, 2019-08-22) 국토교통부 발표값을 구간별로 쓴다. 인덕원~동탄 45분은 수원시 사업 자료, 동북선 30.9km/h는 서울시 자료의 표정속도다. 9호선 4단계·신분당선 호매실·도봉산~옥정·GTX-A 삼성 연결은 이어지는 노선의 공표 시간표 값을 물려받는다. 월곶판교선의 속도와 독립 노선·GTX-B·C의 배차는 1차 자료를 찾지 못해 앱 가정이다(2026-12-12 확인). 사업별 표의 목표와 준공 일정을 현재 서비스 중인 시간표처럼 해석하지 않는다. [GTX-B 2024](https://www.korea.kr/news/policyNewsView.do?newsId=148926423) · [GTX-B 2022](https://www.korea.kr/news/policyNewsView.do?newsId=148900078) · [GTX-C 2024](https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=95089350) · [신안산선 2019](https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=95082698) · [수원시 인덕원~동탄](https://www.suwon.go.kr/webcontent/ckeditor/2025/9/8/5f9e65af-fca2-4a7b-8369-cb7178b91958.pdf) · [동북선 설명](https://mediahub.seoul.go.kr/archives/2006289) · [계산에 쓰는 값과 출처](../src/features/travel-time/travel-time-parameters.ts)

### 사업별 원문 찾아보기

‘2030부터’와 ‘2035부터’는 이번 판의 경로 엔진에 처음 포함하는 **비교 연도**다. 표는 해당 판단을 추적할 대표 원문을 연결하며, 전체 출처와 서로 다른 발표의 기록은 [장래선 데이터](../src/features/travel-time/data/future-lines.json)의 `sources`·`conflicts`에 있다.

| 사업 | 앱 반영 | 일정·좌표를 읽을 때 참고할 점 | 사용한 근거 |
| --- | --- | --- | --- |
| GTX-A 삼성 연결 | 2030부터 | 2028년은 과거 목표다. 2026년 발표에서 보강·재시공 방안 결정 전임을 확인했다. | [국토교통부 제공 · GTX-A · 2024-12-16](https://www.gtx-a.com/releaseDetail.do?boardId=148) · [국토교통부 · 2026-11-03](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156787717) |
| 신안산선 | 2030부터 | 2028년 말은 예상 일정이며 실시계획 변경 뒤 확정될 수 있다. | [경기도의회 · 2026-12-03](https://www.ggc.go.kr/site/proom/xb/lwmkr/lawmakerpressrelease/301186) · [국토교통부 · 2026-04-02](https://www.korea.kr/briefing/policyBriefingView.do?newsId=156752603) |
| 동북선 | 2030부터 | 2028년 8월은 준공기한이다. | [서울시 · 2026-11-19](https://www.seoul.go.kr/news/news_report.do?nttNo=470727) |
| 9호선 4단계 | 2030부터 | 공사기간과 연장 정거장 939~942의 위치 근거를 따로 기록했다. | [서울시 · 게시일 확인 불가](https://news.seoul.go.kr/citybuild/city_railroad) · [강동구 · 2026-12-01](https://gangdong.go.kr/web/mayor/bbs/hotissue/58023) |
| 월곶판교선 | 2030부터 | 2029년 12월 목표와 시흥시청·광명·안양·인덕원의 정차 근거를 각각 대조했다. | [국가철도공단 · 2024-10](https://www.kr.or.kr/boardCnts/fileDown.do?fileSeq=4b9f8158489036d8a8e2862fdf714b0a) · [시흥시 · 게시일 확인 불가](https://www.siheung.go.kr/portal/contents.do?mId=0517020300) |
| 인덕원–동탄선 | 2030부터 | 화성시 자료의 2029년 하반기 목표와 공정률 기준 시점이 함께 기록돼 있다. | [화성시 · 2026-10 기준](https://www.hscity.go.kr/component/file/ND_fileDownload.do?q_fileId=0e3c69dd-0309-411f-a71e-16d1a9b27645&q_fileSn=785523) |
| 신분당선 광교중앙~호매실 | 2030부터 | 2029년 12월 개통 목표를 사용한다. | [국토교통부 · 2026-09-17](https://www.korea.kr/news/policyNewsView.do?newsId=148972101) |
| 도봉산–옥정선 | 2030부터 | 공식 영업개통 연도 확인 불가. 모델은 준공 보도를 바탕으로 시나리오에 포함한다. | [경기도 · 2025-12-18](https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=626638) · [경인방송(경기도 공기연장 절차 보도) · 2026](https://news.ifm.kr/news/articleView.html?idxno=477514) |
| GTX-B | 2035부터 | 별내역의 2031년 잠정 목표와 마석~청량리 23분의 근거가 서로 다르다. 정차역은 국토부 첨부 노선도의 14곳 중 좌표가 없는 왕숙을 뺀 13곳이다. | [국토교통부 · 2026-10-30](https://www.korea.kr/news/policyNewsView.do?newsId=148974690) · [기재부·국토부(정책브리핑) · 2024-02-28](https://www.korea.kr/news/policyNewsView.do?newsId=148926423) · [국토교통부 노선도 · 2025-04-01](https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=95090830) |
| GTX-C | 2035부터 | 창동역에 대한 2031년 잠정 목표를 시나리오에 사용한다. 정차역은 국토부 자료의 14곳이며 과천 정차역은 정부과천청사다. 금정에서 갈라지는 상록수는 계산에서 뺐다. | [국토교통부 · 2026-10-30](https://www.korea.kr/news/policyNewsView.do?newsId=148974690) · [국토교통부 노선도 · 2023-07-19](https://www.molit.go.kr/USR/NEWS/m_72/dtl.jsp?id=95088601) |
| 대장–홍대선 | 지도 표시 | 2031년 개통 가능 전망. 계산에 필요한 정거장 좌표를 확보하지 못했다. | [국토교통부 · 2025-12-11](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156735145) |
| 위례선 트램 | 지도 표시 | 개통 연도 미정. 정거장 좌표를 확보하지 못했다. | [서울시 · 2026-10-28](https://www.seoul.go.kr/news/news_report.do?nttNo=468981) |
| 강동하남남양주선 | 지도 표시 | 기본계획의 2031년 목표를 기록했다. | [경기도 · 2024-12](https://gnews.gg.go.kr/briefing/brief_gongbo_view.do?BS_CODE=s017&number=64209) |
| 고양은평선 | 지도 표시 | LH의 2031년 개통 목표와 창릉역 환승계획을 기록했다. | [LH · 2026-09-30](https://www.xn--3-3u6ey6lv7rsa.kr/kor/CMS/Board/Board.do?board_seq=516&mCode=MN024&mgr_seq=12&mode=view) |
| 송파하남선 | 지도 표시 | 기본계획 승인과 2032년 목표를 기록했다. | [국토교통부(정책브리핑) · 2025-07](https://www.korea.kr/news/policyNewsView.do?newsId=148946338) |
| 별내선 연장 | 지도 표시 | 예타 통과를 전제로 한 보도가 있다. 공식 개통 연도는 확인 불가다. | [대한경제 · 2026-11-05](https://www.cnews.co.kr/uhtml/view.jsp?idxno=202611041400357930607) |
| 위례신사선 | 지도 표시 | 2035년은 예비타당성조사의 사업기간 끝 연도다. | [서울시 · 2026-03-10](https://www.seoul.go.kr/news/news_report.do?nttNo=453805) |
| 옥정–포천선 | 지도 표시 | 공식 목표는 2030년 하반기 공사 완료이며 정거장 좌표를 확보하지 못했다. | [경기도 · 2025-06-27](https://gnews.gg.go.kr/briefing/brief_gongbo_view.do?BS_CODE=s017&number=66542) |
| 우이신설 연장선 | 지도 표시 | 2032년 준공 목표. 신설 중간역 좌표와 운행 선형이 부족하다. | [서울시 · 2025-09-17](https://news.seoul.go.kr/citybuild/archives/528900) |

## 사진과 3D 자산

| 화면에 쓰인 자료 | 원본·이용 조건 | 파일에 적용한 가공과 표시 범위 |
| --- | --- | --- |
| 역사 현장 사진 | Wikimedia Commons 촬영자별 자료와 용인특례시 공개 사진. 2026년 촬영본 410장 중 CC0 328장, CC BY 4.0 73장, CC BY-SA 4.0 8장, 공공누리 제1유형 1장. | 촬영일·촬영자·역·원문을 연결하고 이미지를 축소해 WebP로 수록했다. 환승역 사진 한 장이 여러 노선에 연결될 수 있다. [촬영본별 저작자·라이선스·원문](../public/station-photos-2026/credits.txt) · [촬영일과 관찰 내용](../src/features/subway/data/station-photos-2026.json) |
| 승강장·외벽 재질과 역사 모형 | 위 촬영본 중 404장에서 원근을 보정한 촬영면 504개. 개별 원본의 라이선스와 변경 내역을 함께 기록한다. OSM 외곽은 ODbL 1.0. | 바닥·표지·외벽의 관찰면을 잘라 실제 방향과 연결한다. 외곽·출구와 대조할 수 없는 치수는 사진 비례로 근사한다. [재질별 크레딧](../public/station-surfaces-2026/credits.txt) · [모형별 기하 출처](../public/station-models/credits.txt) · [모형에 사용한 사진](../public/station-models/photograph-credits.txt) |
| 현장 사진을 원문에서만 열람하는 관찰 구간 | 서울시·지자체·운영사, 취재·개인 촬영 기록 등 26개 관찰 구간. 촬영 근거와 공개 범위는 레코드별로 다르다. | 해당 원문을 연결하고 사진으로 확인되는 부분을 자체 도형으로 구성한다. 모형이 적용되는 공간, 실제 좌표 사용 여부, 치수 근사 범위를 기록했다. [관찰 기록·날짜 판독 근거](../src/features/subway/data/station-field-observations.json) · [역별 원문 바로가기](station-coverage-2026.md#원문에서-확인한-여객-공간) |
| [서울교통공사 역이용안내도 · 15004974](https://www.data.go.kr/data/15004974/fileData.do) | 2026-08-31 ZIP, 수시 갱신, 제한 없음. | 호선별 안내도 276장을 원래 비율로 축소하고 OSM 역 ID로 연결했다. 사진이 없는 역에서도 확보된 안내도를 열 수 있다. [안내도 크레딧](../public/station-guides-2026/credits.txt) · [원본 해시와 변환](../scripts/generate-station-guides.py) |
| 열차 외형 GLB와 참고 사진 | LX9702와 각 제작자가 배포한 Flat face trains, Ricecooker trains, Seoul Metro 3000 series, SMRT Trains. 외형 자산은 CC BY-SA 4.0. Storybook 참고 사진에는 각자의 저작자·조건이 있다. | 1~8호선용 외형·텍스처·문을 미터 단위 GLB로 변환했다. 열차번호별 실차 배정은 시간표에서 확인할 수 없다. [제작자·원본 버전·변경 내역](../public/rolling-stock/credits.txt) · [참고 사진 목록](../src/features/subway/rolling-stock-gallery.stories.tsx) |
| 당산철교 차창 영상의 풍경·표고 | OpenFreeMap의 2026-11-15 타일, OpenMapTiles, OSM, Mapzen Terrain Tiles의 USGS SRTM·GMTED2010 및 NOAA ETOPO1. 표고는 [공급자별 출처 표기](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)를 따른다. | 건물·도로·한강 주변 형상과 원경 능선을 재구성했다. 열차 시각은 서울교통공사 시간표, 노을·차창·음향은 연출이다. 지도의 낮·밤 계산은 [NOAA 태양 위치 계산](https://gml.noaa.gov/grad/solcalc/calcdetails.html)을 참고한다. [영상 데이터 크레딧](dangsan-window/credits.txt) · [음원·글꼴 표기](dangsan-window/week-ending-v2/week-ending-v2-credits.txt) |

개별 사진이나 모형을 다시 사용할 때는 위 파일별 크레딧에서 저작자, 원본 주소, 적용된 조건, 변경 내용을 함께 확인할 수 있다. [CC0](https://creativecommons.org/publicdomain/zero/1.0/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) · [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do)

## 자료를 갱신할 때

1. 자료의 **기준일**, 제공처 페이지의 **수정일**, 앱의 **수집일**을 구분해 해당 행에 기록한다. 같은 URL에서 파일을 교체하는 GBIS 등은 원래 파일명과 SHA-256으로 수록 판본을 식별한다.
2. 원본 링크·이용 조건과 함께 입력 필드, 연결 키, 단위, 변환 스크립트 및 산출물을 기록한다. 수록 범위가 바뀌면 전체 건수와 매칭·제외 건수를 같은 단위로 갱신한다.
3. 파일이나 원문이 없는 항목은 **확인 불가**로 남긴다. 추정치에는 사용한 가정과 적용 구간을 붙이고, 사진을 새로 수록하거나 가공할 때는 해당 파일별 크레딧도 갱신한다.
