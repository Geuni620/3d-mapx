// 접지 그림자 후처리용 전체 화면 쿼드 정점 셰이더.
varying vec2 sampleUv;

void main() {
  sampleUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
