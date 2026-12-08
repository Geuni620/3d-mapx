# 시간표 지도에서 제외되던 운행

[시간표 지도 생성](osm-subway-network.md#시간표-지도-생성)은 서울교통공사 시간표의 운행을 OSM 운행 계통(route relation) 위에 올린다. 2026-09-01 시간표에서 1호선 91편과 5호선 16편이 경로를 잇지 못해 지도에서 빠져 있었다. 두 운행 모두 실제로 다니는 열차이므로, OSM 운행 계통이 끊겨 있어도 OSM에 그려진 선로로 이어서 표시한다.

| 호선 | 운행 | 이전 제외 사유 | 원인 | 지금 잇는 방법 | OSM 수정 |
| --- | --- | --- | --- | --- | --- |
| 1호선 | 서동탄 → 광운대 상행 91편 | `discontinuous path` | relation [8692927](https://www.openstreetmap.org/relation/8692927)에 종착역 광운대 정차 노드가 없다. | 끊김과 relation 전환이 가장 적은 조합 | 필요 |
| 5호선 | 둔촌동 → 상일동 평일 16편 | `missing path` | 여객 relation에 없는 [길동삼각선](https://www.openstreetmap.org/way/609369865)을 지난다. | 연결 선로 경유 경로 | 불필요 |

다시 생성한 결과 1~8호선 시간표 9,921편이 모두 지도에 올라간다. 1호선은 2,214편에서 2,305편, 5호선은 1,169편에서 1,185편으로 늘었다.

## 확인 조건

- 시간표: [서울교통공사 열차운행시각표 · 15098251](https://www.data.go.kr/data/15098251/fileData.do) 2026-09-01판. SHA-256 `fd7e7b6edc18a5ac4f40f53b594d460d5cbd96d90919aaeb54b957890080d606`.
- OSM: 2026-12-07에 받은 1~8호선 route master와 길동삼각선 way. 이전 시간표를 만든 OSM과 비교하면 선형이 조금 바뀐 경로 16개가 함께 갱신됐다. 노선도에 쓰는 `osm-subway-line-*.json`은 2026-07-01 수집본을 유지한다.
- 판정: [`diagnose-subway-timetable.py`](../scripts/diagnose-subway-timetable.py)가 생성기의 매칭 함수를 그대로 호출한다. 제외 운행이 다시 생기면 끊긴 구간, 선택된 relation, 끊긴 거리를 보여준다.

## 1호선 서동탄 → 광운대 91편

평일 29편, 토요일 31편, 휴일 31편인 일반(완행) 상행 운행이다.

OSM relation [8692927](https://www.openstreetmap.org/relation/8692927)은 `from=서동탄`, `to=광운대`이고 선로 way도 광운대까지 이어진다. 그런데 정차 노드는 서동탄부터 석계까지 39개뿐이다. 2025-07-30 판(v53)부터 현재 v58까지 같다. 그래서 시간표의 정차 순서 40개 역이 이 relation과 통째로 맞지 않는다.

이전 생성기는 이웃한 두 역마다 relation을 따로 골랐다. 금천구청~영등포에서 [광명 → 영등포 셔틀(4748705)](https://www.openstreetmap.org/relation/4748705)이 골라졌고, 그 영등포 정차 노드는 본선 승강장에서 152m 떨어진 셔틀 승강장이었다. 100m를 넘는 순간이동은 허용하지 않으므로 운행 전체가 빠졌다.

이제는 역 쌍마다 후보를 모은 뒤 앞뒤 구간을 함께 본다. 100m를 넘는 끊김이 가장 적고, 그다음 relation 전환이 가장 적고, 그다음 전환 지점에서 어긋난 거리가 가장 짧은 조합을 고른다. 이 운행은 서동탄 → 동묘앞 relation으로 서울역까지 가고, 서울역 → 양주 relation으로 광운대까지 간다. 두 relation은 서울역 정차 노드가 같아서 어긋남이 0m이고, 서울역을 떠난 뒤 두 경로가 겹치는 선분에서 넘어간다.

같은 방식이 4호선 오이도 → 진접 5편에도 적용됐다. 이전에는 relation을 4번 갈아타며 최대 75m씩 어긋났고, 지금은 사당에서 한 번만 갈아타며 어긋남이 0m다.

### OSM 수정안

생성기가 우회해서 잇고 있지만, 원본을 고쳐야 다른 OSM 사용자도 같은 오류를 피한다.

- 대상: relation [8692927](https://www.openstreetmap.org/relation/8692927) `수도권 전철 1호선: 서동탄 → 광운대`
- 추가: 노드 [4247043883](https://www.openstreetmap.org/node/4247043883)(광운대, `public_transport=stop_position`, `local_ref=2`)을 `stop` 역할로 정차 목록 끝, 석계 정차 노드 [5899214139](https://www.openstreetmap.org/node/5899214139) 다음에 넣는다.
- 근거: 이 노드는 반대 방향 relation [8692928](https://www.openstreetmap.org/relation/8692928)(광운대 → 서동탄)의 첫 정차 노드이고, 8692927의 선로 way 끝점과 좌표가 같다. 서울교통공사 시간표에 이 계통의 광운대 도착 운행이 있다.
- 편집 전 확인: 상행 열차가 도착하는 선로가 `local_ref=2` 쪽인지 현장 사진이나 승강장 안내로 확인한다. 다른 선로라면 그 선로의 `stop_position` 노드를 넣는다.

## 5호선 둔촌동 → 상일동 16편

평일에만 있는 하행 운행이다. 열차코드는 5917~5955 사이 홀수 16개다. 시간표에는 둔촌동 출발과 상일동 도착 두 행만 있고 약 9분 걸린다.

| 둔촌동 출발 시각 |
| --- |
| 09:43:40 · 09:51:00 · 10:06:00 · 10:30:30 · 10:40:30 · 11:47:10 |
| 18:48:30 · 19:12:30 · 19:24:00 · 19:40:30 · 19:50:00 · 19:54:40 |
| 22:51:00 · 23:21:50 · 24:14:30 · 24:53:00 |

둔촌동은 강동에서 갈라지는 마천 방면, 상일동은 길동을 지나는 상일동 방면에 있다. 두 방면은 OSM way [609369865](https://www.openstreetmap.org/way/609369865) 길동삼각선으로 바로 이어진다. 태그는 `railway=subway`, `service=spur`, `tunnel=yes`, `oneway=yes`이고, 마천→방화 선로의 둔촌동 북쪽 약 150m 지점에서 갈라져 방화→상일동 선로의 길동 남쪽 약 178m 지점으로 들어간다. 시간표의 방향과 일치하고, 강동에서 방향을 바꾸지 않아도 되므로 9분 소요와도 맞는다.

생성기는 OSM 생성기가 받아 둔 연결 선로를 앞뒤 relation 경로와 이어 붙인다. 둔촌동에서 마천 → 방화 relation을 따라 연결 선로 입구까지 가고, 길동삼각선을 지난 뒤 방화 → 상일동 relation을 따라 상일동까지 간다. 경로는 약 5.1km이며 전 구간이 OSM 터널 태그로 지하로 판정된다. 중간 역에는 정차하지 않는다.

출발 시각이 출근·퇴근 첨두 직후와 영업 종료 무렵에 몰려 있어 고덕차량기지 입고처럼 승객을 태우지 않는 운행일 가능성이 높다. 시간표에 그런 표시는 없으므로 지도에서는 공표된 출발역과 도착역을 그대로 보여준다. OSM의 대중교통 relation은 여객 운행 계통만 담으므로 OSM에는 이 운행을 추가하지 않는다.

## 다시 판정하는 방법

```bash
# OSM 생성기는 src/features/subway/data를 덮어쓰므로 별도 worktree에서 실행한다.
git worktree add /tmp/3d-mapx-osm origin/main --detach
(cd /tmp/3d-mapx-osm && node scripts/generate-osm-subway-network.mjs --refresh)
python3 scripts/diagnose-subway-timetable.py timetable.csv /tmp/3d-mapx-osm/src/features/subway/data --json report.json
```

`report.json`에는 제외 운행마다 열차코드, 정차 순서, 끊긴 구간, 선택된 relation, 끊긴 거리가 들어 있다.
