import {
  AdditiveBlending,
  Color,
  DoubleSide,
  ShaderMaterial,
  Vector3,
  type Camera,
} from "three";

const VOLUMETRIC_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vUv = uv;
    vec4 localPos = vec4(position, 1.0);
    vec3 localNormal = normal;
    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
      localNormal = mat3(instanceMatrix) * localNormal;
    #endif
    vec4 worldPos = modelMatrix * localPos;
    vWorldPos = worldPos.xyz;
    // MapLibre 열차 스케일(~3e-8)에서 mat3(modelMatrix) 언더플로를 피하기 위해 normalMatrix를 사용한다.
    vWorldNormal = normalize(normalMatrix * localNormal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const BEAM_FRAG = /* glsl */ `
  uniform vec3 uCameraPos;
  uniform vec3 uCoreColor;
  uniform vec3 uOuterColor;
  uniform float uTime;
  uniform float uIntensity;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 V = normalize(uCameraPos - vWorldPos);
    vec3 N = normalize(vWorldNormal);
    // 시선과 스치는 원뿔 외곽(N·V -> 0)을 완전히 소멸시켜 경계선 없는 공기 산란 광선을 만든다.
    float ndotv = abs(dot(N, V));
    float radialSoft = pow(smoothstep(0.06, 0.88, ndotv), 1.85);

    float t = clamp(vUv.y, 0.0, 1.0);
    float entry = smoothstep(0.0, 0.07, t);
    float axialDecay = exp(-t * 1.55) * smoothstep(1.0, 0.14, t);

    float angle = vUv.x * 6.2831853;
    float mist = 0.88 + 0.12 * sin(t * 8.5 - uTime * 2.4 + sin(angle * 2.0));

    float alpha = radialSoft * entry * axialDecay * mist * uIntensity;
    if (alpha < 0.002) discard;

    float coreMix = exp(-t * 2.8) * pow(ndotv, 1.4);
    vec3 col = mix(uOuterColor, uCoreColor, coreMix);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

const HALO_FRAG = /* glsl */ `
  uniform vec3 uCameraPos;
  uniform vec3 uCoreColor;
  uniform vec3 uOuterColor;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uCorePower;
  uniform float uOuterPower;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 V = normalize(uCameraPos - vWorldPos);
    vec3 N = normalize(vWorldNormal);
    float ndotv = max(0.0, abs(dot(N, V)));

    // 구체 실루엣(ndotv -> 0)이 전혀 보이지 않는 가우시안형 광학 블룸
    float inner = pow(ndotv, uCorePower);
    float outer = pow(ndotv, uOuterPower) * 0.48;
    float pulse = 0.93 + 0.07 * sin(uTime * 2.4);

    float alpha = (inner + outer) * uIntensity * pulse;
    if (alpha < 0.002) discard;

    vec3 col = mix(uOuterColor, uCoreColor, pow(ndotv, 2.2));
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

const RAIL_POOL_VERT = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 localPos = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * localPos;
  }
`;

const RAIL_POOL_FRAG = /* glsl */ `
  uniform vec3 uCoreColor;
  uniform vec3 uOuterColor;
  uniform float uTime;
  uniform float uIntensity;

  varying vec2 vUv;

  void main() {
    // vUv.y: 0=선두 코 아래, 1=전방 선로 끝 / vUv.x: 0..1 좌우 폭
    float t = clamp(vUv.y, 0.0, 1.0);
    // 진행 방향에 따라 빛 폭이 은은하게 벌어지는 타원형 가우시안 반사광
    float spread = mix(0.24, 0.56, pow(t, 0.72));
    float dx = (vUv.x - 0.5) / spread;
    float lateral = exp(-dx * dx * 3.8);
    float entry = smoothstep(0.0, 0.14, t);
    float forward = exp(-t * 1.95) * smoothstep(1.0, 0.12, t);
    float shimmer = 0.94 + 0.06 * sin(uTime * 2.6 - t * 6.0);

    float alpha = lateral * entry * forward * shimmer * uIntensity;
    if (alpha < 0.002) discard;

    vec3 col = mix(uOuterColor, uCoreColor, exp(-t * 3.0) * lateral);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

const PLAZA_POOL_VERT = /* glsl */ `
  varying vec2 vLocalUv;

  void main() {
    vLocalUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PLAZA_POOL_FRAG = /* glsl */ `
  uniform vec3 uInnerColor;
  uniform vec3 uMidColor;
  uniform vec3 uOuterColor;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uSnow;

  varying vec2 vLocalUv;

  void main() {
    float r = length(vLocalUv);
    if (r >= 1.0) discard;

    // 다중 가우시안 감쇠로 동심원 띠 없이 자연스럽게 번지는 광장 조명
    float hotCore = exp(-r * r * 15.5);
    float midPool = exp(-r * r * 4.4);
    float wideBounce = exp(-r * r * 1.85) * smoothstep(1.0, 0.58, r);

    float angle = atan(vLocalUv.y, vLocalUv.x);
    float rays = 0.94 + 0.06 * cos(angle * 10.0 + sin(uTime * 0.55) * 0.8);
    float breathe = 0.94 + 0.06 * sin(uTime * 1.7);

    // 눈이 쌓일수록 지면 반사광이 은은하게 살아난다.
    float snowLift = 1.0 + uSnow * 0.24;
    float energy = (hotCore * 0.68 + midPool * 0.44 + wideBounce * 0.22 * rays) * breathe * uIntensity * snowLift;
    if (energy < 0.002) discard;

    vec3 col = mix(uOuterColor, uMidColor, smoothstep(0.75, 0.22, r));
    col = mix(col, uInnerColor, smoothstep(0.32, 0.0, r));
    gl_FragColor = vec4(col, clamp(energy, 0.0, 1.0));
  }
`;

const TWINKLE_VERT = /* glsl */ `
  attribute vec3 color;
  varying vec3 vColor;
  varying float vPhase;

  void main() {
    vColor = color;
    vPhase = position.x * 3.1 + position.y * 2.3 + position.z * 4.7;
    vec4 localPos = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * localPos;
  }
`;

const TWINKLE_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec3 vColor;
  varying float vPhase;

  void main() {
    float sparkle = 0.84 + 0.26 * sin(uTime * 2.9 + vPhase);
    gl_FragColor = vec4(vColor * sparkle, 1.0);
  }
`;

const ICE_RINK_VERT = /* glsl */ `
  varying vec2 vLocalUv;

  void main() {
    vLocalUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ICE_RINK_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSnow;
  varying vec2 vLocalUv;

  void main() {
    float r = length(vLocalUv);
    if (r > 1.0) discard;

    // 빙판 기본 겨울 청백색 + 중심 트리의 따뜻한 황금 반사광
    vec3 iceOuter = vec3(0.46, 0.62, 0.78);
    vec3 iceInner = vec3(0.66, 0.78, 0.90);
    vec3 baseIce = mix(iceInner, iceOuter, smoothstep(0.18, 0.95, r));

    // 트리에서 빙판 위로 부드럽게 반사되는 촛불 황금빛
    float treeBounce = exp(-r * r * 3.6) * (0.94 + 0.06 * sin(uTime * 1.9));
    vec3 warmReflect = vec3(1.0, 0.78, 0.42) * treeBounce * 0.72;

    // 빙판 위 스케이트 날 자국과 은은한 서리 광택
    float angle = atan(vLocalUv.y, vLocalUv.x);
    float rings = 0.5 + 0.5 * sin(r * 34.0 + sin(angle * 3.0) * 0.6);
    float sheen = pow(rings, 4.0) * 0.14 * smoothstep(0.24, 0.42, r) * smoothstep(0.98, 0.82, r);
    float rimFrost = smoothstep(0.84, 0.99, r) * (0.28 + uSnow * 0.28);

    vec3 col = baseIce + warmReflect + vec3(0.85, 0.94, 1.0) * (sheen + rimFrost);
    float edgeAlpha = smoothstep(1.0, 0.93, r) * 0.88;
    gl_FragColor = vec4(col, edgeAlpha);
  }
`;

const TRACK_TRAIL_VERT = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TRACK_TRAIL_FRAG = /* glsl */ `
  uniform vec3 uHeadColor;
  uniform vec3 uTailColor;
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    // vUv.y: 0=열차 꼬리 직후, 1=사라지는 꼬리 끝 / vUv.x: 0..1 선로 횡단 폭
    float t = clamp(vUv.y, 0.0, 1.0);
    float dx = (vUv.x - 0.5) * 2.0;
    float across = exp(-dx * dx * 3.6) * smoothstep(1.0, 0.25, abs(dx));

    float headIn = smoothstep(0.0, 0.06, t);
    float decay = exp(-t * 2.55) * smoothstep(1.0, 0.08, t);
    float sparkle = 0.88 + 0.12 * sin(t * 22.0 - uTime * 5.2 + dx * 4.0);

    float alpha = across * headIn * decay * sparkle * uIntensity;
    if (alpha < 0.002) discard;

    vec3 col = mix(uTailColor, uHeadColor, exp(-t * 2.8) * across);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

const STARDUST_VERT = /* glsl */ `
  attribute float aSeed;
  attribute float aSize;
  uniform float uTime;
  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vWarmth = fract(aSeed * 3.7);
    float twinkle = 0.55 + 0.45 * sin(uTime * 4.2 + aSeed * 19.0);
    // aSeed 0..1을 꼬리 진행도에도 연동해 끝으로 갈수록 부드럽게 사라지게 한다.
    vAlpha = twinkle * (1.0 - aSeed * 0.85);
    vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = clipPos;
    gl_PointSize = clamp(aSize * (1.0 - aSeed * 0.45), 2.0, 18.0);
  }
`;

const STARDUST_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;

    float core = exp(-r2 * 6.5);
    float halo = exp(-r2 * 2.2) * 0.45;
    float alpha = (core + halo) * vAlpha;
    if (alpha < 0.003) discard;

    vec3 gold = vec3(1.0, 0.84, 0.46);
    vec3 cream = vec3(1.0, 0.96, 0.84);
    vec3 col = mix(gold, cream, vWarmth * 0.65 + core * 0.35);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

/**
 * MapLibre 커스텀 레이어의 합성 투영 행렬 역행렬에서 카메라 시점(로컬 좌표)을 정확히 복원한다.
 * 원근 행렬 P에 대해 P * eye = (0, 0, B, 0)이므로 P^-1의 3번째 열(indices 8..11)을 w로 나누면 된다.
 */
function syncCameraEyeFromProjection(camera: Camera, target: Vector3): void {
  const m = camera.projectionMatrixInverse.elements;
  const w = m[11];
  if (Math.abs(w) > 1e-12) {
    target.set(m[8] / w, m[9] / w, m[10] / w);
  }
}

/** 쉐이더 재질의 카메라 시점·시간 유니폼을 현재 프레임 기준으로 갱신한다. */
export function updateGlowMaterialUniforms(
  material: ShaderMaterial,
  camera: Camera,
  timeSec: number,
  snowProgress?: number,
): void {
  const cameraUniform = material.uniforms.uCameraPos?.value as Vector3 | undefined;
  if (cameraUniform) syncCameraEyeFromProjection(camera, cameraUniform);
  if (material.uniforms.uTime) material.uniforms.uTime.value = timeSec;
  if (snowProgress !== undefined && material.uniforms.uSnow) {
    material.uniforms.uSnow.value = snowProgress;
  }
}

/** 루돌프 코에서 전방 선로로 은은하게 퍼져 나가는 볼류메트릭 헤드라이트 쉐이더 */
export function createVolumetricBeamMaterial(options?: {
  coreColor?: number;
  outerColor?: number;
  intensity?: number;
}): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VOLUMETRIC_VERT,
    fragmentShader: BEAM_FRAG,
    uniforms: {
      uCameraPos: { value: new Vector3(0, 0, 1) },
      uCoreColor: { value: new Color(options?.coreColor ?? 0xff9b7a) },
      uOuterColor: { value: new Color(options?.outerColor ?? 0xff263d) },
      uTime: { value: 0 },
      uIntensity: { value: options?.intensity ?? 0.62 },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

/** 구체 경계선 없이 중심에서 가우시안처럼 번지는 볼류메트릭 후광(루돌프 코·트리 별·대기 글로우) */
export function createVolumetricHaloMaterial(options?: {
  coreColor?: number;
  outerColor?: number;
  intensity?: number;
  corePower?: number;
  outerPower?: number;
}): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VOLUMETRIC_VERT,
    fragmentShader: HALO_FRAG,
    uniforms: {
      uCameraPos: { value: new Vector3(0, 0, 1) },
      uCoreColor: { value: new Color(options?.coreColor ?? 0xffd0c2) },
      uOuterColor: { value: new Color(options?.outerColor ?? 0xff2842) },
      uTime: { value: 0 },
      uIntensity: { value: options?.intensity ?? 0.72 },
      uCorePower: { value: options?.corePower ?? 5.0 },
      uOuterPower: { value: options?.outerPower ?? 2.3 },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

/** 크리스마스 트리가 눈 쌓인 광장 지면을 동심원 띠 없이 따뜻하게 밝히는 가우시안 광원 쉐이더 */
export function createPlazaLightPoolMaterial(options?: {
  innerColor?: number;
  midColor?: number;
  outerColor?: number;
  intensity?: number;
}): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: PLAZA_POOL_VERT,
    fragmentShader: PLAZA_POOL_FRAG,
    uniforms: {
      uInnerColor: { value: new Color(options?.innerColor ?? 0xfff5d6) },
      uMidColor: { value: new Color(options?.midColor ?? 0xffbd59) },
      uOuterColor: { value: new Color(options?.outerColor ?? 0xd96b1f) },
      uTime: { value: 0 },
      uIntensity: { value: options?.intensity ?? 0.92 },
      uSnow: { value: 0 },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

/** 루돌프 코가 전방 선로 바닥을 은은하게 비추는 타원형 가우시안 반사광 쉐이더 */
export function createRailLightPoolMaterial(options?: {
  coreColor?: number;
  outerColor?: number;
  intensity?: number;
}): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: RAIL_POOL_VERT,
    fragmentShader: RAIL_POOL_FRAG,
    uniforms: {
      uCoreColor: { value: new Color(options?.coreColor ?? 0xffb38a) },
      uOuterColor: { value: new Color(options?.outerColor ?? 0xff2842) },
      uTime: { value: 0 },
      uIntensity: { value: options?.intensity ?? 0.62 },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

/** 열차 처마 스트링 라이트와 트리 전구 가랜드에 은은한 반짝임을 주는 GLSL 쉐이더 */
export function createTwinkleLightsMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: TWINKLE_VERT,
    fragmentShader: TWINKLE_FRAG,
    uniforms: {
      uTime: { value: 0 },
    },
    toneMapped: false,
  });
}

/** 서울광장 트리 주변 빙판의 서리 질감과 트리 황금빛 반사를 표현하는 GLSL 쉐이더 */
export function createIceRinkMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: ICE_RINK_VERT,
    fragmentShader: ICE_RINK_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uSnow: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

/** 루돌프 열차 뒤편 선로 위로 2~3초간 은은하게 남는 샴페인골드·루비 잔광 리본 GLSL 쉐이더 */
export function createTrackTrailMaterial(options?: {
  headColor?: number;
  tailColor?: number;
  intensity?: number;
}): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: TRACK_TRAIL_VERT,
    fragmentShader: TRACK_TRAIL_FRAG,
    uniforms: {
      uHeadColor: { value: new Color(options?.headColor ?? 0xffd27a) },
      uTailColor: { value: new Color(options?.tailColor ?? 0xff3b58) },
      uTime: { value: 0 },
      uIntensity: { value: options?.intensity ?? 0.62 },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

/** 하늘을 가로지르는 산타 썰매 뒤로 흩날리는 황금 별가루 파티클 GLSL 쉐이더 */
export function createStardustPointsMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: STARDUST_VERT,
    fragmentShader: STARDUST_FRAG,
    uniforms: {
      uTime: { value: 0 },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
}

const ROOF_SPARKLES_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aSpread;
  attribute float aSize;
  uniform float uTime;
  varying float vAlpha;
  varying float vWarmth;

  void main() {
    // 0..1 주기로 산타 랜턴·선물 보따리에서 뒤(-Y)로 흐르며 바람에 흩날리는 마법 별가루
    float life = fract(uTime * 0.58 + aPhase);
    vec3 pos = position;
    pos.y -= life * 13.5;
    pos.x += sin(life * 7.5 + aPhase * 29.0) * (0.45 + life * aSpread);
    pos.z += sin(life * 5.2 + aPhase * 17.0) * 0.55 + life * 1.45;

    float fadeIn = smoothstep(0.0, 0.1, life);
    float fadeOut = pow(1.0 - life, 1.45);
    float twinkle = 0.62 + 0.38 * sin(uTime * 9.5 + aPhase * 43.0);
    vAlpha = fadeIn * fadeOut * twinkle;
    vWarmth = fract(aPhase * 5.3);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = clamp(aSize * (1.0 - life * 0.48), 2.0, 16.0);
  }
`;

/** 2호선 지상철 지붕 위 산타 랜턴·보따리에서 뒤로 흩날리는 GLSL 마법 별가루 쉐이더 */
export function createRoofSparklesMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: ROOF_SPARKLES_VERT,
    fragmentShader: STARDUST_FRAG,
    uniforms: {
      uTime: { value: 0 },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
}
