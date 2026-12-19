import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Points,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  type Camera,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  createStardustPointsMaterial,
  createTrackTrailMaterial,
  createVolumetricHaloMaterial,
  updateGlowMaterialUniforms,
} from "./christmas-glow-shaders";

interface SantaSleighRoute {
  id: string;
  centerLng: number;
  centerLat: number;
  radiusX: number;
  radiusY: number;
  baseAltitude: number;
  speed: number;
  phase: number;
}

/** 서울광장과 한강 잠실 상공을 우아하게 선회하는 산타 썰매 항로(권역당 1대) */
export const SANTA_SLEIGH_ROUTES: readonly SantaSleighRoute[] = [
  {
    id: "seoul-plaza-sleigh",
    centerLng: 126.97797,
    centerLat: 37.56568,
    radiusX: 118,
    radiusY: 88,
    baseAltitude: 64,
    speed: 0.24,
    phase: 0.35,
  },
  {
    id: "han-river-sleigh",
    centerLng: 127.094,
    centerLat: 37.5325,
    radiusX: 185,
    radiusY: 132,
    baseAltitude: 86,
    speed: 0.18,
    phase: 2.1,
  },
];

function paintGeometry(input: BufferGeometry, hex: number): BufferGeometry {
  const geo = input.index ? input.toNonIndexed() : input;
  if (geo !== input) input.dispose();
  const rgb = new Color(hex);
  const count = geo.getAttribute("position").count;
  const colors = new Float32BufferAttribute(new Float32Array(count * 3), 3);
  for (let i = 0; i < count; i += 1) colors.setXYZ(i, rgb.r, rgb.g, rgb.b);
  geo.setAttribute("color", colors);
  return geo;
}

function mergePainted(pieces: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(pieces, false)!;
  for (const p of pieces) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

function addTube(pieces: BufferGeometry[], pts: [number, number, number][], r: number, hex: number) {
  const curve = new CatmullRomCurve3(pts.map(p => new Vector3(...p)));
  pieces.push(paintGeometry(new TubeGeometry(curve, 16, r, 6, false), hex));
}

/** +Y 진행, +Z 위쪽 로컬 좌표계(단위: 미터)의 3D 산타 썰매 + 선두 루돌프 2두 */
function createSleighBodyGeometry(): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  const crimson = 0xc61d34;
  const gold = 0xf7cf6b;
  const deerBrown = 0x8b5a36;
  const giftColors = [0x1a7243, 0xf2e4c8, 0xd49a34, 0xb82238];

  // 황금 썰매 날 2개(앞끝이 우아하게 말려 올라감)
  for (const s of [-1, 1] as const) {
    addTube(
      pieces,
      [
        [s * 1.45, -3.4, 0.25],
        [s * 1.45, 0.0, 0.25],
        [s * 1.45, 3.0, 0.45],
        [s * 1.45, 4.1, 1.35],
        [s * 1.45, 3.85, 2.05],
      ],
      0.16,
      gold,
    );
    // 썰매 측면 곡선 몸체
    pieces.push(paintGeometry(new BoxGeometry(0.28, 5.4, 1.85).translate(s * 1.38, -0.2, 1.45), crimson));
    pieces.push(paintGeometry(new BoxGeometry(0.32, 5.6, 0.26).translate(s * 1.38, -0.2, 2.42), gold));
  }
  // 썰매 바닥과 등받이, 선물 보따리
  pieces.push(
    paintGeometry(new BoxGeometry(2.7, 5.2, 0.35).translate(0, -0.2, 0.72), crimson),
    paintGeometry(new BoxGeometry(2.75, 0.45, 2.4).translate(0, -2.65, 1.85), crimson),
    paintGeometry(new SphereGeometry(1.35, 10, 8).translate(0, -1.2, 2.15), 0x8e1b2d),
  );
  // 보따리 위 선물 상자 4개
  const boxes: [number, number, number, number][] = [
    [-0.65, -0.2, 2.35, 0.95],
    [0.65, -0.4, 2.45, 0.88],
    [0.05, 0.65, 2.25, 0.82],
    [-0.25, -1.35, 3.15, 0.75],
  ];
  boxes.forEach(([x, y, z, sz], idx) => {
    pieces.push(
      paintGeometry(new BoxGeometry(sz, sz, sz).translate(x, y, z), giftColors[idx % giftColors.length]),
      paintGeometry(new BoxGeometry(sz + 0.08, 0.16, sz + 0.08).translate(x, y, z), gold),
    );
  });

  // 산타 실루엣(빨간 코트 + 흰 모자)
  pieces.push(
    paintGeometry(new ConeGeometry(0.72, 1.7, 9).rotateX(Math.PI / 2).translate(0, 1.25, 2.35), crimson),
    paintGeometry(new SphereGeometry(0.42, 8, 7).translate(0, 1.25, 3.35), 0xf6e2cf),
    paintGeometry(new ConeGeometry(0.44, 1.0, 8).rotateX(Math.PI / 2 - 0.25).translate(0, 1.15, 3.9), crimson),
    paintGeometry(new SphereGeometry(0.18, 6, 5).translate(0, 0.9, 4.35), 0xffffff),
  );

  // 앞쪽을 이끄는 루돌프 4두 편대(2열 × 2쌍, 앞줄 선두 + 뒷줄)와 황금 고삐
  const deerRows: [number, number][] = [
    [6.9, 1.55],
    [11.4, 2.05],
  ];
  for (const [ry, rz] of deerRows) {
    for (const s of [-1, 1] as const) {
      const rx = s * 1.28;
      // 몸통·목·머리·황금 뿔
      pieces.push(
        paintGeometry(new BoxGeometry(0.88, 2.45, 0.96).translate(rx, ry, rz), deerBrown),
        paintGeometry(new BoxGeometry(0.48, 0.72, 1.18).translate(rx, ry + 1.05, rz + 0.74), deerBrown),
        paintGeometry(new SphereGeometry(0.43, 8, 7).translate(rx, ry + 1.48, rz + 1.18), deerBrown),
        paintGeometry(new BoxGeometry(0.94, 0.24, 0.24).translate(rx, ry + 0.85, rz + 0.28), crimson),
      );
      addTube(
        pieces,
        [
          [rx - 0.22, ry + 1.28, rz + 1.48],
          [rx - 0.76, ry + 1.48, rz + 2.32],
        ],
        0.085,
        gold,
      );
      addTube(
        pieces,
        [
          [rx + 0.22, ry + 1.28, rz + 1.48],
          [rx + 0.76, ry + 1.48, rz + 2.32],
        ],
        0.085,
        gold,
      );
    }
  }
  // 썰매 → 뒷줄 → 앞줄 선두 루돌프까지 이어지는 황금 고삐선
  for (const s of [-1, 1] as const) {
    addTube(
      pieces,
      [
        [s * 0.95, 2.5, 2.1],
        [s * 1.28, 6.4, 1.95],
        [s * 1.28, 10.9, 2.45],
      ],
      0.06,
      gold,
    );
  }

  return mergePainted(pieces);
}

const TRAIL_SAMPLES = 64;
const STARDUST_COUNT = 220;

export interface SantaSleighModel {
  group: Group;
  update: (camera: Camera, timeSec: number) => void;
  dispose: () => void;
}

/**
 * 상공을 부드럽게 선회하는 3D 산타 썰매와 황금빛 GLSL 별가루 꼬리를 생성한다.
 * 로컬 단위: 미터(Z-up), 궤적 중심은 group 원점.
 */
export function createSantaSleighModel(route: SantaSleighRoute): SantaSleighModel {
  const group = new Group();
  group.name = route.id;

  const craft = new Group();
  const bodyGeo = createSleighBodyGeometry();
  const bodyMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.35,
    metalness: 0.38,
    emissive: new Color(0x6b4512),
    emissiveIntensity: 0.72,
  });
  const bodyMesh = new Mesh(bodyGeo, bodyMat);
  bodyMesh.frustumCulled = false;

  // 선두 루돌프들의 빛나는 빨간 코 + 볼류메트릭 후광
  const noseGeo = mergeGeometries(
    [
      new SphereGeometry(0.32, 10, 8).translate(-1.28, 13.3, 3.22),
      new SphereGeometry(0.32, 10, 8).translate(1.28, 13.3, 3.22),
    ],
    false,
  )!;
  const noseMat = new MeshBasicMaterial({ color: 0xff2b40, toneMapped: false });
  const noseMesh = new Mesh(noseGeo, noseMat);
  noseMesh.frustumCulled = false;

  const haloGeo = new SphereGeometry(6.4, 16, 12).translate(0, 4.5, 2.2);
  const haloMat = createVolumetricHaloMaterial({
    coreColor: 0xfff2c2,
    outerColor: 0xffa63d,
    intensity: 0.36,
    corePower: 4.8,
    outerPower: 2.1,
  });
  const haloMesh = new Mesh(haloGeo, haloMat);
  haloMesh.frustumCulled = false;

  craft.add(bodyMesh, noseMesh, haloMesh);
  craft.scale.setScalar(1.65);
  group.add(craft);

  // 썰매 뒤로 길게 흐르는 황금빛 GLSL 리본 궤적
  const ribbonPositions = new Float32Array(TRAIL_SAMPLES * 2 * 3);
  const ribbonUvs = new Float32Array(TRAIL_SAMPLES * 2 * 2);
  const ribbonIndices: number[] = [];
  for (let i = 0; i < TRAIL_SAMPLES; i += 1) {
    const v = i / (TRAIL_SAMPLES - 1);
    ribbonUvs[i * 4] = 0;
    ribbonUvs[i * 4 + 1] = v;
    ribbonUvs[i * 4 + 2] = 1;
    ribbonUvs[i * 4 + 3] = v;
    if (i < TRAIL_SAMPLES - 1) {
      const a = i * 2;
      ribbonIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const ribbonGeo = new BufferGeometry();
  const ribbonPosAttr = new Float32BufferAttribute(ribbonPositions, 3);
  ribbonPosAttr.setUsage(DynamicDrawUsage);
  ribbonGeo.setAttribute("position", ribbonPosAttr);
  ribbonGeo.setAttribute("uv", new Float32BufferAttribute(ribbonUvs, 2));
  ribbonGeo.setIndex(ribbonIndices);

  const ribbonMat = createTrackTrailMaterial({
    headColor: 0xfff4c4,
    tailColor: 0xffa634,
    intensity: 0.92,
  });
  const ribbonMesh = new Mesh(ribbonGeo, ribbonMat);
  ribbonMesh.frustumCulled = false;
  group.add(ribbonMesh);

  // 반짝이며 흩날리고 지붕 쪽으로 사르르 떨어지는 황금 별가루·빛방울 파티클(Points GLSL)
  const dustPositions = new Float32Array(STARDUST_COUNT * 3);
  const dustSeeds = new Float32Array(STARDUST_COUNT);
  const dustSizes = new Float32Array(STARDUST_COUNT);
  const dustOffsets = Array.from({ length: STARDUST_COUNT }, (_, i) => {
    const u = (i + 0.5) / STARDUST_COUNT;
    const isFallingDrop = i % 4 === 0;
    dustSeeds[i] = u;
    dustSizes[i] = isFallingDrop ? 13.5 + ((i * 29) % 100) / 14 : 8.0 + ((i * 37) % 100) / 10;
    const spread = 2.0 + u * 12.5;
    return {
      u,
      ox: Math.sin(i * 12.9898) * spread,
      oy: Math.cos(i * 78.233) * spread,
      oz: isFallingDrop ? -u * u * 34.0 - 2.0 : Math.sin(i * 43.123) * (1.4 + u * 5.2) - u * 5.6,
    };
  });
  const dustGeo = new BufferGeometry();
  const dustPosAttr = new Float32BufferAttribute(dustPositions, 3);
  dustPosAttr.setUsage(DynamicDrawUsage);
  dustGeo.setAttribute("position", dustPosAttr);
  dustGeo.setAttribute("aSeed", new Float32BufferAttribute(dustSeeds, 1));
  dustGeo.setAttribute("aSize", new Float32BufferAttribute(dustSizes, 1));

  const dustMat = createStardustPointsMaterial();
  const dustPoints = new Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  group.add(dustPoints);

  const samplePos = (t: number, out: Vector3) => {
    const a = route.phase + t * route.speed;
    // 부드러운 타원 + 8자 파동으로 하늘을 우아하게 가로지른다.
    const x = Math.cos(a) * route.radiusX;
    const y = Math.sin(a) * route.radiusY + Math.sin(a * 2) * (route.radiusY * 0.22);
    const z = route.baseAltitude + Math.sin(a * 2.0 + 0.8) * 14;
    return out.set(x, y, z);
  };

  const pCur = new Vector3();
  const pNext = new Vector3();
  const tangent = new Vector3();
  const side = new Vector3();
  const up = new Vector3(0, 0, 1);

  return {
    group,
    update(camera, timeSec) {
      samplePos(timeSec, pCur);
      samplePos(timeSec + 0.08, pNext);
      tangent.subVectors(pNext, pCur).normalize();
      craft.position.copy(pCur);
      // +Y가 진행 방향이 되도록 Z축 회전과 상승·하강 피치를 맞춘다.
      const heading = Math.atan2(tangent.y, tangent.x) - Math.PI / 2;
      const pitch = Math.asin(Math.max(-0.5, Math.min(0.5, tangent.z)));
      craft.rotation.set(pitch, 0, heading, "ZXY");

      // 리본 궤적(최근 15.5초 구간으로 길고 우아한 황금빛 항적) 갱신
      const trailSeconds = 15.5;
      for (let i = 0; i < TRAIL_SAMPLES; i += 1) {
        const u = i / (TRAIL_SAMPLES - 1);
        const ts = timeSec - u * trailSeconds;
        samplePos(ts, pCur);
        samplePos(ts + 0.06, pNext);
        tangent.subVectors(pNext, pCur).normalize();
        side.crossVectors(tangent, up).normalize();
        const halfW = 3.0 + u * 7.8;
        const base = i * 6;
        ribbonPositions[base] = pCur.x - side.x * halfW;
        ribbonPositions[base + 1] = pCur.y - side.y * halfW;
        ribbonPositions[base + 2] = pCur.z + 1.8 - u * 2.5;
        ribbonPositions[base + 3] = pCur.x + side.x * halfW;
        ribbonPositions[base + 4] = pCur.y + side.y * halfW;
        ribbonPositions[base + 5] = pCur.z + 1.8 - u * 2.5;
      }
      ribbonPosAttr.needsUpdate = true;

      // 별가루 파티클 위치 갱신
      for (let i = 0; i < STARDUST_COUNT; i += 1) {
        const d = dustOffsets[i];
        samplePos(timeSec - d.u * trailSeconds, pCur);
        const drift = Math.sin(timeSec * 1.4 + i) * 0.8;
        dustPositions[i * 3] = pCur.x + d.ox + drift;
        dustPositions[i * 3 + 1] = pCur.y + d.oy - drift * 0.5;
        dustPositions[i * 3 + 2] = pCur.z + 1.8 + d.oz;
      }
      dustPosAttr.needsUpdate = true;

      updateGlowMaterialUniforms(haloMat, camera, timeSec);
      updateGlowMaterialUniforms(ribbonMat, camera, timeSec);
      updateGlowMaterialUniforms(dustMat, camera, timeSec);
    },
    dispose() {
      bodyGeo.dispose();
      bodyMat.dispose();
      noseGeo.dispose();
      noseMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      ribbonGeo.dispose();
      ribbonMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
    },
  };
}
