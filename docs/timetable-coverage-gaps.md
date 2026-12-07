# 시간표 지도에서 제외되는 운행

[시간표 지도 생성](osm-subway-network.md#시간표-지도-생성)은 서울교통공사 시간표의 운행을 OSM 운행 계통(route relation) 위에 올린다. 역 순서와 선로를 이어 붙일 수 없는 운행은 지도에서 제외한다. [`subway-timetable.json`](../src/features/subway/data/subway-timetable.json)의 `coverage`에 기록된 제외 운행 107편의 원인을 정리했다.

| 호선 | 제외 사유 | 운행 | 원인 | 조치 위치 |
| --- | --- | --- | --- | --- |
| 1호선 | `discontinuous path` | 91편 | OSM relation [8692927](https://www.openstreetmap.org/relation/8692927)(서동탄 → 광운대)에 종착역 광운대 정차 노드가 빠져 있다. | OSM |
| 5호선 | `missing path` | 16편 | 시간표에 둔촌동 출발·상일동 도착 두 행만 있고 중간 정차가 없다. 여객 운행 계통으로 표현할 수 없다. | 앱 판단 필요 |

## 확인 조건

- 시간표: [서울교통공사 열차운행시각표 · 15098251](https://www.data.go.kr/data/15098251/fileData.do) 2026-09-01판. 파일 SHA-256 `fd7e7b6edc18a5ac4f40f53b594d460d5cbd96d90919aaeb54b957890080d606`은 현재 `subway-timetable.json`의 `sha256`과 같다.
- OSM: 2026-12-07에 `generate-osm-subway-network.mjs`로 받은 1~8호선 route master. 지도에 반영된 2026-07-01 수집본과 선형 일부가 달라졌지만 호선별 제외 수는 1호선 91편, 5호선 16편으로 같다. relation 8692927은 2025-07-30 판(v53)부터 현재 v58까지 정차 노드가 39개로 같다.
- 판정: [`diagnose-subway-timetable.py`](../scripts/diagnose-subway-timetable.py)가 `generate-subway-timetable.py`의 매칭 함수를 그대로 호출해 같은 결과를 재현한다.

## 1호선 서동탄 → 광운대 91편

서동탄에서 출발해 광운대까지 가는 상행 운행이다. 평일 29편, 토요일 31편, 휴일 31편이고 모두 일반(완행)이다.

OSM에는 같은 계통의 relation [8692927](https://www.openstreetmap.org/relation/8692927)이 있다. 태그는 `from=서동탄`, `to=광운대`이고 선로 way도 광운대 정차 위치까지 이어진다. 그런데 정차 노드(`stop` 역할)는 서동탄부터 석계까지 39개뿐이다. 마지막 광운대 정차가 없어서 시간표의 정차 순서 40개 역이 이 relation과 통째로 맞지 않는다.

통째 매칭에 실패하면 생성기는 이웃한 두 역마다 relation을 따로 고른다. 이때 금천구청~영등포 구간은 정차 노드가 가장 적게 남는 [광명 → 영등포 셔틀(4748705)](https://www.openstreetmap.org/relation/4748705)이 선택되고, 영등포~신길 구간은 [구로 → 용산(16534788)](https://www.openstreetmap.org/relation/16534788)이 선택된다. 두 relation의 영등포 정차 노드는 서로 다른 승강장이라 152m 떨어져 있다. 생성기는 100m가 넘는 순간이동을 허용하지 않으므로 운행 전체를 제외한다.

### OSM 수정안

- 대상: relation [8692927](https://www.openstreetmap.org/relation/8692927) `수도권 전철 1호선: 서동탄 → 광운대`
- 추가: 노드 [4247043883](https://www.openstreetmap.org/node/4247043883)(광운대, `public_transport=stop_position`, `local_ref=2`)을 `stop` 역할로 정차 목록 맨 끝, 석계 정차 노드 [5899214139](https://www.openstreetmap.org/node/5899214139) 다음에 넣는다.
- 근거: 이 노드는 반대 방향 relation [8692928](https://www.openstreetmap.org/relation/8692928)(광운대 → 서동탄)의 첫 정차 노드이고, 8692927의 선로 way 끝점과 좌표가 같다. 서울교통공사 시간표에 광운대 도착 운행이 있다.
- 편집 전 확인: 상행 열차가 도착하는 선로가 `local_ref=2` 쪽인지 현장 사진이나 승강장 안내로 확인한다. 다른 선로라면 그 선로의 `stop_position` 노드를 넣는다.

로컬에서 광운대 정차를 relation 끝에 넣고 다시 판정하면 1호선의 포함 운행은 2,214편에서 2,305편으로 늘고 제외 운행은 0편이 된다. 다른 호선의 결과는 바뀌지 않는다.

## 5호선 둔촌동 → 상일동 16편

평일에만 있는 하행 운행이다. 열차코드는 5917~5955 사이 홀수 16개다. 시간표에는 둔촌동 출발 시각과 상일동 도착 시각 두 행만 있고 약 9분 걸린다.

| 둔촌동 출발 시각 |
| --- |
| 09:43:40 · 09:51:00 · 10:06:00 · 10:30:30 · 10:40:30 · 11:47:10 |
| 18:48:30 · 19:12:30 · 19:24:00 · 19:40:30 · 19:50:00 · 19:54:40 |
| 22:51:00 · 23:21:50 · 24:14:30 · 24:53:00 |

둔촌동은 강동에서 갈라지는 마천 방면에, 상일동은 하남 방면에 있다. 두 역을 잇는 여객 운행 계통은 OSM에 없고, 중간 역 정차 기록도 없다. 출발 시각이 출근·퇴근 첨두 직후와 영업 종료 무렵에 몰려 있어 고덕차량기지 입고처럼 승객을 태우지 않는 운행일 가능성이 높다. 다만 공사 자료에서 운행 성격을 확인하지는 못했다.

OSM의 대중교통 relation은 여객 운행 계통만 담으므로 이 운행을 OSM에 추가하지 않는다. 지도에서 계속 제외할지, 비영업 운행으로 따로 표시할지는 앱에서 정한다. 계속 제외한다면 생성기의 사유를 `missing path` 대신 정차 기록이 두 개뿐인 운행으로 구분하는 편이 원인을 읽기 쉽다.

## 후속 작업

1. OSM relation 8692927에 광운대 정차를 추가한다.
2. OSM 반영 뒤 [시간표 지도 생성](osm-subway-network.md#시간표-지도-생성) 절차로 `subway-timetable.json`을 다시 만들고 1호선 `coverage`가 `included` 2,305편인지 확인한다. 이때 다른 호선 선형도 최신 OSM으로 바뀌므로 지도에서 변경 구간을 함께 확인한다.
3. 생성기의 구간별 매칭은 relation을 역 쌍마다 따로 고른다. 앞뒤 구간이 같은 relation을 쓰도록 우선하면 이번처럼 셔틀 승강장으로 빠지는 경우를 줄일 수 있다. OSM 누락을 가리지 않도록 진단 결과와 함께 검토한다.

## 다시 판정하는 방법

```bash
# OSM 생성기는 src/features/subway/data를 덮어쓰므로 별도 worktree에서 실행한다.
git worktree add /tmp/3d-mapx-osm origin/main --detach
(cd /tmp/3d-mapx-osm && node scripts/generate-osm-subway-network.mjs --refresh)
python3 scripts/diagnose-subway-timetable.py timetable.csv /tmp/3d-mapx-osm/src/features/subway/data --json report.json
```

`report.json`에는 제외 운행마다 열차코드, 정차 순서, 끊긴 구간, 선택된 relation, 끊긴 거리가 들어 있다.
