varying vec2 v;
uniform sampler2D beauty, depthMap, glow;
uniform vec2 texel, nearFar;
uniform float bloomGain, ao;
uniform float mapMode;
uniform mat4 inverseViewProjection, cameraWorld;
uniform vec2 bridgeNodes[__BRIDGE_NODE_COUNT__];

// 점 p에서 당산철교 중심선 폴리라인의 각 선분까지의 최단 수평 거리를 구한다.
float bridgeDistance(vec2 p) {
  float best = 1e15;
  for (int i = 1; i < __BRIDGE_NODE_COUNT__; i++) {
    vec2 a = bridgeNodes[i - 1];
    vec2 seg = bridgeNodes[i] - a;
    float t = clamp(dot(p - a, seg) / dot(seg, seg), 0.0, 1.0);
    best = min(best, length(p - a - seg * t));
  }
  return best;
}

// 원근 투영의 비선형 깊이 [0, 1]을 뷰 공간 선형 깊이(m)로 변환한다.
// z = (near * far) / (far - d * (far - near))
float zAt(vec2 p) {
  float d = texture2D(depthMap, p).r;
  return nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x));
}

// Reinhard 압축(c / (1 + c)) 후 BT.601 가중치로 HDR 색상의 지각 휘도를 계산한다.
float luma(vec3 c) {
  return dot(c / (1.0 + c), vec3(0.299, 0.587, 0.114));
}

void main() {
  // 1) 방향성 안티앨리어싱(FXAA): 대각선 4개와 중앙 휘도로 에지 방향을 추정해 2탭/4탭 블러를 선택한다.
  vec3 center = texture2D(beauty, v).rgb;
  vec3 nw = texture2D(beauty, v + texel * vec2(-1.0, -1.0)).rgb;
  vec3 ne = texture2D(beauty, v + texel * vec2(1.0, -1.0)).rgb;
  vec3 sw = texture2D(beauty, v + texel * vec2(-1.0, 1.0)).rgb;
  vec3 se = texture2D(beauty, v + texel * vec2(1.0, 1.0)).rgb;

  float l0 = luma(nw);
  float l1 = luma(ne);
  float l2 = luma(sw);
  float l3 = luma(se);
  float lm = luma(center);

  vec2 dir = vec2(-(l0 + l1 - l2 - l3), l0 + l2 - l1 - l3);
  float red = max((l0 + l1 + l2 + l3) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), vec2(-8.0), vec2(8.0)) * texel;

  vec3 a = 0.5 * (
    texture2D(beauty, v + dir * (-1.0 / 6.0)).rgb +
    texture2D(beauty, v + dir * (1.0 / 6.0)).rgb
  );
  vec3 b = a * 0.5 + 0.25 * (
    texture2D(beauty, v - dir * 0.5).rgb +
    texture2D(beauty, v + dir * 0.5).rgb
  );

  float lo = min(lm, min(min(l0, l1), min(l2, l3)));
  float hi = max(lm, max(max(l0, l1), max(l2, l3)));
  vec3 color = (luma(b) < lo || luma(b) > hi) ? a : b;

  // 2) 깊이 기반 SSAO/접지 차폐: 황금각(2.39996 rad) 나선형 8샘플로 근거리 깊이 차만 누적한다.
  // 원거리 물체 경계에서 검은 테두리가 생기지 않도록 깊이 차 상한(1.8~4.2m)을 감쇠한다.
  float z = zAt(v);
  float occ = 0.0;
  if (z < 800.0) {
    float radius = clamp(0.85 / (z * texel.y), 2.0, 36.0);
    for (int i = 0; i < 8; i++) {
      float angle = float(i) * 2.39996;
      vec2 uv2 = v + vec2(cos(angle), sin(angle)) * texel * radius * (0.35 + 0.08 * float(i));
      float dz = z - zAt(uv2);
      occ += smoothstep(0.05, 0.9, dz) * (1.0 - smoothstep(1.8, 4.2, dz));
    }
  }
  color *= 1.0 - ao * occ / 8.0;

  // 3) 발광 블룸 합성 및 화면 가장자리 비네팅
  color += texture2D(glow, v).rgb * bloomGain;
  color *= 1.0 - 0.065 * pow(length((v - 0.5) * 1.35), 2.0);

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>

  // 4) 지도 오버레이 모드: 깊이를 월드 좌표로 역투영해 다리 구조물과 인근 수면 반사만 남긴다.
  if (mapMode > 0.5) {
    float d = texture2D(depthMap, v).r;
    vec4 wp = inverseViewProjection * vec4(v * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    vec3 p = wp.xyz / wp.w;

    float dist = bridgeDistance(p.xz);
    float structure = (1.0 - smoothstep(8.0, 13.0, dist)) * smoothstep(0.15, 1.3, p.y);
    float water = (1.0 - smoothstep(12.0, 145.0, dist)) * (1.0 - smoothstep(0.20, 2.4, abs(p.y)));
    float reflectance = 0.28 + 0.64 * smoothstep(0.018, 0.25, luma(color));
    float coverage = max(structure, water * reflectance) * (1.0 - step(0.9999999, d));
    gl_FragColor = vec4(gl_FragColor.rgb * coverage, coverage);
  }
}
