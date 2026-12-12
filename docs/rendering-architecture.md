# 렌더링 아키텍처

한 프레임을 어떤 순서로 합성하고 지도 규모의 정밀도와 성능을 어떻게 다루는지 기록한다. 기술 선택의 이유는 [VISION.md](../VISION.md)에 요약한다.

핵심 대표 장면은 동대문역사문화공원역(2호선 15.1m · 4호선 22.36m · 5호선 30.39m 공식 레일 심도)처럼 지상 지도에서 다층 지하 환승역으로 전환해 반투명 터널 튜브와 실시간·시간표 3D 열차를 동시에 조망하는 X-ray 전환이다. 모든 지도·교통·시네마틱 요소는 하나의 공유 WebGL2 컨텍스트와 깊이 버퍼 위에서 합성한다.

- **레이어 합성 순서**: 지평선이 보일 때만 별도 저해상도 `WebGPURenderer` 캔버스([`src/app/cloud-sky.ts`](../src/app/cloud-sky.ts))가 TSL 절차적 하늘·구름을 뒤에 그린다. 본 지도 캔버스에서는 `MapLibre GL 기본 벡터·3D 건물`([`src/components/seoul-subway-map.tsx`](../src/components/seoul-subway-map.tsx), X-ray 지표 페이드 [`src/features/subway/xray/xray-surface.ts`](../src/features/subway/xray/xray-surface.ts)) → `interleaved deck.gl 노선·승강장`([`src/features/subway/subway-paths.ts`](../src/features/subway/subway-paths.ts)) → `Three.js Custom Layer`(터널 튜브 → 3D 열차 → 버스 운행 → 선택적 시네마틱 조명) → `MapLibre 역명 라벨`([`src/features/subway/station-labels.ts`](../src/features/subway/station-labels.ts)) 순으로 합성한다. 열차 레이어의 `prerender`가 `minElevationForCurrentTile`을 낮춰 깊은 지하 터널이 원거리 평면에서 잘리지 않게 한다.
- **Mercator RTC 정밀도 처리**: `[0, 1]` Web Mercator 좌표의 Float32 정밀도 손실을 막기 위해, 지하철 열차([`src/features/subway/subway-train-custom-layer.ts`](../src/features/subway/subway-train-custom-layer.ts)), 터널 튜브([`src/features/subway/xray/tunnel-tube-geometry.ts`](../src/features/subway/xray/tunnel-tube-geometry.ts)), 상세 버스([`src/features/travel-time/bus-motion-layer.ts`](../src/features/travel-time/bus-motion-layer.ts)), 시네마틱 조명([`src/features/cinematic/cinematic-layer.tsx`](../src/features/cinematic/cinematic-layer.tsx)) 모두 CPU Float64 단계에서 기준점(anchor/중심)을 차감한 로컬 미터 또는 상대 Mercator 좌표계로 GPU에 전달한다.
- **커스텀 GLSL 셰이더 및 후처리**:
  - X-ray 터널([`src/features/subway/xray/tunnel-tube-layer.ts`](../src/features/subway/xray/tunnel-tube-layer.ts)): 프레넬 림, `fwidth` 기반 12m 이음매 안티앨리어싱, 출입구·거리 감쇠, RGB 스크린+알파 합집합의 순서 독립 `CustomBlending`을 써서 정렬 비용 없이 겹친 터널과 내부 열차를 함께 보여 준다.
  - 시네마틱 접지 그림자·대기 안개([`src/features/cinematic/contact-shadows.ts`](../src/features/cinematic/contact-shadows.ts), [`src/features/cinematic/ground-haze.ts`](../src/features/cinematic/ground-haze.ts)): MapLibre의 `DEPTH_RANGE`를 투영 행렬로 옮겨 표준 `[0, 1]` 깊이에서 절반 해상도 12샘플 SSAO 접지 그림자와 9단면 인스턴스 고도 안개를 공유 깊이 버퍼 위에 합성한다.
  - 당산철교 차창 후처리([`src/features/dangsan/cinema-post.ts`](../src/features/dangsan/cinema-post.ts)): `HalfFloatType` MSAA 뷰티 타깃과 `userData.glow` 전용 `0.38×` 선택적 블룸 패스(`UnrealBloomPass`), 에지 AA, 8샘플 깊이 AO, ACES 톤매핑을 적용한다.
  - GPU 버스 보간([`src/features/travel-time/bus-motion-layer.ts`](../src/features/travel-time/bus-motion-layer.ts)): 도로 정점을 `FloatType` `DataTexture`에 담아 `zoom < 15`에서는 버텍스 셰이더의 `texelFetch` 이진 탐색으로 모든 운행 슬롯을 보간한다.
- **성능 및 에셋 운용**: 줌 구간 양자화와 `React.lazy` 코드 분할로 상세 줌(`z14.3` 역사 입체, `z15` 3D 버스, `z15.9` 3D 열차·터널·시네마틱) 진입 시에만 자산을 읽는다. 480m 터널 배치의 지연 메시 생성 및 프러스텀·1250m 거리 컬링, 차량별 프러스텀·경계 컬링, `InstancedMesh` 일괄 드로우([`src/features/subway/subway-rolling-stock.ts`](../src/features/subway/subway-rolling-stock.ts), [`src/features/travel-time/bus-model.ts`](../src/features/travel-time/bus-model.ts))로 프레임 비용을 통제하며, 공식 심도·시간표·2026년 현장 사진과 앱 추정 도형·라이선스 경계를 일관되게 구분한다.

## 하늘과 구름

기울인 지도에서 지평선 위에는 낮·밤 테마에 맞춘 절차적 하늘과 얇은 구름을 표시한다. 구름은 실제 기상 관측값과 무관한 배경 표현이다. Three.js의 TSL 하늘을 별도 저해상도 캔버스로 그려 지도·노선의 깊이 버퍼를 보존하고, 하늘이 화면 밖에 있을 때는 구름 렌더링을 멈춘다.

## 녹화용 조명

녹화용 조명은 URL에서 명시적으로 켠다. 상세 지도에서 기존 모형이 그림자와 환경광을 공유하며, 구의·연신내 주변의 창 배열과 점등은 촬영용 시각적 근사다. 소요시간 지도에서는 기본 표현을 사용한다.
