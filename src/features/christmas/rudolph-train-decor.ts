import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Camera,
  type Scene,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BODY_HALF, ROOF } from "../subway/subway-train-shell";
import { updateBlenderCarRoofSanta } from "./blender-santa-roof-asset";
import {
  createRailLightPoolMaterial,
  createRoofSparklesMaterial,
  createTwinkleLightsMaterial,
  createVolumetricBeamMaterial,
  createVolumetricHaloMaterial,
  updateGlowMaterialUniforms,
} from "./christmas-glow-shaders";

// 차량 로컬 좌표계: +Y = 진행 방향(선두), +Z = 위(높이), ±X = 좌/우
const NOSE_Y = BODY_HALF + 0.34;
const NOSE_Z = 1.88;
const INITIAL_INSTANCES = 64;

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

function addBranch(pieces: BufferGeometry[], points: [number, number, number][], radius: number, hex: number) {
  const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
  const tube = new TubeGeometry(curve, 14, radius, 7, false);
  pieces.push(paintGeometry(tube, hex));
  const tip = points[points.length - 1];
  pieces.push(paintGeometry(new SphereGeometry(radius * 1.05, 7, 6).translate(...tip), hex));
}

/** 선두·후미 운전실용 루돌프 장식(황금 사슴뿔·귀·전면 크리스마스 리스) 형상 */
function createRudolphCabBodyGeometry(): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  const goldHex = 0xf6c967;
  const earOuterHex = 0x8a5436;
  const earInnerHex = 0xe8c7a1;
  const pineHex = 0x165e36;
  const bowHex = 0xd92338;

  // 좌우 대칭 황금빛 사슴뿔 (운전실 지붕에서 위·바깥·앞으로 우아하게 뻗음)
  for (const s of [-1, 1] as const) {
    // 메인 뿔대
    addBranch(
      pieces,
      [
        [s * 0.78, 7.6, ROOF - 0.04],
        [s * 1.15, 7.75, ROOF + 0.85],
        [s * 1.65, 8.05, ROOF + 1.65],
        [s * 2.15, 8.35, ROOF + 2.38],
      ],
      0.115,
      goldHex,
    );
    // 첫 번째 앞가지
    addBranch(
      pieces,
      [
        [s * 1.12, 7.75, ROOF + 0.82],
        [s * 1.18, 8.35, ROOF + 1.32],
        [s * 1.12, 8.85, ROOF + 1.72],
      ],
      0.085,
      goldHex,
    );
    // 두 번째 위가지
    addBranch(
      pieces,
      [
        [s * 1.56, 7.98, ROOF + 1.52],
        [s * 1.48, 8.15, ROOF + 2.18],
        [s * 1.42, 8.32, ROOF + 2.66],
      ],
      0.082,
      goldHex,
    );
    // 세 번째 뒤·바깥가지
    addBranch(
      pieces,
      [
        [s * 1.88, 8.18, ROOF + 1.98],
        [s * 2.28, 7.95, ROOF + 2.38],
        [s * 2.48, 7.82, ROOF + 2.68],
      ],
      0.072,
      goldHex,
    );

    // 뿔 바깥쪽의 귀여운 루돌프 귀
    const ear = new ConeGeometry(0.24, 0.78, 8);
    ear.rotateZ(-s * 0.92);
    ear.rotateX(-0.18);
    ear.translate(s * 1.24, 7.38, ROOF + 0.2);
    pieces.push(paintGeometry(ear, earOuterHex));

    const innerEar = new ConeGeometry(0.13, 0.52, 7);
    innerEar.rotateZ(-s * 0.92);
    innerEar.rotateX(-0.18);
    innerEar.translate(s * 1.24, 7.46, ROOF + 0.22);
    pieces.push(paintGeometry(innerEar, earInnerHex));
  }

  // 전면 크리스마스 리스 (빨간 코를 둘러싼 소나무 링 + 하단 리본)
  const wreath = new TorusGeometry(0.76, 0.15, 8, 18);
  wreath.rotateX(Math.PI / 2);
  wreath.translate(0, BODY_HALF + 0.12, NOSE_Z);
  pieces.push(paintGeometry(wreath, pineHex));

  // 리스 위 작은 금빛 열매 6개
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    pieces.push(
      paintGeometry(
        new SphereGeometry(0.08, 6, 6).translate(
          Math.cos(a) * 0.76,
          BODY_HALF + 0.25,
          NOSE_Z + Math.sin(a) * 0.76,
        ),
        0xffe07d,
      ),
    );
  }

  // 리스 아래 빨간 리본
  pieces.push(
    paintGeometry(new BoxGeometry(0.54, 0.18, 0.28).translate(0, BODY_HALF + 0.22, NOSE_Z - 0.76), bowHex),
    paintGeometry(new BoxGeometry(0.16, 0.14, 0.42).translate(-0.14, BODY_HALF + 0.21, NOSE_Z - 1.02), bowHex),
    paintGeometry(new BoxGeometry(0.16, 0.14, 0.42).translate(0.14, BODY_HALF + 0.21, NOSE_Z - 1.02), bowHex),
  );

  // 뿔 뒤 운전실 지붕에 살짝 기울여 얹은 산타 모자(화이트 털테 + 버건디 모자 + 흰 폼폼)
  const hatBaseY = 6.2;
  const hatBaseZ = ROOF + 0.12;
  const brim = new TorusGeometry(0.76, 0.18, 8, 16);
  brim.rotateY(0.12);
  brim.translate(0.06, hatBaseY, hatBaseZ);
  pieces.push(paintGeometry(brim, 0xf7f5f0));

  const hatCone = new ConeGeometry(0.74, 1.55, 12);
  hatCone.rotateX(Math.PI / 2 - 0.22);
  hatCone.rotateY(0.18);
  hatCone.translate(0.18, hatBaseY - 0.16, hatBaseZ + 0.72);
  pieces.push(paintGeometry(hatCone, 0xc81d32));

  // 뒤쪽으로 살짝 꺾인 모자 끝과 흰 폼폼
  addBranch(
    pieces,
    [
      [0.26, hatBaseY - 0.34, hatBaseZ + 1.38],
      [0.44, hatBaseY - 0.88, hatBaseZ + 1.44],
      [0.54, hatBaseY - 1.34, hatBaseZ + 1.12],
    ],
    0.16,
    0xc81d32,
  );
  pieces.push(
    paintGeometry(new SphereGeometry(0.26, 9, 8).translate(0.56, hatBaseY - 1.42, hatBaseZ + 1.02), 0xffffff),
  );

  return mergePainted(pieces);
}

/** 선두차 전면에서 붉게 빛나는 루돌프 코 */
function createRudolphNoseGeometry(): BufferGeometry {
  return new SphereGeometry(0.42, 16, 12).translate(0, NOSE_Y, NOSE_Z);
}

/** 빨간 코를 감싸는 경계 없는 볼류메트릭 가우시안 후광 구체 */
function createRudolphNoseHaloGeometry(): BufferGeometry {
  return new SphereGeometry(1.85, 20, 16).translate(0, NOSE_Y, NOSE_Z);
}

/** 코에서 전방 선로(+Y)로 은은하게 확산되는 볼류메트릭 헤드라이트 원뿔(uv.y: 0=코, 1=선단) */
function createRudolphNoseBeamGeometry(): BufferGeometry {
  // CylinderGeometry는 기본 축이 +Y이며 bottom(uv.y=0) -> top(uv.y=1)로 UV가 이어진다.
  const beam = new CylinderGeometry(3.15, 0.26, 9.2, 24, 8, true);
  beam.rotateX(-0.08);
  beam.translate(0, NOSE_Y + 4.55, NOSE_Z - 0.36);
  return beam;
}

/** 전방 선로 바닥을 따뜻하게 물들이는 타원형 가우시안 반사광 평면(XY 평면, +Y 전방) */
function createRudolphRailPoolGeometry(): BufferGeometry {
  return new PlaneGeometry(6.2, 9.8, 1, 1).translate(0, NOSE_Y + 4.5, 0.46);
}

/** 전 객차 지붕 양쪽 처마를 따라 달리는 따뜻한 샴페인 골드·루비 스트링 라이트(1 draw call) */
function createCarStringLightsGeometry(): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  const countPerSide = 11;
  const palette = [0xffe796, 0xff4b64, 0xfff5d6];
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < countPerSide; i += 1) {
      const y = -8.5 + (i / (countPerSide - 1)) * 16.4;
      const hex = palette[(i + (side > 0 ? 1 : 0)) % palette.length];
      pieces.push(paintGeometry(new SphereGeometry(0.165, 7, 6).translate(side * 1.49, y, ROOF + 0.09), hex));
    }
  }
  return mergePainted(pieces);
}

/** 중간 객차 지붕 위 산타 특급 선물 상자 3종(버건디·에메랄드·크림 + 뚜껑·골드 리본 매듭) */
function createTrailerGiftsGeometry(): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  const ribbonHex = 0xffd766;
  const specs: { y: number; w: number; l: number; h: number; rot: number; hex: number }[] = [
    { y: -4.9, w: 1.48, l: 1.76, h: 0.96, rot: -0.09, hex: 0xa81d31 },
    { y: 0.1, w: 1.28, l: 1.52, h: 0.86, rot: 0.11, hex: 0x16663d },
    { y: 5.1, w: 1.42, l: 1.66, h: 0.92, rot: -0.06, hex: 0xefe1c6 },
  ];

  for (const g of specs) {
    const cz = ROOF + g.h / 2 + 0.02;
    const place = (geo: BufferGeometry) => {
      geo.rotateZ(g.rot);
      geo.translate(0, g.y, 0);
      return geo;
    };
    // 본체 + 살짝 돌출된 상자 뚜껑
    pieces.push(
      paintGeometry(place(new BoxGeometry(g.w, g.l, g.h).translate(0, 0, cz)), g.hex),
      paintGeometry(
        place(new BoxGeometry(g.w + 0.08, g.l + 0.08, 0.18).translate(0, 0, ROOF + g.h - 0.05)),
        g.hex,
      ),
    );
    // 십자 골드 리본 띠
    pieces.push(
      paintGeometry(place(new BoxGeometry(g.w + 0.12, 0.21, g.h + 0.09).translate(0, 0, cz)), ribbonHex),
      paintGeometry(place(new BoxGeometry(0.21, g.l + 0.12, g.h + 0.09).translate(0, 0, cz)), ribbonHex),
    );
    // 상단 양쪽 리본 고리 + 중심 매듭
    const bowZ = ROOF + g.h + 0.18;
    const leftLoop = new TorusGeometry(0.18, 0.055, 6, 12);
    leftLoop.rotateX(Math.PI / 2);
    leftLoop.rotateY(-0.35);
    leftLoop.translate(-0.18, 0, bowZ);
    const rightLoop = new TorusGeometry(0.18, 0.055, 6, 12);
    rightLoop.rotateX(Math.PI / 2);
    rightLoop.rotateY(0.35);
    rightLoop.translate(0.18, 0, bowZ);
    pieces.push(
      paintGeometry(place(leftLoop), ribbonHex),
      paintGeometry(place(rightLoop), ribbonHex),
      paintGeometry(place(new SphereGeometry(0.12, 7, 6).translate(0, 0, bowZ - 0.02)), ribbonHex),
    );
  }
  return mergePainted(pieces);
}

/** 2호선 선두차 지붕 위 소복이 쌓인 눈 레이어(Blender GLB 장착 시에도 유지). */
function createRoofSnowGeometry(): BufferGeometry {
  const snowWhite = 0xe8f3ff;
  const rz = ROOF;
  return mergePainted([
    paintGeometry(new BoxGeometry(2.58, 8.8, 0.12).translate(0, -0.6, rz + 0.06), snowWhite),
    paintGeometry(new BoxGeometry(2.35, 3.2, 0.16).translate(0, 4.4, rz + 0.06), snowWhite),
  ]);
}

/**
 * GLB 로딩 전 폴백용 지붕 선물 보따리·선물 상자·랜턴(Blender `.glb` 장착 시 자동 숨김).
 */
function createRoofSantaBaseGeometry(): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  const sackRed = 0x9e182c;
  const gold = 0xffd764;
  const giftHexes = [0x166b3f, 0xf2e3c6, 0xd89e34, 0xc42038];

  const sy = 1.65;
  const rz = ROOF;

  // 선물 보따리 옆 작은 황금 랜턴
  pieces.push(
    paintGeometry(new CylinderGeometry(0.24, 0.26, 0.48, 8).rotateX(Math.PI / 2).translate(-0.92, sy - 0.95, rz + 2.22), gold),
  );

  // 산타 바로 뒤에 가득 실린 빨간 선물 보따리 + 흘러넘치는 선물 상자들
  pieces.push(
    paintGeometry(new SphereGeometry(1.18, 12, 10).scale(1.05, 1.28, 0.95).translate(-0.1, sy - 2.35, rz + 1.05), sackRed),
    paintGeometry(new TorusGeometry(0.36, 0.1, 7, 12).translate(-0.22, sy - 1.35, rz + 1.82), gold),
  );
  const sackGifts: [number, number, number, number, number][] = [
    [0.68, sy - 3.35, rz + 0.56, 0.88, 0.24],
    [-0.65, sy - 3.65, rz + 0.52, 0.82, -0.18],
    [0.12, sy - 4.15, rz + 0.62, 0.96, 0.08],
    [0.35, sy - 2.45, rz + 1.92, 0.66, -0.32],
  ];
  sackGifts.forEach(([gx, gy, gz, sz, rot], idx) => {
    const place = (g: BufferGeometry) => g.rotateZ(rot).translate(gx, gy, gz);
    pieces.push(
      paintGeometry(place(new BoxGeometry(sz, sz, sz)), giftHexes[idx % giftHexes.length]),
      paintGeometry(place(new BoxGeometry(sz + 0.08, 0.14, sz + 0.08)), gold),
      paintGeometry(place(new BoxGeometry(0.14, sz + 0.08, sz + 0.08)), gold),
    );
  });

  return mergePainted(pieces);
}

/** 발바닥 원점(0,0,0) 기준의 신난 산타 몸통·얼굴·흰 수염·바람에 젖혀진 모자 */
function createSantaTorsoGeometry(): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  const crimson = 0xd61c32;
  const furWhite = 0xfaf7f2;
  const bootDark = 0x1c1e24;
  const skinTone = 0xf7dac2;
  const gold = 0xffd764;

  // 빨간 산타 코트 몸통 + 흰 털 밑단·앞여밈 + 검은 벨트 & 황금 버클
  const coat = new ConeGeometry(0.88, 1.58, 12);
  coat.rotateX(Math.PI / 2);
  coat.translate(0, 0, 1.66);
  pieces.push(paintGeometry(coat, crimson));

  const coatHem = new TorusGeometry(0.84, 0.14, 7, 16);
  coatHem.translate(0, 0, 0.98);
  pieces.push(paintGeometry(coatHem, furWhite));

  const belt = new TorusGeometry(0.68, 0.1, 7, 16);
  belt.translate(0, 0, 1.54);
  pieces.push(paintGeometry(belt, bootDark));
  pieces.push(paintGeometry(new BoxGeometry(0.3, 0.16, 0.25).translate(0, 0.68, 1.54), gold));
  pieces.push(paintGeometry(new BoxGeometry(0.22, 0.16, 1.25).translate(0, 0.57, 1.6), furWhite));

  // 얼굴 + 풍성한 흰 수염 + 산타 모자
  pieces.push(
    paintGeometry(new SphereGeometry(0.47, 10, 9).translate(0, 0.05, 2.66), skinTone),
    paintGeometry(new SphereGeometry(0.39, 9, 8).scale(1.12, 0.88, 1.2).translate(0, 0.33, 2.38), furWhite),
    paintGeometry(new SphereGeometry(0.22, 8, 7).translate(-0.22, 0.37, 2.52), furWhite),
    paintGeometry(new SphereGeometry(0.22, 8, 7).translate(0.22, 0.37, 2.52), furWhite),
  );

  const hatBrim = new TorusGeometry(0.46, 0.12, 7, 14);
  hatBrim.rotateX(-0.18);
  hatBrim.translate(0, -0.02, 2.98);
  pieces.push(paintGeometry(hatBrim, furWhite));

  const hatCone = new ConeGeometry(0.45, 0.94, 10);
  hatCone.rotateX(Math.PI / 2 - 0.34);
  hatCone.translate(0, -0.18, 3.4);
  pieces.push(paintGeometry(hatCone, crimson));

  addBranch(
    pieces,
    [
      [0, -0.34, 3.74],
      [0.08, -0.78, 3.72],
      [0.14, -1.14, 3.44],
    ],
    0.12,
    crimson,
  );
  pieces.push(paintGeometry(new SphereGeometry(0.21, 8, 7).translate(0.14, -1.2, 3.36), 0xffffff));

  return mergePainted(pieces);
}

/** 스텝을 밟으며 리듬 타는 산타 부츠·다리 한 쪽(고관절 원점 기준) */
function createSantaLegGeometry(): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  pieces.push(
    paintGeometry(new BoxGeometry(0.38, 0.56, 0.56).translate(0, 0.08, -0.58), 0x1c1e24),
    paintGeometry(new CylinderGeometry(0.21, 0.19, 0.58, 8).rotateX(Math.PI / 2).translate(0, 0, -0.14), 0xd61c32),
  );
  return mergePainted(pieces);
}

/**
 * 어깨 원점(0,0,0) 기준으로 위로 높이 들어 흔드는 산타 팔 + 흰 털 소매 + 벙어리장갑.
 * side = +1(오른팔), -1(왼팔)로 양팔이 신나게 춤추며 손을 흔든다.
 */
function createSantaWavingArmGeometry(side: 1 | -1): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  const crimson = 0xd61c32;
  const furWhite = 0xfaf7f2;
  const mittenRed = 0xe8253c;

  addBranch(
    pieces,
    [
      [0, 0, 0],
      [side * 0.44, 0.16, 0.44],
      [side * 0.64, 0.28, 1.12],
    ],
    0.175,
    crimson,
  );
  const cuff = new TorusGeometry(0.19, 0.075, 7, 12);
  cuff.rotateY(side * 0.25);
  cuff.translate(side * 0.62, 0.26, 1.0);
  pieces.push(
    paintGeometry(cuff, furWhite),
    paintGeometry(new SphereGeometry(0.26, 10, 8).scale(1.12, 0.85, 1.25).translate(side * 0.68, 0.3, 1.3), mittenRed),
    paintGeometry(new SphereGeometry(0.12, 7, 6).translate(side * 0.46, 0.36, 1.22), mittenRed),
  );
  return mergePainted(pieces);
}

const SANTA_BASE_POS = { x: 0, y: 1.65, z: ROOF + 0.08 };

interface SantaDanceRig {
  root: Group;
  torso: Mesh;
  rightArm: Mesh;
  leftArm: Mesh;
  leftLeg: Mesh;
  rightLeg: Mesh;
}

/** 산타 랜턴의 빛나는 코어와 볼류메트릭 황금 후광(보따리 옆에 배치해 얼굴·손 흔듦을 살린다) */
function createSantaLanternCoreGeometry(): BufferGeometry {
  return new SphereGeometry(0.24, 10, 8).translate(-0.92, 0.7, ROOF + 2.22);
}

function createSantaLanternHaloGeometry(): BufferGeometry {
  return new SphereGeometry(1.65, 18, 14).translate(0.8, 2.64, ROOF + 0.52);
}

/** 2호선 지붕 위 산타에서 뒤(-Y)로 흩날리는 마법 별가루 파티클 지오메트리 */
function createRoofSparklesGeometry(): BufferGeometry {
  const count = 64;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const spreads = new Float32Array(count);
  const sizes = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const fromLantern = i % 2 === 0;
    positions[i * 3] = fromLantern ? -0.9 : 0.1 + Math.sin(i * 19.3) * 0.65;
    positions[i * 3 + 1] = fromLantern ? 0.65 : -0.6;
    positions[i * 3 + 2] = fromLantern ? ROOF + 2.22 : ROOF + 1.85;
    phases[i] = i / count;
    spreads[i] = 1.2 + ((i * 37) % 100) / 38;
    sizes[i] = 6.5 + ((i * 23) % 100) / 14;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setAttribute("aPhase", new Float32BufferAttribute(phases, 1));
  geo.setAttribute("aSpread", new Float32BufferAttribute(spreads, 1));
  geo.setAttribute("aSize", new Float32BufferAttribute(sizes, 1));
  return geo;
}

const activeGlowMaterials = new Set<ShaderMaterial>();

/** 열차 커스텀 레이어 렌더 직전 활성 루돌프 볼류메트릭 쉐이더의 카메라·시간 유니폼을 일괄 갱신한다. */
export function syncRudolphShaderUniforms(camera: Camera, timeSec: number): void {
  for (const mat of activeGlowMaterials) {
    updateGlowMaterialUniforms(mat, camera, timeSec);
  }
}

/**
 * 풀에서 복제(`clone(true)`)된 실제 선두차 위의 산타 댄스 리그를 찾아 캐시하고,
 * 8초 주기의 4가지 신난 액션(① 손 흔들기 인사 → ② 공중 360° 뱅글 돌기 →
 * ③ 덩실덩실 어깨춤·탭댄스 → ④ 양손 만세 점프)을 매 프레임 매끄럽게 이어서 구동한다.
 */
export function animateCarRoofSanta(car: Object3D, timeSec: number, phaseOffset = 0): void {
  // 오프라인 Blender `.glb` 마스터 에셋이 준비되면 선두차 지붕 위에서 4종 NLA 애니메이션을 우선 구동한다.
  if (updateBlenderCarRoofSanta(car, timeSec, phaseOffset)) return;

  let rig = car.userData.santaDanceRig as SantaDanceRig | null | undefined;
  if (rig === undefined) {
    const root = car.getObjectByName("santa-dance-root") as Group | undefined;
    const torso = car.getObjectByName("santa-torso") as Mesh | undefined;
    const rightArm = car.getObjectByName("santa-right-arm") as Mesh | undefined;
    const leftArm = car.getObjectByName("santa-left-arm") as Mesh | undefined;
    const leftLeg = car.getObjectByName("santa-left-leg") as Mesh | undefined;
    const rightLeg = car.getObjectByName("santa-right-leg") as Mesh | undefined;
    rig = root && torso && rightArm && leftArm && leftLeg && rightLeg
      ? { root, torso, rightArm, leftArm, leftLeg, rightLeg }
      : null;
    car.userData.santaDanceRig = rig;
  }
  if (!rig) return;

  const cycleLen = 8.0;
  const ct = ((timeSec + phaseOffset * 1.7) % cycleLen + cycleLen) % cycleLen;
  const beat = timeSec * 7.4;

  let posX = 0;
  let posZ = 0;
  let rotX = 0;
  let rotY = 0;
  let rotZ = 0;
  let torsoRotX = 0;
  let torsoRotZ = 0;
  let lLegX = 0;
  let rLegX = 0;
  let rArmX = 0;
  let rArmY = 0;
  let lArmX = 0;
  let lArmY = 0;

  if (ct < 2.2) {
    // ① 정면 향해 양손 흔들며 신나게 인사
    const wave = Math.sin(beat * 1.45);
    const hop = Math.abs(Math.sin(beat));
    posX = Math.sin(beat * 0.5) * 0.18;
    posZ = hop * 0.28;
    rotY = Math.sin(beat * 0.5) * 0.16;
    rotZ = Math.sin(beat * 0.5) * 0.24;
    torsoRotX = Math.cos(beat) * 0.1;
    lLegX = Math.max(0, Math.sin(beat * 0.5)) * 0.42;
    rLegX = Math.max(0, -Math.sin(beat * 0.5)) * 0.42;
    rArmX = 0.22 + Math.cos(beat) * 0.24;
    rArmY = wave * 0.92;
    lArmX = 0.12 + Math.sin(beat) * 0.2;
    lArmY = -0.35 - wave * 0.42;
  } else if (ct < 3.8) {
    // ② 공중으로 폴짝 뛰어 360° 뱅글 돌기! (정면 → 옆면 → 뒷모습 → 옆면 → 정면)
    const u = (ct - 2.2) / 1.6;
    const ease = -(Math.cos(Math.PI * u) - 1) / 2;
    const jumpArc = Math.sin(Math.PI * u);
    posZ = jumpArc * 1.2;
    rotZ = ease * Math.PI * 2;
    rotX = Math.sin(Math.PI * u) * 0.16;
    torsoRotX = -jumpArc * 0.14;
    lLegX = jumpArc * 0.72;
    rLegX = -jumpArc * 0.56;
    // 뱅글 돌 때 양팔을 피겨스케이팅처럼 활짝 펼침
    rArmX = 0.12;
    rArmY = 1.05 + Math.sin(u * Math.PI * 4) * 0.14;
    lArmX = 0.12;
    lArmY = -1.05 - Math.sin(u * Math.PI * 4) * 0.14;
  } else if (ct < 6.0) {
    // ③ 덩실덩실 어깨춤 + 번갈아 킥 탭댄스
    const groove = (ct - 3.8) * 6.2;
    const sway = Math.sin(groove);
    const bounce = Math.abs(Math.sin(groove * 2));
    posX = sway * 0.44;
    posZ = bounce * 0.48;
    rotY = sway * 0.32;
    rotZ = sway * 0.52;
    rotX = Math.sin(groove * 2) * 0.14;
    torsoRotX = Math.cos(groove * 2) * 0.16;
    torsoRotZ = sway * 0.24;
    // 양발 크게 번갈아 차며 덩실덩실
    lLegX = Math.max(0, sway) * 0.98;
    rLegX = Math.max(0, -sway) * 0.98;
    // 한 팔 올리고 한 팔 내리는 흥겨운 덩실 팔 동작
    rArmX = 0.25 + sway * 0.55;
    rArmY = 0.35 + Math.cos(groove * 2) * 0.65;
    lArmX = 0.25 - sway * 0.55;
    lArmY = -0.35 - Math.cos(groove * 2) * 0.65;
  } else {
    // ④ 양손 만세 점프 환호 + 마지막 가벼운 반바퀴·제자리 턴
    const u = (ct - 6.0) / 2.0;
    const doubleJump = Math.abs(Math.sin(u * Math.PI * 2));
    posZ = doubleJump * 0.88;
    posX = Math.sin(u * Math.PI * 2) * 0.2;
    rotZ = u > 0.5 ? -((Math.cos(Math.PI * ((u - 0.5) * 2)) - 1) / 2) * Math.PI * 2 : Math.sin(u * Math.PI * 4) * 0.22;
    torsoRotX = -doubleJump * 0.14;
    lLegX = doubleJump * 0.55;
    rLegX = doubleJump * 0.55;
    // 양손 하늘 높이 만세하며 빠르게 흔들기!
    rArmX = 0.32;
    rArmY = 0.25 + Math.sin(beat * 2.1) * 0.48;
    lArmX = 0.32;
    lArmY = -0.25 - Math.sin(beat * 2.1) * 0.48;
  }

  rig.root.position.set(SANTA_BASE_POS.x + posX, SANTA_BASE_POS.y, SANTA_BASE_POS.z + posZ);
  rig.root.rotation.set(rotX, rotY, rotZ);
  rig.torso.rotation.set(torsoRotX, 0, torsoRotZ);
  rig.leftLeg.rotation.x = lLegX;
  rig.rightLeg.rotation.x = rLegX;
  rig.rightArm.rotation.set(rArmX, rArmY, 0);
  rig.leftArm.rotation.set(lArmX, lArmY, 0);
}

export interface RudolphTrainResources {
  cabDecorGeo: BufferGeometry;
  noseGeo: BufferGeometry;
  noseHaloGeo: BufferGeometry;
  noseBeamGeo: BufferGeometry;
  railPoolGeo: BufferGeometry;
  lightsGeo: BufferGeometry;
  giftsGeo: BufferGeometry;
  roofSnowGeo: BufferGeometry;
  roofBaseGeo: BufferGeometry;
  santaTorsoGeo: BufferGeometry;
  santaLegGeo: BufferGeometry;
  santaRightArmGeo: BufferGeometry;
  santaLeftArmGeo: BufferGeometry;
  lanternCoreGeo: BufferGeometry;
  lanternHaloGeo: BufferGeometry;
  roofSparklesGeo: BufferGeometry;
  decorMat: MeshStandardMaterial;
  noseMat: MeshBasicMaterial;
  lanternCoreMat: MeshBasicMaterial;
  noseHaloMat: ShaderMaterial;
  lanternHaloMat: ShaderMaterial;
  roofSparklesMat: ShaderMaterial;
  noseBeamMat: ShaderMaterial;
  railPoolMat: ShaderMaterial;
  lightsMat: ShaderMaterial;
  dispose: () => void;
}

export function createRudolphTrainResources(): RudolphTrainResources {
  const cabDecorGeo = createRudolphCabBodyGeometry();
  const noseGeo = createRudolphNoseGeometry();
  const noseHaloGeo = createRudolphNoseHaloGeometry();
  const noseBeamGeo = createRudolphNoseBeamGeometry();
  const railPoolGeo = createRudolphRailPoolGeometry();
  const lightsGeo = createCarStringLightsGeometry();
  const giftsGeo = createTrailerGiftsGeometry();
  const roofSnowGeo = createRoofSnowGeometry();
  const roofBaseGeo = createRoofSantaBaseGeometry();
  const santaTorsoGeo = createSantaTorsoGeometry();
  const santaLegGeo = createSantaLegGeometry();
  const santaRightArmGeo = createSantaWavingArmGeometry(1);
  const santaLeftArmGeo = createSantaWavingArmGeometry(-1);
  const lanternCoreGeo = createSantaLanternCoreGeometry();
  const lanternHaloGeo = createSantaLanternHaloGeometry();
  const roofSparklesGeo = createRoofSparklesGeometry();

  const decorMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.32,
    emissive: new Color(0x3a2e1f),
    emissiveIntensity: 0.44,
  });
  const noseMat = new MeshBasicMaterial({
    color: 0xff2b3e,
    toneMapped: false,
  });
  const lanternCoreMat = new MeshBasicMaterial({
    color: 0xfff3c4,
    toneMapped: false,
  });
  const noseHaloMat = createVolumetricHaloMaterial({
    coreColor: 0xffd0c0,
    outerColor: 0xff223a,
    intensity: 0.72,
    corePower: 4.4,
    outerPower: 2.1,
  });
  const lanternHaloMat = createVolumetricHaloMaterial({
    coreColor: 0xfff6cf,
    outerColor: 0xffa838,
    intensity: 0.26,
    corePower: 5.0,
    outerPower: 2.2,
  });
  const roofSparklesMat = createRoofSparklesMaterial();
  const noseBeamMat = createVolumetricBeamMaterial({
    coreColor: 0xffb38e,
    outerColor: 0xff243c,
    intensity: 0.56,
  });
  const railPoolMat = createRailLightPoolMaterial({
    coreColor: 0xffba92,
    outerColor: 0xff2842,
    intensity: 0.44,
  });
  const lightsMat = createTwinkleLightsMaterial();
  activeGlowMaterials.add(noseHaloMat);
  activeGlowMaterials.add(lanternHaloMat);
  activeGlowMaterials.add(roofSparklesMat);
  activeGlowMaterials.add(noseBeamMat);
  activeGlowMaterials.add(railPoolMat);
  activeGlowMaterials.add(lightsMat);

  return {
    cabDecorGeo,
    noseGeo,
    noseHaloGeo,
    noseBeamGeo,
    railPoolGeo,
    lightsGeo,
    giftsGeo,
    roofSnowGeo,
    roofBaseGeo,
    santaTorsoGeo,
    santaLegGeo,
    santaRightArmGeo,
    santaLeftArmGeo,
    lanternCoreGeo,
    lanternHaloGeo,
    roofSparklesGeo,
    decorMat,
    noseMat,
    lanternCoreMat,
    noseHaloMat,
    lanternHaloMat,
    roofSparklesMat,
    noseBeamMat,
    railPoolMat,
    lightsMat,
    dispose() {
      activeGlowMaterials.delete(noseHaloMat);
      activeGlowMaterials.delete(lanternHaloMat);
      activeGlowMaterials.delete(roofSparklesMat);
      activeGlowMaterials.delete(noseBeamMat);
      activeGlowMaterials.delete(railPoolMat);
      activeGlowMaterials.delete(lightsMat);
      cabDecorGeo.dispose();
      noseGeo.dispose();
      noseHaloGeo.dispose();
      noseBeamGeo.dispose();
      railPoolGeo.dispose();
      lightsGeo.dispose();
      giftsGeo.dispose();
      roofSnowGeo.dispose();
      roofBaseGeo.dispose();
      santaTorsoGeo.dispose();
      santaLegGeo.dispose();
      santaRightArmGeo.dispose();
      santaLeftArmGeo.dispose();
      lanternCoreGeo.dispose();
      lanternHaloGeo.dispose();
      roofSparklesGeo.dispose();
      decorMat.dispose();
      noseMat.dispose();
      lanternCoreMat.dispose();
      noseHaloMat.dispose();
      lanternHaloMat.dispose();
      roofSparklesMat.dispose();
      noseBeamMat.dispose();
      railPoolMat.dispose();
      lightsMat.dispose();
    },
  };
}

/** 2호선 본선 10량 모델(`subway-train-model.ts`)의 각 차량 shell에 붙이는 루돌프·지붕 산타 장식 그룹 */
export function createRudolphCarGroup(cab: boolean, res: RudolphTrainResources, withRoofSanta = false): Group {
  const group = new Group();
  group.name = "christmas-train-decor";
  group.visible = false;

  const lights = new Mesh(res.lightsGeo, res.lightsMat);
  lights.frustumCulled = false;
  group.add(lights);

  if (cab) {
    const cabDecor = new Mesh(res.cabDecorGeo, res.decorMat);
    const nose = new Mesh(res.noseGeo, res.noseMat);
    const halo = new Mesh(res.noseHaloGeo, res.noseHaloMat);
    const beam = new Mesh(res.noseBeamGeo, res.noseBeamMat);
    const railPool = new Mesh(res.railPoolGeo, res.railPoolMat);
    for (const part of [cabDecor, nose, halo, beam, railPool]) {
      part.frustumCulled = false;
      group.add(part);
    }
    if (withRoofSanta) {
      const roofSnow = new Mesh(res.roofSnowGeo, res.decorMat);
      roofSnow.name = "santa-roof-snow";
      const roofBase = new Mesh(res.roofBaseGeo, res.decorMat);
      roofBase.name = "santa-legacy-props";

      // 지붕 위 신난 댄싱 산타 리그(GLB 로드 전 폴백용; GLB 장착 시 자동 숨김)
      const danceRoot = new Group();
      danceRoot.name = "santa-dance-root";
      danceRoot.position.set(SANTA_BASE_POS.x, SANTA_BASE_POS.y, SANTA_BASE_POS.z);

      const torso = new Mesh(res.santaTorsoGeo, res.decorMat);
      torso.name = "santa-torso";
      const leftLeg = new Mesh(res.santaLegGeo, res.decorMat);
      leftLeg.name = "santa-left-leg";
      leftLeg.position.set(-0.34, 0, 0.92);
      const rightLeg = new Mesh(res.santaLegGeo, res.decorMat);
      rightLeg.name = "santa-right-leg";
      rightLeg.position.set(0.34, 0, 0.92);
      const rightArm = new Mesh(res.santaRightArmGeo, res.decorMat);
      rightArm.name = "santa-right-arm";
      rightArm.position.set(0.46, 0.06, 2.1);
      const leftArm = new Mesh(res.santaLeftArmGeo, res.decorMat);
      leftArm.name = "santa-left-arm";
      leftArm.position.set(-0.46, 0.06, 2.1);

      for (const part of [torso, leftLeg, rightLeg, rightArm, leftArm]) {
        part.frustumCulled = false;
        danceRoot.add(part);
      }

      const lanternCore = new Mesh(res.lanternCoreGeo, res.lanternCoreMat);
      lanternCore.name = "santa-legacy-lantern-core";
      const lanternHalo = new Mesh(res.lanternHaloGeo, res.lanternHaloMat);
      const sparkles = new Points(res.roofSparklesGeo, res.roofSparklesMat);
      for (const part of [roofSnow, roofBase, danceRoot, lanternCore, lanternHalo, sparkles]) {
        part.frustumCulled = false;
        group.add(part);
      }
    }
  } else {
    const gifts = new Mesh(res.giftsGeo, res.decorMat);
    gifts.frustumCulled = false;
    group.add(gifts);
  }
  return group;
}

type DecorMaterial = MeshStandardMaterial | MeshBasicMaterial | ShaderMaterial;

function makeInstanced(geo: BufferGeometry, mat: DecorMaterial, count: number): InstancedMesh {
  const mesh = new InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

export interface RudolphFleetDecor {
  reset: () => void;
  appendCar: (matrix: Matrix4, isCab: boolean) => void;
  dispose: () => void;
}

/** 1·3~8호선 시간표 기반 `InstancedMesh` 열차에 루돌프·산타 장식을 일괄 합성한다. */
export function createRudolphFleetDecor(scene: Scene): RudolphFleetDecor {
  const res = createRudolphTrainResources();
  let cabDecor = makeInstanced(res.cabDecorGeo, res.decorMat, INITIAL_INSTANCES);
  let nose = makeInstanced(res.noseGeo, res.noseMat, INITIAL_INSTANCES);
  let noseHalo = makeInstanced(res.noseHaloGeo, res.noseHaloMat, INITIAL_INSTANCES);
  let noseBeam = makeInstanced(res.noseBeamGeo, res.noseBeamMat, INITIAL_INSTANCES);
  let railPool = makeInstanced(res.railPoolGeo, res.railPoolMat, INITIAL_INSTANCES);
  let lights = makeInstanced(res.lightsGeo, res.lightsMat, INITIAL_INSTANCES * 2);
  let gifts = makeInstanced(res.giftsGeo, res.decorMat, INITIAL_INSTANCES * 2);
  scene.add(cabDecor, nose, noseHalo, noseBeam, railPool, lights, gifts);

  function push(mesh: InstancedMesh, mat: Matrix4): InstancedMesh {
    let target = mesh;
    if (target.count === target.instanceMatrix.count) {
      const larger = makeInstanced(target.geometry, target.material as DecorMaterial, target.count * 2);
      larger.instanceMatrix.array.set(target.instanceMatrix.array);
      larger.count = target.count;
      scene.remove(target);
      target.dispose();
      scene.add(larger);
      target = larger;
    }
    const idx = target.count++;
    target.setMatrixAt(idx, mat);
    target.instanceMatrix.needsUpdate = true;
    return target;
  }

  return {
    reset() {
      cabDecor.count = 0;
      nose.count = 0;
      noseHalo.count = 0;
      noseBeam.count = 0;
      railPool.count = 0;
      lights.count = 0;
      gifts.count = 0;
    },
    appendCar(matrix, isCab) {
      lights = push(lights, matrix);
      if (isCab) {
        cabDecor = push(cabDecor, matrix);
        nose = push(nose, matrix);
        noseHalo = push(noseHalo, matrix);
        noseBeam = push(noseBeam, matrix);
        railPool = push(railPool, matrix);
      } else {
        gifts = push(gifts, matrix);
      }
    },
    dispose() {
      for (const m of [cabDecor, nose, noseHalo, noseBeam, railPool, lights, gifts]) {
        scene.remove(m);
        m.dispose();
      }
      res.dispose();
    },
  };
}
