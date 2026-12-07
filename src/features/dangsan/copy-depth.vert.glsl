// 전체 화면 쿼드(FullScreenQuad) 정점 셰이더.
// 깊이 복사 패스와 시네마 후처리 패스가 공용으로 사용한다.
varying vec2 v;

void main() {
  v = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
