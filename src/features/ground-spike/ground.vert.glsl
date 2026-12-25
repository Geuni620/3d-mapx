varying vec2 ground;

void main() {
  // 정점은 기준점 로컬 미터(동쪽 +x, 위 +y, 남쪽 +z)다. 지도의 투영이 projectionMatrix에 통째로 들어 있다.
  ground = position.xz;
  gl_Position = projectionMatrix * vec4(position, 1.0);
}
