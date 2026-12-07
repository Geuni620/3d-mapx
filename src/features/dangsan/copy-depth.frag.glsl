// 메인 패스의 깊이 버퍼를 블룸 마스크 타깃으로 복사한다.
// 미세한 깊이 바이어스(+0.000006)를 더해 발광 메시를 다시 그릴 때 Z-fighting을 방지한다.
varying vec2 v;
uniform sampler2D depthMap;

void main() {
  gl_FragDepth = min(1.0, texture2D(depthMap, v).r + 0.000006);
  gl_FragColor = vec4(0.0);
}
