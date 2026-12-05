# 수도권 철도 3D 지도

수도권 전철 24개 노선과 호선별 역 800곳, 장래 철도와 개발지구를 한 지도에서 탐색합니다. `pnpm dev`로 실행하고, **탐색**에서 역·노선·사업지구를 선택하세요.

- 역을 확대하면 승강장·역사 구조·출입구가 입체로 나타납니다. 고가 승강장은 등록된 지표 기준 높이를 우선 사용합니다. 지하 공간은 지표에서 볼 수 있게 펼친 단면이며, 미측정 치수와 구조는 근사입니다.
- 역사 몸체를 클릭하거나 **승강장 보기**를 누르면 해당 위치에서 열차 문이 열리고 승객이 타는 예시 장면을 볼 수 있습니다. 브라우저 뒤로 가기는 직전 지도 시점을 복원합니다. 예시 주소는 `/?station=L9%3A구반포&view=platform`입니다.
- **관찰 구간 확대**는 사진 기반 구성 요소를 같은 지도에서 확대합니다. 출구나 건물에 대응하지 않는 관찰 구간은 역 대표 위치에 둡니다. [촬영 자료와 역별 현황](docs/station-coverage-2026.md)
- 역을 검색한 뒤 **노선 전체 보기**를 누르면 해당 노선과 환승역을 따라볼 수 있습니다. 승차 예시에서는 선두차가 진행 방향의 승강장 끝에 도착해 정지한 뒤 출입문이 열립니다. 외곽이 없는 역에는 대표 치수를 적용합니다.
- 지구를 선택하면 택지정보시스템의 **계획인구**와 원문 링크를 확인할 수 있습니다. 확대하면 지구명과 함께 인구가 표시됩니다. 기존 소요시간 공유 링크는 지도에 경로와 분 단위 결과를 표시합니다. 예시 주소는 `/?od=별내,상봉&year=2040`입니다.

### 운행과 연도 비교

- **소요시간**에서 출발지와 도착지를 지도에서 누르거나 역·주거단지 이름으로 검색하세요. 도보로 역에 접근할 수 있으면 승차역, 환승역, 하차역 순서와 도보 시간을 먼저 보여줍니다. 단지 검색은 공개된 경계의 대표점에서 출발합니다.

- **탐색 → 버스·열차 운행** 또는 `?vehicles=1`로 서울·경기 버스와 시간표 열차를 함께 봅니다. 버스는 도로 형상, 배차와 평균 속도를 사용한 앱 추정입니다. `center=126.998,37.545&zoom=11`로 시작 범위를 지정할 수 있습니다.
- **소요시간 → 연도 흐름 재생** 또는 `?timeline=play`로 상계에서 삼성까지의 2026·2030·2035·2040년을 비교합니다. `od=출발,도착`을 지정하면 그 경로를 비교합니다. 선택한 버스 구간에도 해당 배차와 운행 시간대의 차량을 표시합니다.
- **탐색 → 지하 전체 보기**에서 환승역을 바꿀 수 있습니다. `?xray=overview&station=osm-node-5935738069`는 동대문역사문화공원을 열고, `?follow=1&close=1&station=osm-node-5935738069`는 가까운 운행 편성을 추적합니다. Esc로 원래 지도로 돌아갑니다.
- `at=08:10&day=2026-12-04`를 더하면 서울 영업일과 재생 시작 시각을 고정합니다. 시스템의 동작 줄이기를 사용하면 차량과 조망이 정지하고 연도 재생은 2040 결과를 바로 표시합니다.

### 데모·녹화 조명

`/?quality=cinematic`으로 열면 현재 지도 테마에 맞춰 낮이나 밤 조명을 적용합니다. 촬영 시각은 `&lighting=day`, `&lighting=sunset`, `&lighting=night`로 고정할 수 있습니다. 예를 들어 `/?station=osm-node-5933687293&quality=cinematic&lighting=sunset`은 구의역을 석양으로 엽니다. 지도에서 낮·밤·자동을 누르면 고정을 풉니다.

상세 줌에서 열차·역사·고가교가 그림자를 공유합니다. 구의·연신내 반경 240m 안에서는 기존 지도 건물에 촬영용 창 패턴을 입힙니다. **소요시간**을 열면 기본 지도 조명으로 돌아갑니다.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
