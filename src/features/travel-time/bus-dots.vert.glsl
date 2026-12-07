uniform sampler2D paths;
uniform int rowWidth;
uniform float seconds, zoom, ratio;
uniform float activePattern, activeTrip;

// position: (경로 시작 정점 인덱스, 끝 정점 인덱스, 배차 슬롯 오프셋)
// service: (첫차 시각, 막차 시각, 배차 간격, 노선 패턴 인덱스)
// limits: (평균 속도, 구간 시작 거리, 구간 끝 거리)
attribute vec4 service;
attribute vec3 limits;
attribute vec3 tint;

varying vec3 ink;
varying float emphasis;

// 2D Float 텍스처에 패킹된 경로 정점 (x, y, 누적 거리)을 1차원 인덱스로 조회한다.
vec3 vertexAt(int i) {
  return texelFetch(paths, ivec2(i % rowWidth, i / rowWidth), 0).xyz;
}

void main() {
  // 현재 시각과 배차 주기로 운행 회차(trip) 및 구간 내 누적 주행 거리(distance)를 계산한다.
  float elapsed = seconds - service.x - limits.y / limits.x;
  float trip = floor(elapsed / service.z) - position.z;
  float distance = limits.y + (elapsed - trip * service.z) * limits.x;

  // 강조 단계: 선택 없음(0), 선택 노선(1), 선택 차량(2), 비선택 노선(-1)
  emphasis = activePattern < 0.0 ? 0.0 : (service.w == activePattern ? (trip == activeTrip ? 2.0 : 1.0) : -1.0);

  // 운행 시간이나 구간 범위를 벗어난 슬롯은 클립 공간 바깥으로 보내 렌더링에서 제외한다.
  if (trip < 0.0 || service.x + trip * service.z > service.y || distance > limits.z) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }

  // 텍스처 경로 정점의 누적 거리(z)를 이진 탐색해 인접한 두 정점 사이를 선형 보간한다.
  int low = int(position.x);
  int high = int(position.y);
  while (high - low > 1) {
    int mid = (low + high) / 2;
    if (vertexAt(mid).z <= distance) low = mid;
    else high = mid;
  }

  vec3 a = vertexAt(low);
  vec3 b = vertexAt(high);
  vec2 p = mix(a.xy, b.xy, clamp((distance - a.z) / max(0.001, b.z - a.z), 0.0, 1.0));

  gl_Position = projectionMatrix * vec4(p.x, -p.y, 1.0, 1.0);
  gl_PointSize = ratio * clamp(2.0 + (zoom - 10.0) * 0.7, 1.7, 5.0);
  if (emphasis > 1.5) gl_PointSize = ratio * 12.0;
  ink = tint;
}
