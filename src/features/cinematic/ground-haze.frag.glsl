uniform vec3 haze;
uniform float density;
varying float altitude, travel;

void main() {
  // 높이 기반 지수 대기 밀도: 지표면(-1~3m)에서 서서히 나타나고 스케일 높이 85m로 지수 감쇠한다.
  float air = smoothstep(-1.0, 3.0, altitude) * exp(-max(0.0, altitude) / 85.0);

  // Beer-Lambert 지수 안개 적분 근사(1 - exp(-travel * 0.33 * density))에 고도 밀도를 곱한다.
  float alpha = air * (1.0 - exp(-travel * 0.33 * density));
  if (alpha < 0.002) discard;

  gl_FragColor = vec4(haze, alpha);
  #include <colorspace_fragment>
}
