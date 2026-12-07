varying vec3 distances;
varying vec3 n, sight;
uniform vec3 tint;
uniform float opacity;

void main() {
  // 프레넬 림: 시선과 표면 법선이 직각에 가까울수록(유리관 외곽) 반사 강도를 높인다.
  float rim = pow(1.0 - min(1.0, abs(dot(normalize(n), normalize(sight)))), 2.0);

  // 터널 입구(포털) 페이드: 양 끝단에서 PORTAL_FADE_METERS 구간 동안 부드럽게 투명도를 전환한다.
  float mouth = smoothstep(0.0, __PORTAL_FADE_METERS__, min(distances.x, distances.y));

  // 원거리 감쇠: 수평 지하 시점에서 먼 터널이 지평선에 뭉치지 않도록 600m~FAR_METERS 구간에서 소거한다.
  float nearView = 1.0 - smoothstep(600.0, __FAR_METERS__, length(sight));

  // 12m 주기 세그먼트 이음매: fwidth로 픽셀 폭을 추정해 안티앨리어싱하고 원거리 앨리어싱 에너지를 감쇠한다.
  float seamDistance = abs(fract(distances.z / 12.0 + 0.5) - 0.5) * 12.0;
  float pixel = max(0.025, fwidth(distances.z));
  float seam = (1.0 - smoothstep(0.08, 0.08 + pixel, seamDistance)) * min(1.0, 0.16 / pixel);

  // 커스텀 블렌딩(RGB 스크린 + 알파 합집합)과 맞춘 프리멀티플라이드 알파 출력
  float a = opacity * (0.12 + 0.73 * rim + 0.18 * seam) * mix(0.12, 1.0, mouth) * nearView;
  gl_FragColor = vec4(tint * a, a);
}
