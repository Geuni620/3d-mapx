# 3d-mapx

[English](../README.md) · 한국어 · [라이브 지도](https://map.geuni.me)

수도권의 버스와 지하철이 어디로 다니는지, 새 철도가 개통하면 같은 출퇴근길이 얼마나 달라지는지 살펴보는 3D 지도입니다. 지상에서는 버스 한 대의 노선을 따라가고, 지하에서는 환승역에 모이는 선로를 내려다볼 수 있습니다.

라이브 지도는 [map.geuni.me](https://map.geuni.me)에서 바로 열어 볼 수 있습니다.

![한강을 중심으로 서울의 버스와 철도 노선이 펼쳐진 지도](transit-motion/wide-day.webp)

| 동대문역사문화공원역 지하 | 2040년 평일 아침의 상계 → 삼성 |
| --- | --- |
| ![2·4·5호선 선로가 교차하는 모습과 2호선 레일면의 공식 심도 15.1m](transit-motion/overview-night.webp) | ![4호선과 GTX-C를 이용해 상계에서 삼성까지 30분으로 추정한 경로](transit-motion/timeline-2040.webp) |

### 대표 장면: 지하 환승역 X-ray 전환

**보기 → 지하 X-ray**를 켠 뒤 하단 도크(**전체 · 동대문 · 종로3가 · 왕십리 · 고속터미널**)에서 **동대문**(동대문역사문화공원)을 선택하면 지상 도로·건물 지도가 반투명하게 열리면서 지하 단면으로 전환됩니다. **2호선(지하 2층, 레일 심도 15.1m) · 4호선(지하 3층, 22.36m) · 5호선(지하 5층, 30.39m)** 터널 튜브가 공식 레일 심도에 맞춰 다층으로 교차하고, 공표 시간표와 2호선 실시간 보정 시계로 달리는 3D 열차가 같은 WebGL2 깊이 버퍼 안에서 동시에 주행합니다.

## 데모

지상에서 버스와 열차가 함께 움직이는 모습부터 환승역 아래 터널을 달리는 장면까지, 실제 앱에서 촬영했습니다. 연도별 상계 → 삼성 소요시간 재생은 [https://map.geuni.me/?timeline=play](https://map.geuni.me/?timeline=play)에서 바로 볼 수 있습니다.

<details>
<summary>32초 지도 데모 재생</summary>

![버스와 열차 운행, 장래 출퇴근길 비교, 지하 열차 추적을 차례로 보여주는 앱 녹화](transit-motion/map-walkthrough.webp)

</details>

[원본 MP4 보기](https://github.com/Geuni620/x-media/blob/main/2026-12/3d-mapx-viral.mp4)

## 빠른 사용법

| 하고 싶은 일 | 지도에서 해보기 |
| --- | --- |
| 내가 타는 버스 따라가기 | **보기 → 버스 운행**을 켜고 지도를 확대한 뒤 버스를 누르세요. 그 차량의 진행 방향에 맞춰 전체 노선과 정류장이 펼쳐집니다. |
| 환승역 아래 들여다보기 | **보기 → 지하 X-ray**를 켠 뒤 하단 도크(**전체 · 동대문 · 종로3가 · 왕십리 · 고속터미널**)에서 **동대문**(동대문역사문화공원)을 선택하면 2·4·5호선 터널을 살펴볼 수 있습니다. **Esc**나 닫기 버튼으로 지상 지도로 돌아갑니다. |
| 장래 철도가 내 경로에 미치는 영향 보기 | **소요시간**에서 출발지와 도착지를 정하고 2026·2030·2035·2040년을 바꿔 보세요. **계산 근거** 탭에서 해당 경로의 배차·속도·개통 가정을 확인할 수 있습니다. |
| 열차 따라가기·운전실 시점 | 열차를 누르면 60fps 진행 경로와 남은 정차역이 표시됩니다. **열차 따라가기**(지하 구간은 **지하 X-ray 따라가기**)를 누르면 텔레메트리 HUD와 함께 **운전실** 시점으로 전환할 수 있습니다. |
| 노선 필터·역 검색 | 좌측 **노선** 범례에서 수도권 24개 노선을 골라 필터링할 수 있습니다. 돋보기 버튼을 누르거나 **`/`** 키를 눌러 역과 장래 철도를 바로 검색하세요. |
| 테마·내 위치·드론 모드 | 상단 테마 버튼으로 낮·밤·자동(서울 일출·일몰 기준)을 전환하고, 위치 버튼으로 내 주변 역으로 이동할 수 있습니다. `Shift+F`로 드론 비행 모드에 진입하며 `Esc`로 종료합니다. |

## 한 프레임이 그려지는 구조

3d-mapx는 벡터 기본 지도, 3D 철도 노선, 반투명 지하 터널, 주행 중인 열차·버스, 선택적 시네마틱 조명을 **하나의 공유 WebGL2 컨텍스트와 깊이 버퍼** 위에서 합성합니다. 지평선이 화면에 들어올 때만 별도의 저해상도 캔버스가 하늘과 구름을 배경에 그립니다.

### 1. 단일 컨텍스트 레이어 합성 순서

```text
[배경 캔버스]  Three.js WebGPU + TSL 절차적 하늘·구름 (지평선 위 하늘 띠만 렌더링)
               src/components/map-sky.tsx · src/app/cloud-sky.ts
      │
      ▼  공유 WebGL2 컨텍스트 & 깊이 버퍼 (MapLibre GL 캔버스)
┌──────────────────────────────────────────────────────────────────────────────┐
│ 1. MapLibre GL 기본   지상 벡터 타일, 도로, 3D 건물 압출; X-ray 전환 시      │
│    지도 및 X-ray 면   1.5초에 걸쳐 지표 불투명도를 낮추어 지하 단면을 노출   │
│                       src/components/seoul-subway-map.tsx                    │
│                       src/features/subway/xray/xray-surface.ts               │
├──────────────────────────────────────────────────────────────────────────────┤
│ 2. Interleaved        MapboxOverlay({ interleaved: true })가 1~8호선 선로,   │
│    deck.gl 레이어     역 원형 마커, 상세 승강장에                            │
│                       depthCompare: "less-equal", depthWriteEnabled: false   │
│                       설정을 적용하고 지하 원거리 평면 잘림을 보정           │
│                       src/features/subway/subway-paths.ts                    │
├──────────────────────────────────────────────────────────────────────────────┤
│ 3. Three.js Custom    공유 WebGLRenderer (autoClear: false, resetState):     │
│    3D 레이어          • X-ray 반투명 터널 튜브 (열차 바로 앞, depthWrite off)│
│                         src/features/subway/xray/tunnel-tube-layer.ts        │
│                       • 3D 지하철 열차 (prerender에서 지하 투영 하한 확장)   │
│                         src/features/subway/subway-train-custom-layer.ts     │
│                       • 버스 운행 (z15 미만 GPU 포인트, z15 이상 3D 차량)    │
│                         src/features/travel-time/bus-motion-layer.ts         │
│                       • 선택적 시네마틱 패스 (PBR, PCF 그림자, 안개, 접지 AO)│
│                         src/features/cinematic/cinematic-layer.tsx           │
├──────────────────────────────────────────────────────────────────────────────┤
│ 4. MapLibre 역 라벨   모든 custom·fill-extrusion 레이어 위로 역명 심볼을     │
│                       재정렬해 기울인 3D 화면에서도 글자를 선명하게 유지     │
│                       src/features/subway/station-labels.ts                  │
└──────────────────────────────────────────────────────────────────────────────┘
```

지하 심도 렌더링 시 [`createSubwayTrainCustomLayer`](../src/features/subway/subway-train-custom-layer.ts)는 `prerender` 단계에서 MapLibre의 `minElevationForCurrentTile`을 `MIN_SUBWAY_RAIL_ALTITUDE - 2`까지 일시적으로 낮추고 `render` 직후 복원해, 자동 근·원거리 평면이 깊은 터널을 잘라내지 않도록 합니다. [`attachTunnelTubeLayer`](../src/features/subway/xray/tunnel-tube-layer.ts)는 터널 튜브를 열차 레이어 바로 앞에 배치하고 깊이 쓰기를 꺼서(`depthWrite: false`) 반투명 유리 안의 3D 열차가 가려지지 않게 합니다.

### 2. 지도 스케일 정밀도 처리 (Mercator RTC)

Web Mercator 전역 좌표는 `[0, 1]` 범위이므로 상세 배율(`z16+`)에서 GPU의 Float32 정점이 센티미터 단위 떨림을 겪습니다. 모든 커스텀 3D 레이어는 CPU의 Float64 단계에서 **RTC(Relative-to-Center)** 기준점을 먼저 차감해 정밀도를 보존합니다.

- **지하철 3D 열차** ([`subway-train-custom-layer.ts`](../src/features/subway/subway-train-custom-layer.ts)): 레이어 초기화 시 중심 Mercator `origin`을 `localToMercator` 행렬에 고정하고, 각 차량 좌표를 `(coord.x - origin.x, origin.y - coord.y, coord.z - origin.z)`로 배치합니다.
- **X-ray 터널 튜브** ([`tunnel-tube-geometry.ts`](../src/features/subway/xray/tunnel-tube-geometry.ts)): `SEOUL_CENTER` 기준 미터 단위 로컬 좌표로 16각 튜브 정점을 생성하고 `tunnelToMercator`를 CPU 투영 행렬에 곱합니다.
- **버스 운행 레이어** ([`bus-motion.ts`](../src/features/travel-time/bus-motion.ts), [`bus-motion-layer.ts`](../src/features/travel-time/bus-motion-layer.ts)): 도로 정점을 `[127, 37.5]` 기준 미터 좌표로 저장한 뒤, `zoom >= 15` 근접 시 현재 카메라 중심을 한 번 더 빼는 이중 RTC(`localCamera`)를 적용해 차체와 전면 행선판의 미세 떨림을 없앱니다.
- **시네마틱 조명 레이어** ([`cinematic-layer.tsx`](../src/features/cinematic/cinematic-layer.tsx)): MapLibre의 `getMatrixForModel(center, 0)` 미터 좌표계로 등록된 Three.js 장면을 변환하고, MapLibre가 좁힌 `DEPTH_RANGE`를 투영 행렬로 옮겨 섀도맵과 AO 깊이 텍스처가 표준 `[0, 1]` 깊이 범위를 쓰도록 맞춥니다.

### 3. 커스텀 GLSL 셰이더 및 후처리 요약

| 효과 | 구현 방식 | 핵심 파일 |
| --- | --- | --- |
| **X-ray 반투명 터널** | 프레넬 림(`pow(1 - abs(dot(N, V)), 2)`), 화면 공간 미분 `fwidth`로 안티앨리어싱한 12m 간격 링 이음매, 8m 출입구 페이드, 600~1250m 거리 감쇠, RGB 스크린·알파 합집합 기반 **순서 독립 `CustomBlending`**으로 프레임당 삼각형 정렬 없이 다층 터널을 합성합니다. | [`tunnel-tube-layer.ts`](../src/features/subway/xray/tunnel-tube-layer.ts) |
| **접지 그림자 (SSAO 계열)** | 고체 모델(레이어 1)을 절반 해상도 `DepthTexture`로 렌더한 뒤 `inverseProjection`과 `cross(dFdx(p), dFdy(p))`로 뷰 공간 법선을 복원하고, 황금각 12샘플(`1.65m` 반경) 차폐를 `gl_FragDepth = z`로 공유 깊이 버퍼 위에 합성합니다. | [`contact-shadows.ts`](../src/features/cinematic/contact-shadows.ts) |
| **높이 기반 대기 안개** | 단일 `InstancedMesh`로 카메라 앞 지수 간격 9개 단면(`85m × 1.5^k`)을 그리며, 월드 고도 감쇠(`exp(-y / 85)`)와 광학 두께를 공유 깊이 버퍼에 테스트해 기본 지도 건물에도 낮은 안개가 자연스럽게 걸리게 합니다. | [`ground-haze.ts`](../src/features/cinematic/ground-haze.ts) |
| **GPU 텍스처 이진 탐색 버스 보간** | 전체 버스 도로 정점 `(x, y, 누적거리)`을 `FloatType` `DataTexture`에 패킹하고, `zoom < 15`에서는 단일 `Points` 버텍스 셰이더가 출발 슬롯별 `texelFetch` 이진 탐색으로 위치를 직접 보간해 프레임당 CPU 정점 업로드를 없앱니다. | [`bus-motion-layer.ts`](../src/features/travel-time/bus-motion-layer.ts) |
| **절차적 하늘·구름** | 별도 `WebGPURenderer` + Three.js TSL `SkyMesh`·`mx_fractal_noise_float`로 흐르는 구름을 그리며, `camera.setViewOffset`으로 지평선 위 하늘 띠만 저해상도(`scale ≤ 0.75`) 렌더링하고 지평선이 벗어나면 즉시 중단합니다. | [`cloud-sky.ts`](../src/app/cloud-sky.ts) |

### 4. 성능·에셋 설계와 데이터 엄밀성

- **줌 구간별 지연 로딩**: [`seoul-subway-map.tsx`](../src/components/seoul-subway-map.tsx)는 React 줌 상태 갱신을 주요 임계 구간(`10.75, 12.4, 13, 14.3, 14.5, 15.9, 16.65, 17`)으로 양자화하고, 무거운 하위 기능(`Volumes`, `BusVehicles`, `RegionalTrains`, `MapTrains`, `TravelRoute`, `CinematicLayer`, `DroneMode` 등)을 `React.lazy`로 직접 코드 분할합니다. X-ray 화면은 중첩 `React.lazy`([`map-trains.tsx`](../src/components/map-trains.tsx)의 `XrayOverview`·`XrayInspection`, [`xray-overview.tsx`](../src/features/subway/xray/xray-overview.tsx)·[`xray-inspection.tsx`](../src/features/subway/xray/xray-inspection.tsx)의 `TunnelTubes`)로 나누고, [`map-sky.tsx`](../src/components/map-sky.tsx)는 지평선이 보일 때만 `cloud-sky`를 조건부 동적 `import()`로 불러옵니다. 3D 열차와 터널은 `zoom >= 15.9`(`DETAIL_START`), 3D 버스는 `zoom >= 15`, 역사 입체는 `zoom >= 14.3`에서만 활성화합니다.
- **프러스텀·영역·거리 컬링**: 터널은 480m 단위 배치로 분할해 시야에 처음 들어올 때만 메시를 생성하고 매 프레임 `Frustum.intersectsBox`와 `1250m` 거리로 컬링합니다. 열차는 여유 경계 컬링과 함께 가시 시 60fps·비가시 시 1fps로 리페인트를 조절하며, 버스는 뷰포트별 노선 시간표 캐시와 차량별 `Frustum.intersectsSphere` 컬링을 적용합니다.
- **GPU Instancing 및 풀링**: 1~8호선 GLB 차량(선두·중간차, 대차, 문 표시등)은 동적 `InstancedMesh`로 일괄 드로우하고([`subway-rolling-stock.ts`](../src/features/subway/subway-rolling-stock.ts)), 2호선 본선은 `Group` 풀을 재사용합니다. 상세 3D 버스는 차체 유형별 `InstancedMesh`로 배치하며([`bus-model.ts`](../src/features/travel-time/bus-model.ts)), 대기 안개 9개 단면도 단일 인스턴스 호출로 처리합니다.
- **데이터 엄밀성**: 공식 역사 심도·공표 시간표·촬영일이 확인된 2026년 현장 사진과 앱 추정 요소(반경 3.4m 터널 단면, 버스 평균속도 추정 등)를 UI와 문서에서 명확히 구분하며, 원본 출처와 라이선스(자체 코드 MIT, OSM ODbL 1.0, 열차 외형 CC BY-SA 4.0 등)를 [데이터 출처와 이용 조건](data-sources.md)과 [역별 자료 현황](station-coverage-2026.md)에 별도 기록합니다.

## 데이터 소개

지도에는 수도권 전철 **24개 노선의 역 800건**이 들어 있으며, 환승역은 노선별로 셉니다. 열차는 운영기관이 공표한 시간표에 따라 움직이며, 2호선은 역 단위 실시간 정보로 위치를 보정할 수 있습니다. 버스 노선·정류장은 서울시와 경기버스정보 자료를 사용하고, 화면 속 버스 위치는 배차 간격과 평균 주행속도로 추정합니다. 선로·도로 형상은 OpenStreetMap을 사용합니다. 장래 소요시간은 각 연도에 어떤 노선이 개통한다고 가정하는지에 따라 달라집니다.

- [데이터 출처와 이용 조건](data-sources.md) — 기능별 원본 링크, 사용한 판본, 가공 과정, 이용 조건, 추정 범위
- [역별 자료 현황](station-coverage-2026.md) — 역마다 확보한 사진·안내도·승강장 자료
- [연도별 소요시간 모델](travel-time-model.md) — 소요시간 계산식, 장래선 반영 기준, 한계
- [렌더링 아키텍처](rendering-architecture.md) — 단일 컨텍스트 합성 순서, RTC 정밀도와 성능 설계
- [역사 시설과 현장 자료](station-facilities.md) — 역사·승강장·출입구 구성과 2026년 현장 사진·등록 자료 근거
- [열차·버스 운행 표현](train-operations.md) — 시간표 재생, 2호선 실시간 보정과 버스 추정 경계
- [프로젝트 비전](../VISION.md) — 제품 방향, 화면 원칙, 다음 개선 순서

## 실행과 빌드

**기술 스택 · 브라우저**: React 19 · TypeScript · Vite · MapLibre GL · deck.gl · Three.js — WebGL2 필수, 절차적 구름 하늘은 WebGPU 선택(미지원 시 자동 폴백).

Node.js 24와 pnpm 11.9.0을 준비한 뒤 프로젝트 폴더에서 실행하세요. pnpm 11은 기본값(`strict-dep-builds`)으로 승인되지 않은 의존성 빌드 스크립트를 차단하므로 환경변수를 함께 지정해 설치합니다.

```sh
pnpm_config_strict_dep_builds=false pnpm install
pnpm dev
```

터미널에 표시된 로컬 주소를 여세요. 주소 뒤에 `/?timeline=play`를 붙이면 상계역에서 삼성역까지의 연도별 소요시간이 재생되며, 라이브 주소 [https://map.geuni.me/?timeline=play](https://map.geuni.me/?timeline=play)에서도 바로 볼 수 있습니다.

기본 지도와 시간표 재생은 키 없이 동작합니다. 선택 환경변수는 [`.env.example`](../.env.example)에 정리되어 있습니다.

- `SEOUL_SUBWAY_API_KEY`: 2호선 실시간 위치 보정용 서버 전용 키 ([서울시 API 키 설정](train-operations.md#2호선-실시간-위치-연동))
- `VITE_GA_MEASUREMENT_ID`: 프로덕션 빌드 시 GA4 주입용 측정 ID

### 검증 · Storybook · 프로덕션 빌드

```sh
pnpm exec tsc -b   # TypeScript 타입 검사
pnpm lint          # Oxlint (경고 포함 실패)
pnpm knip          # 미사용 파일·의존성·export 점검
pnpm test          # Vitest 단위 테스트
pnpm storybook     # Storybook 개발 서버 (포트 6006)
pnpm build         # dist/ 프로덕션 번들 생성
pnpm preview       # 프로덕션 번들 로컬 미리보기
```

### 배포 구조

프로덕션은 **Vercel** 서울 리전(`icn1`, [`vercel.json`](../vercel.json))에 배포되며, 2호선 실시간 보정 요청은 [`/api/subway/position`](../api/subway/position.ts) 서버리스 프록시로 전달합니다. `main` 브랜치 푸시 시 GitHub Actions([`deploy.yml`](../.github/workflows/deploy.yml))가 검사를 통과한 빌드를 자동 배포합니다.

## 라이선스

이 저장소를 포크해서 나만의 교통 지도를 만들거나, 경로 계산 코드를 분석 도구나 상용 서비스에 활용해도 좋습니다. 3d-mapx가 직접 작성한 앱 코드와 데이터 처리 스크립트는 [MIT 라이선스](../LICENSE)로 공개합니다. 코드의 사본이나 상당 부분을 배포할 때는 저작권 고지와 라이선스 전문을 함께 제공해 주세요.

데이터를 활용하려면 [데이터 출처와 이용 조건](data-sources.md)에서 필요한 자료를 찾아보세요. 예를 들어 [2호선 역 좌표와 선로 데이터](../src/features/subway/data/osm-subway-line-2.json)는 OpenStreetMap 기여자가 만든 자료를 가공한 것으로 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)을 따릅니다. 열차 외형 모형에는 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.ko)이 적용됩니다. 공공기관 데이터, 사진과 그 사진으로 만든 재질, 영상 등 미디어, 외부 라이브러리에는 각각의 이용 조건이 적용됩니다.

[열차 모형 크레딧](../public/rolling-stock/credits.txt) · [역사 사진 크레딧](../public/station-photos-2026/credits.txt) · [사진 기반 재질 크레딧](../public/station-surfaces-2026/credits.txt)
