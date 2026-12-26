// 거리장(ground-field.ts)을 읽어 차도, 연석, 보도, 노면 표시를 칸마다 사각형 한 장 위에서 계산한다.
// 경계는 텍셀이 아니라 보간한 거리의 화면 변화량으로 펴므로 가까이 가도 계단이 생기지 않는다.
uniform sampler2D fieldA, fieldB, fieldC, fieldD, fieldE;
uniform vec3 eye, sunDirection, sunLight, skyLight, skyColor, lampLight;
uniform float fade, grain, cellSize;
// 무늬 좌표: 이 칸 북서 모서리의 자리(xy)와 칸 한 변의 길이(z). 칸이 아니라 지도에 붙은 좌표라 칸 경계에서 무늬가 이어진다.
uniform vec4 pattern;
// 칸의 북서 모서리에서 잰 미터.
varying vec2 ground;

const float TAU = 6.2831853;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float fbm(vec2 p) {
  return noise(p) * 0.5 + noise(p * 2.03 + 17.0) * 0.3 + noise(p * 4.1 + 43.0) * 0.2;
}

// 거리 d가 음수인 쪽의 픽셀 덮임.
float cover(float d) {
  return clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0);
}

// 폭 w인 선에서 x만큼 떨어진 픽셀(폭 f)의 덮임. 픽셀보다 가는 선은 그만큼 옅어져 멀리서 깜박이지 않는다.
float stroke(float x, float w, float f) {
  return clamp((0.5 * (w + f) - abs(x)) / f, 0.0, min(1.0, w / f));
}

// 주기마다 앞쪽 duty만큼 칠하는 줄무늬를 픽셀 폭 f로 평균 낸다. 픽셀이 주기보다 커지면 평균 밝기로 수렴한다.
float stripes(float x, float f, float period, float duty) {
  float t = x / period, w = max(f / period, 1e-4);
  float lo = t - 0.5 * w, hi = t + 0.5 * w;
  return ((floor(hi) * duty + min(fract(hi), duty)) - (floor(lo) * duty + min(fract(lo), duty))) / w;
}

// 크기 size(m)인 무늬가 픽셀 px(m)에서 보이는 정도. 픽셀보다 작은 무늬는 평균색으로 물러난다.
float detail(float size, float px) {
  return 1.0 - smoothstep(0.3 * size, 1.1 * size, px);
}

vec3 asphalt(vec2 p, float px) {
  // 덧씌운 포장과 물때가 만드는 수 미터 얼룩, 수십 cm 얼룩, 골재 알갱이.
  float tone = 0.80 + 0.36 * fbm(p * 0.19)
    + 0.14 * (noise(p * 1.9) - 0.5) * detail(0.5, px)
    + 0.30 * (noise(p * 57.0) - 0.5) * detail(0.018, px);
  return vec3(0.100, 0.106, 0.118) * tone;
}

// 줄눈 방향을 큰길에 맞춘 좌표. 칸 크기 size(m)로 나누고 줄마다 반 칸씩 어긋나게 한다.
vec2 bond(vec2 p, vec2 size) {
  float c = cos(grain), s = sin(grain);
  vec2 q = vec2(c * p.x + s * p.y, c * p.y - s * p.x) / size;
  q.x += 0.5 * mod(floor(q.y), 2.0);
  return q;
}

vec3 pavers(vec2 p, float px) {
  // 보도는 30cm 블록으로 본다.
  vec2 q = bond(p, vec2(0.3)), cell = fract(q), edge = min(cell, 1.0 - cell);
  float seen = detail(0.3, px);
  float joint = (1.0 - smoothstep(0.0, 0.06, min(edge.x, edge.y))) * seen;
  float block = (hash(floor(q)) - 0.5) * seen;
  float tone = 0.86 + 0.26 * fbm(p * 0.23) + 0.16 * block - 0.28 * joint
    + 0.10 * (noise(p * 43.0) - 0.5) * detail(0.024, px);
  return mix(vec3(0.43, 0.44, 0.45), vec3(0.47, 0.45, 0.42), hash(floor(q) + 7.0) * seen) * tone;
}

vec3 slabs(vec2 p, float px) {
  // 광장은 60×40cm 화강석 판석으로 본다. 보도블록보다 밝고 줄눈이 가늘다.
  vec2 size = vec2(0.6, 0.4), q = bond(p, size), cell = fract(q), edge = min(cell, 1.0 - cell) * size;
  float seen = detail(0.4, px);
  float joint = (1.0 - smoothstep(0.0, 0.014, min(edge.x, edge.y))) * seen;
  float tone = 0.93 + 0.12 * fbm(p * 0.11) + 0.12 * (hash(floor(q)) - 0.5) * seen - 0.24 * joint
    + 0.07 * (noise(p * 37.0) - 0.5) * detail(0.03, px);
  return mix(vec3(0.60, 0.60, 0.59), vec3(0.63, 0.61, 0.57), hash(floor(q) + 3.0) * seen) * tone;
}

void main() {
  // 텍스처의 바깥 한 줄은 이웃 칸의 자리다. 칸 경계가 그 줄과 첫 줄의 가운데에 온다.
  vec2 uv = (ground / cellSize * FIELD_INNER + 1.0) / FIELD_SIZE;
  vec2 world = pattern.xy + ground / cellSize * pattern.z;
  vec4 a = texture2D(fieldA, uv), b = texture2D(fieldB, uv), c = texture2D(fieldC, uv), d = texture2D(fieldD, uv);
  vec2 e = texture2D(fieldE, uv).rg;
  ivec2 texel = ivec2(clamp(uv * FIELD_SIZE, 0.0, FIELD_SIZE - 1.0));
  float meta = texelFetch(fieldC, texel, 0).a, kind = texelFetch(fieldD, texel, 0).a;
  // ground-field.ts의 FIELD_META, FIELD_KIND 자리값.
  float lanes = mod(meta, 16.0), back = mod(floor(meta / 16.0), 16.0), oneway = mod(floor(meta / 256.0), 2.0);
  float wide = mod(floor(meta / 512.0), 2.0), upstream = floor(meta / 1024.0);
  float opposing = mod(kind, 2.0), alongside = mod(floor(kind / 2.0), 2.0);
  float busLeft = mod(floor(kind / 4.0), 2.0), busRight = mod(floor(kind / 8.0), 2.0);

  // 화면 미분은 discard 앞에서 모두 구한다.
  float px = max(length(dFdx(ground)), length(dFdy(ground)));
  float dMajor = a.r, dMinor = b.r, dZone = d.r, dJunction = d.g, dSeam = d.b, dPlaza = e.r, dBus = e.g;
  float road = cover(dMajor), alley = cover(dMinor) * (1.0 - road);
  float band = cover(b.g), walk = cover(b.b), cycle = cover(b.a), plaza = cover(dPlaza);
  float curb = clamp(cover(dMajor - 0.2) - road, 0.0, 1.0) * (1.0 - cover(dMinor));
  float alpha = max(max(road, cover(dMinor)), max(max(band, walk), max(cycle, plaza)));

  // 차선: 차도 왼쪽 끝에서 잰 차로 번호 k의 정수 자리마다 긋는다. 반대 방향 차로 수와 같은 자리가 중앙선이다.
  float u = a.g, fu = max(fwidth(u), 1e-4);
  float k = u / LANE_WIDTH + 0.5 * lanes, boundary = floor(k + 0.5), offset = (k - boundary) * LANE_WIDTH;
  // 따로 그려진 길끼리 겹치면 경계 옆에 좁은 자투리 차로가 생긴다. 버스 길과 중앙선 가까이에는 일반 차선을 긋지 않는다.
  float clear = smoothstep(1.0, 2.0, abs(dBus)) * mix(1.0, smoothstep(1.0, 1.8, abs(dSeam)), opposing);
  float lined = step(1.5, lanes) * step(0.5, boundary) * step(boundary, lanes - 0.5)
    * smoothstep(0.25, 0.6, dZone) * cover(dMajor + 0.6) * clear;
  float centre = (1.0 - oneway) * step(abs(boundary - back), 0.5);
  // 차로 표기에 버스전용이 있으면 그 차로 경계를 파란 실선으로 바꾼다.
  float busLine = max(busLeft * step(abs(boundary - 1.0), 0.5), busRight * step(abs(boundary - lanes + 1.0), 0.5));
  // 진행 거리는 cos·sin으로 들어온다. 각도가 한 바퀴 넘어가는 자리에서 미분이 튀지 않게 성분에서 직접 구한다.
  vec2 turn = a.ba, turnX = dFdx(turn), turnY = dFdy(turn);
  float v = atan(turn.y, turn.x) / TAU * ALONG_PERIOD;
  float fv = (abs(turn.x * turnX.y - turn.y * turnX.x) + abs(turn.x * turnY.y - turn.y * turnY.x))
    / max(dot(turn, turn), 1e-4) / TAU * ALONG_PERIOD;
  float solid = mix(stroke(offset, 0.15, fu), stroke(abs(offset) - 0.16, 0.12, fu), step(3.5, lanes));
  float yellow = solid * centre * lined;
  // 도시부 차선은 3m 긋고 5m 띄운다.
  float white = stroke(offset, 0.15, fu) * stripes(v, fv, 8.0, 0.375) * (1.0 - centre) * (1.0 - busLine) * lined;
  float blue = stroke(offset, 0.15, fu) * busLine * lined;

  // 횡단보도와 정지선. 정지선은 차가 다가오는 차로에만, 횡단보도 2m 앞에 둔다.
  float across = c.r, beyond = c.g, depth = mix(2.0, 3.0, wide), outside = smoothstep(0.4, 0.8, dJunction);
  float ended = cover(beyond - 0.2);
  // 옆길을 건너는 횡단보도(이 길과 나란한 선)는 큰길 차도 위에 긋지 않고 옆길 어귀에만 둔다.
  float striped = mix(cover(min(dMajor, dMinor) + 0.3), cover(dMinor + 0.3) * (1.0 - road), alongside);
  float zebra = cover(across - depth) * ended * striped * stripes(c.b, max(fwidth(c.b), 1e-4), 0.9, 0.5);
  float centreU = (back - 0.5 * lanes) * LANE_WIDTH;
  float approach = mix((1.0 - oneway) * step(u, centreU), max(oneway, step(centreU, u)), upstream);
  float stopLine = stroke(across - depth - 2.2, 0.45, max(fwidth(across), 1e-4)) * ended * cover(dMajor + 0.3)
    * outside * approach * step(0.5, lanes) * (1.0 - alongside);
  white = max(white, max(zebra, stopLine));

  // 방향별로 따로 그려진 차도의 경계는 중앙선(노란 겹선), 버스 길의 가장자리는 파란 실선이다. 교차로 안과 횡단보도 구간에서는 끊는다.
  float open = outside * (1.0 - cover(across - depth - 2.6) * ended);
  yellow = max(yellow, opposing * stroke(abs(dSeam) - 0.16, 0.12, max(fwidth(dSeam), 1e-4)) * cover(dMajor + 0.3) * open);
  blue = max(blue, stroke(dBus, 0.15, max(fwidth(dBus), 1e-4)) * cover(dMajor + 0.5) * open
    * mix(1.0, smoothstep(1.0, 2.0, abs(dSeam)), opposing));

  alpha *= fade;
  if (alpha < 0.004) discard;

  // 아래에서 위로: 보도 띠와 보행로, 광장, 자전거길, 골목, 연석, 큰길 차도.
  vec3 albedo = pavers(world, px);
  float gloss = 0.10;
  if (plaza > 0.0) albedo = mix(albedo, slabs(world, px), plaza);
  if (cycle > 0.0) albedo = mix(albedo, asphalt(world + 91.0, px) * vec3(3.6, 1.15, 0.95), cycle);
  float tar = max(road, alley);
  if (tar > 0.0) {
    vec3 surface = asphalt(world, px);
    // 차로마다 바퀴가 닿는 두 줄은 닳아 밝고, 가운데는 기름때로 어둡다.
    float lane = fract(k), worn = road * step(0.5, lanes) * smoothstep(0.0, 0.8, dZone) * detail(1.2, px);
    float tracks = exp(-pow((abs(lane - 0.5) - 0.24) / 0.10, 2.0)), drip = exp(-pow((lane - 0.5) / 0.11, 2.0));
    surface *= 1.0 + (0.16 * tracks - 0.13 * drip) * worn;
    // 버스전용차로는 붉은 포장으로 본다.
    float busLane = max(cover(dBus), step(1.5, lanes)
      * max(busLeft * cover((k - 1.0) * LANE_WIDTH), busRight * cover((lanes - 1.0 - k) * LANE_WIDTH))) * road;
    surface = mix(surface, surface * vec3(2.3, 0.80, 0.62), busLane * 0.9);
    // 연석 옆은 먼지와 물때가 모여 어둡고 누렇다.
    surface *= mix(vec3(1.0), vec3(0.80, 0.77, 0.70), smoothstep(-1.1, -0.05, dMajor) * road);
    // 골목은 덧댄 자국이 많아 얼룩이 크고 조금 밝다.
    surface *= mix(1.0, 1.75 + 0.40 * (noise(world * 0.6 + 5.0) - 0.5), alley);
    albedo = mix(albedo, surface, tar);
    gloss = mix(gloss, 0.30 + 0.12 * tracks * worn, tar);
  }
  albedo = mix(albedo, vec3(0.52, 0.53, 0.54) * (0.92 + 0.16 * noise(world * 9.0)), curb);
  // 칠은 고르게 닳지 않는다.
  float paint = 0.70 + 0.30 * noise(world * 2.7 + 13.0) - 0.20 * (1.0 - noise(world * 31.0)) * detail(0.03, px);
  albedo = mix(albedo, vec3(0.80, 0.82, 0.84), white * paint);
  albedo = mix(albedo, vec3(0.86, 0.52, 0.04), yellow * paint);
  albedo = mix(albedo, vec3(0.05, 0.20, 0.58), blue * paint);
  gloss = mix(gloss, 0.42, max(max(white, yellow), blue));

  // 밤에는 큰길을 따라 가로등 빛이 깔린다고 본다. 등 위치 자료가 없어 길에서 멀수록 약해지는 고른 빛으로 둔다.
  vec3 light = sunLight * max(sunDirection.y, 0.0) + skyLight + lampLight * (0.35 + 0.65 * exp(-max(dMajor, 0.0) / 7.0));
  vec3 view = normalize(eye - vec3(ground.x, 0.0, ground.y)), halfway = normalize(view + sunDirection);
  vec3 color = albedo * light;
  // 스치는 각도에서는 하늘이 비치고, 해 쪽을 보면 노면이 번들거린다.
  color = mix(color, skyColor, pow(1.0 - max(view.y, 0.0), 5.0) * gloss);
  color += sunLight * pow(max(halfway.y, 0.0), 42.0) * gloss * 0.5;

  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}
