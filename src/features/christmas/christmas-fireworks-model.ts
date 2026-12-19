import {
  AdditiveBlending,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Points,
  ShaderMaterial,
  type Camera,
} from "three";

export interface ChristmasFireworksSite {
  id: string;
  longitude: number;
  latitude: number;
  baseAltitude: number;
  spreadMeters: number;
  phaseOffset: number;
}

/** 잠실 롯데월드몰·석촌호수 상공과 한강 잠실철교 상공의 은은한 크리스마스 불꽃놀이 거점 */
export const CHRISTMAS_FIREWORKS_SITES: readonly ChristmasFireworksSite[] = [
  {
    id: "jamsil-fireworks",
    longitude: 127.10275,
    latitude: 37.5116,
    baseAltitude: 112,
    spreadMeters: 64,
    phaseOffset: 0.0,
  },
  {
    id: "han-river-fireworks",
    longitude: 127.094,
    latitude: 37.5325,
    baseAltitude: 105,
    spreadMeters: 52,
    phaseOffset: 1.8,
  },
];

const FIREWORKS_VERT = /* glsl */ `
  attribute vec3 aBurstCenter;
  attribute vec3 aVelocity;
  attribute float aPhase;
  attribute float aTrailFrac;
  attribute float aColorMix;
  attribute float aSize;

  uniform float uTime;
  varying float vAlpha;
  varying float vColorMix;
  varying float vLife;

  void main() {
    float period = 4.6;
    float localT = mod(uTime + aPhase, period);
    // 0.0..0.55s: 상승 광점, 0.55..3.9s: 구형 개화 + 중력 낙하
    float burstT = max(0.0, localT - 0.45 - aTrailFrac * 0.24);
    float life = clamp(burstT / 3.3, 0.0, 1.0);
    vLife = life;
    vColorMix = aColorMix;

    // 공기 저항으로 급격히 감속하며 우아하게 퍼지는 국화형 궤적
    float drag = (1.0 - exp(-burstT * 2.05)) / 2.05;
    vec3 pos = aBurstCenter + aVelocity * drag;
    pos.z -= 7.8 * burstT * burstT;

    float bloomIn = smoothstep(0.0, 0.06, life);
    float fadeOut = pow(1.0 - life, 1.55);
    float trailFade = 1.0 - aTrailFrac * 0.62;
    float twinkle = 0.72 + 0.28 * sin(uTime * 11.0 + aPhase * 31.0 + aColorMix * 17.0);
    float visible = step(0.45 + aTrailFrac * 0.24, localT) * step(localT, 3.85);

    vAlpha = bloomIn * fadeOut * trailFade * twinkle * visible;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = clamp(aSize * (1.0 - aTrailFrac * 0.48) * (1.0 - life * 0.38), 2.0, 18.0);
  }
`;

const FIREWORKS_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vColorMix;
  varying float vLife;

  void main() {
    if (vAlpha < 0.004) discard;
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;

    float core = exp(-r2 * 7.2);
    float halo = exp(-r2 * 2.1) * 0.52;
    float alpha = (core + halo) * vAlpha;
    if (alpha < 0.003) discard;

    // 샴페인 골드 · 따뜻한 앰버 · 겨울 로즈골드 3색 조화
    vec3 champagne = vec3(1.0, 0.94, 0.76);
    vec3 amber = vec3(1.0, 0.72, 0.34);
    vec3 rose = vec3(1.0, 0.54, 0.44);
    vec3 baseCol = vColorMix < 0.5
      ? mix(champagne, amber, vColorMix * 2.0)
      : mix(amber, rose, (vColorMix - 0.5) * 2.0);
    // 개화 직후엔 순백에 가까운 코어, 낙하할수록 깊은 앰버 골드로 여운을 남긴다.
    vec3 col = mix(vec3(1.0, 0.98, 0.92), baseCol, smoothstep(0.04, 0.42, vLife) * (1.0 - core * 0.45));

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

export interface ChristmasFireworksModel {
  group: Group;
  update: (camera: Camera, timeSec: number) => void;
  dispose: () => void;
}

/**
 * Z-up 로컬 좌표계(단위: 미터)로 밤하늘에 은은하게 피어오르는
 * 샴페인 골드·앰버 3D GLSL 크리스마스 불꽃놀이 파티클을 생성한다.
 */
export function createChristmasFireworksModel(site: ChristmasFireworksSite): ChristmasFireworksModel {
  const group = new Group();
  group.name = site.id;

  const bursts: { ox: number; oy: number; oz: number; phase: number; colorMix: number; speed: number }[] = [
    { ox: -site.spreadMeters * 0.55, oy: site.spreadMeters * 0.25, oz: site.baseAltitude, phase: site.phaseOffset + 0.1, colorMix: 0.18, speed: 52 },
    { ox: site.spreadMeters * 0.48, oy: -site.spreadMeters * 0.2, oz: site.baseAltitude + 26, phase: site.phaseOffset + 1.45, colorMix: 0.55, speed: 58 },
    { ox: site.spreadMeters * 0.08, oy: site.spreadMeters * 0.45, oz: site.baseAltitude + 44, phase: site.phaseOffset + 2.75, colorMix: 0.84, speed: 50 },
    { ox: -site.spreadMeters * 0.28, oy: -site.spreadMeters * 0.48, oz: site.baseAltitude + 12, phase: site.phaseOffset + 3.65, colorMix: 0.34, speed: 46 },
  ];

  const raysPerBurst = 72;
  const trailSteps = 4;
  const totalPoints = bursts.length * raysPerBurst * trailSteps;

  const positions = new Float32Array(totalPoints * 3);
  const burstCenters = new Float32Array(totalPoints * 3);
  const velocities = new Float32Array(totalPoints * 3);
  const phases = new Float32Array(totalPoints);
  const trailFracs = new Float32Array(totalPoints);
  const colorMixes = new Float32Array(totalPoints);
  const sizes = new Float32Array(totalPoints);

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  let idx = 0;

  for (let b = 0; b < bursts.length; b += 1) {
    const burst = bursts[b];
    for (let r = 0; r < raysPerBurst; r += 1) {
      // 피보나치 구체 분포로 균일하고 우아한 국화형 3D 불꽃 생성
      const yNorm = 1 - ((r + 0.5) / raysPerBurst) * 2;
      const ringR = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
      const theta = goldenAngle * r + b * 1.1;
      const jitter = 0.86 + ((r * 37 + b * 19) % 29) / 100;
      const vx = Math.cos(theta) * ringR * burst.speed * jitter;
      const vy = Math.sin(theta) * ringR * burst.speed * jitter;
      const vz = yNorm * burst.speed * jitter * 0.92;

      for (let t = 0; t < trailSteps; t += 1) {
        const tf = t / (trailSteps - 1);
        const i3 = idx * 3;
        positions[i3] = burst.ox;
        positions[i3 + 1] = burst.oy;
        positions[i3 + 2] = burst.oz;

        burstCenters[i3] = burst.ox;
        burstCenters[i3 + 1] = burst.oy;
        burstCenters[i3 + 2] = burst.oz;

        velocities[i3] = vx;
        velocities[i3 + 1] = vy;
        velocities[i3 + 2] = vz;

        phases[idx] = burst.phase;
        trailFracs[idx] = tf;
        colorMixes[idx] = Math.min(1, Math.max(0, burst.colorMix + (((r * 13) % 20) - 10) * 0.012));
        sizes[idx] = t === 0 ? 11.5 : 8.5 - t * 1.4;
        idx += 1;
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aBurstCenter", new Float32BufferAttribute(burstCenters, 3));
  geometry.setAttribute("aVelocity", new Float32BufferAttribute(velocities, 3));
  geometry.setAttribute("aPhase", new Float32BufferAttribute(phases, 1));
  geometry.setAttribute("aTrailFrac", new Float32BufferAttribute(trailFracs, 1));
  geometry.setAttribute("aColorMix", new Float32BufferAttribute(colorMixes, 1));
  geometry.setAttribute("aSize", new Float32BufferAttribute(sizes, 1));

  const material = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: FIREWORKS_VERT,
    fragmentShader: FIREWORKS_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });

  const points = new Points(geometry, material);
  points.frustumCulled = false;
  group.add(points);

  return {
    group,
    update(_camera, timeSec) {
      material.uniforms.uTime.value = timeSec;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
