uniform mat4 inverseProjection, cameraWorld;
varying float altitude;
varying float travel;

void main() {
  // 9개 인스턴스(0~8)를 원거리에서 근거리 순으로 배치해 지수 간격(85 * 1.5^slice m)의 대기 단면을 만든다.
  float slice = 8.0 - float(gl_InstanceID);
  travel = 85.0 * pow(1.5, slice);

  // 근평면 NDC 좌표를 역투영한 시선 광선을 뷰 공간 깊이 travel까지 연장하고 월드 고도를 구한다.
  vec4 ray = inverseProjection * vec4(position.xy, -1.0, 1.0);
  vec3 point = ray.xyz * (travel / -ray.z);
  altitude = (cameraWorld * vec4(point, 1.0)).y;

  gl_Position = projectionMatrix * vec4(point, 1.0);
}
