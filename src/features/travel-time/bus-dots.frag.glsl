varying vec3 ink;
varying float emphasis;

void main() {
  // 포인트 스프라이트를 원형(반지름 0.49)으로 잘라낸다.
  float r = length(gl_PointCoord - 0.5);
  if (r > 0.49) discard;

  // 선택된 차량(emphasis > 1.5)은 외곽 링(r > 0.29)을 흰색으로 강조하고, 비선택 노선은 흐리게 표시한다.
  gl_FragColor = vec4(emphasis > 1.5 && r > 0.29 ? vec3(1.0) : ink, emphasis < 0.0 ? 0.25 : 0.95);
}
