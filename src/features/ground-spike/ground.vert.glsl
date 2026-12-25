uniform mat4 cellMatrix;
uniform float cellSize;
varying vec2 ground;

void main() {
  // 정점은 칸의 북서 모서리에서 잰 0~1 좌표(동쪽 +x, 남쪽 +z)다. 지도의 투영과 칸의 자리가 cellMatrix에 통째로 들어 있다.
  ground = position.xz * cellSize;
  gl_Position = cellMatrix * vec4(position, 1.0);
}
