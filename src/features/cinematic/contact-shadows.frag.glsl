uniform sampler2D depths;
uniform mat4 inverseProjection;
uniform vec2 size;
uniform float focalLength;
varying vec2 sampleUv;

// 화면 UV와 비선형 깊이 [0, 1]을 NDC로 바꾼 뒤 역투영해 뷰 공간 3D 좌표를 복원한다.
vec3 viewPoint(vec2 uv, float z) {
  vec4 p = inverseProjection * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}

void main() {
  float z = texture2D(depths, sampleUv).r;
  if (z >= 1.0) discard;

  // 인접 픽셀의 뷰 공간 좌표 편미분 외적으로 표면 법선을 근사한다.
  vec3 p = viewPoint(sampleUv, z);
  vec3 normal = normalize(cross(dFdx(p), dFdy(p)));

  // 월드 기준 1.65m 반경을 초점거리와 뷰 깊이로 투영해 화면 공간 샘플 반경(1~30px)을 구한다.
  float radius = 1.65;
  float screenRadius = clamp(radius * focalLength / max(1.0, -p.z), 1.0, 30.0);

  // 황금각(2.399963 rad) 나선형 12샘플 커널로 근거리 접지 차폐량을 누적한다.
  // 표면 법선 방향과의 내적에서 0.10 바이어스를 빼 평면 자기 차폐를 억제한다.
  float occlusion = 0.0;
  for (int i = 0; i < 12; i++) {
    float angle = float(i) * 2.399963;
    vec2 uv = sampleUv + vec2(cos(angle), sin(angle)) * (0.22 + 0.065 * float(i)) * screenRadius / size;
    float sampleZ = texture2D(depths, uv).r;
    vec3 delta = viewPoint(uv, sampleZ) - p;
    float dist = max(length(delta), 0.001);
    occlusion += max(dot(normal, delta / dist) - 0.10, 0.0) * (1.0 - smoothstep(0.0, radius, dist));
  }

  float alpha = min(0.42, occlusion * 0.17);
  if (alpha < 0.005) discard;

  // 원본 깊이를 그대로 기록해 지도와 깊이 버퍼를 공유하는 장면에서도 보이는 표면에만 합성한다.
  gl_FragDepth = z;
  gl_FragColor = vec4(0.04, 0.05, 0.065, alpha);
}
