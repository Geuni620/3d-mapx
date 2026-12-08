// trackDistance: (시작 포털 거리, 끝 포털 거리, 선로 누적 거리)
attribute vec3 trackDistance;
varying vec3 distances;
varying vec3 n, sight;
uniform vec3 eye;

void main() {
  n = normal;
  // 프레넬 림과 원거리 감쇠 계산에 사용할 정점 기준 시선 벡터
  sight = eye - position;
  distances = trackDistance;
  gl_Position = projectionMatrix * vec4(position, 1.0);
}
