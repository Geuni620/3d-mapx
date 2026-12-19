import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Camera,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  createIceRinkMaterial,
  createPlazaLightPoolMaterial,
  createTwinkleLightsMaterial,
  createVolumetricHaloMaterial,
  updateGlowMaterialUniforms,
} from "./christmas-glow-shaders";

export interface ChristmasTreePlacement {
  id: string;
  name: string;
  longitude: number;
  latitude: number;
  heightMeters: number;
  glowRadiusMeters: number;
  withRink?: boolean;
}

/**
 * 서울광장·잠실 메인 광장(트리+아이스링크)과 도심 주요 겨울 빛 거점(을지로·청계·광화문·명동·건대입구) 배치.
 * 시야 곳곳에 계층적인 따뜻한 크리스마스 빛 거점을 두어 밤 도시 밀도를 높인다.
 */
export const CHRISTMAS_TREE_PLACEMENTS: readonly ChristmasTreePlacement[] = [
  {
    id: "seoul-plaza-tree",
    name: "서울광장 크리스마스 트리",
    longitude: 126.97797,
    latitude: 37.56568,
    heightMeters: 26,
    glowRadiusMeters: 68,
    withRink: true,
  },
  {
    id: "euljiro-plaza-tree",
    name: "을지로입구 일루미네이션 트리",
    longitude: 126.98185,
    latitude: 37.56555,
    heightMeters: 17,
    glowRadiusMeters: 44,
    withRink: false,
  },
  {
    id: "cheonggye-plaza-tree",
    name: "청계광장 크리스마스 트리",
    longitude: 126.97772,
    latitude: 37.56908,
    heightMeters: 18,
    glowRadiusMeters: 48,
    withRink: false,
  },
  {
    id: "gwanghwamun-plaza-tree",
    name: "광화문광장 윈터 트리",
    longitude: 126.97685,
    latitude: 37.5718,
    heightMeters: 20,
    glowRadiusMeters: 52,
    withRink: false,
  },
  {
    id: "myeongdong-plaza-tree",
    name: "명동 신세계 광장 트리",
    longitude: 126.98115,
    latitude: 37.56085,
    heightMeters: 16,
    glowRadiusMeters: 42,
    withRink: false,
  },
  {
    id: "konkuk-plaza-tree",
    name: "건대입구 스타시티 광장 트리",
    longitude: 127.0715,
    latitude: 37.5396,
    heightMeters: 17,
    glowRadiusMeters: 46,
    withRink: false,
  },
  {
    id: "jamsil-plaza-tree",
    name: "잠실 석촌호수·롯데월드타워 트리",
    longitude: 127.10275,
    latitude: 37.51105,
    heightMeters: 26,
    glowRadiusMeters: 68,
    withRink: true,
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

export interface ChristmasTreeModel {
  group: Group;
  update: (camera: Camera, timeSec: number, snowProgress: number) => void;
  dispose: () => void;
}

/**
 * Z-up 로컬 좌표계(단위: 미터)로 광장을 따뜻하게 밝히는 대형 3D 크리스마스 트리를 생성한다.
 * - 다단 설관 전나무 잎층(눈이 쌓일수록 잎 끝 설관이 밝아짐)
 * - 이중 나선 황금 스트링 라이트 & 오너먼트 & 3D 별 장식
 * - 광장 지면과 주변을 따뜻하게 비추는 다층 가산 황금빛 확산 광원
 */
export function createChristmasTreeModel(
  heightMeters: number,
  glowRadiusMeters: number,
  withRink = true,
): ChristmasTreeModel {
  const group = new Group();
  group.name = "christmas-tree-landmark";

  const scale = heightMeters / 24;
  const s = (v: number) => v * scale;

  const bodyPieces: BufferGeometry[] = [];
  const snowPieces: BufferGeometry[] = [];
  const lightPieces: BufferGeometry[] = [];
  const starPieces: BufferGeometry[] = [];

  // 1. 광장 원형 아이스링크(빙판) + 목재·눈 펜스 + 페스툰 가로등 기둥 + 크리스마스 마켓 부스(메인 광장 전용)
  const rinkRx = s(22.5);
  const rinkRy = s(17.5);
  const iceRinkGeo = withRink ? new CircleGeometry(1, 56) : null;
  if (iceRinkGeo) {
    iceRinkGeo.scale(rinkRx, rinkRy, 1);
    iceRinkGeo.translate(0, 0, 0.34);
  }

  if (withRink) {
    // 아이스링크 외곽 목재·눈 펜스 링 + 16개 따뜻한 가로등 기둥과 전구 줄
    const postCount = 16;
    const postTops: Vector3[] = [];
    for (let i = 0; i < postCount; i += 1) {
      const a0 = (i / postCount) * Math.PI * 2;
      const a1 = ((i + 1) / postCount) * Math.PI * 2;
      const x0 = Math.cos(a0) * (rinkRx + s(0.55));
      const y0 = Math.sin(a0) * (rinkRy + s(0.55));
      const x1 = Math.cos(a1) * (rinkRx + s(0.55));
      const y1 = Math.sin(a1) * (rinkRy + s(0.55));
      const midX = (x0 + x1) / 2;
      const midY = (y0 + y1) / 2;
      const segLen = Math.hypot(x1 - x0, y1 - y0);
      const segAngle = Math.atan2(y1 - y0, x1 - x0);

      // 빙판 테두리 펜스 벽체 + 위 눈 덮임
      const wall = new BoxGeometry(segLen + s(0.15), s(0.42), s(1.15));
      wall.rotateZ(segAngle);
      wall.translate(midX, midY, s(0.58));
      bodyPieces.push(paintGeometry(wall, 0x5c3c28));

      const wallSnow = new BoxGeometry(segLen + s(0.18), s(0.48), s(0.22));
      wallSnow.rotateZ(segAngle);
      wallSnow.translate(midX, midY, s(1.22));
      snowPieces.push(paintGeometry(wallSnow, 0xeef6ff));

      // 가로등 기둥 + 상단 따뜻한 램프 볼
      const postH = s(4.2);
      const post = new CylinderGeometry(s(0.12), s(0.16), postH, 6);
      post.rotateX(Math.PI / 2);
      post.translate(x0, y0, postH / 2);
      bodyPieces.push(paintGeometry(post, 0x2c333c));

      const topPt = new Vector3(x0, y0, postH + s(0.1));
      postTops.push(topPt);
      lightPieces.push(paintGeometry(new SphereGeometry(s(0.32), 7, 6).translate(topPt.x, topPt.y, topPt.z), 0xffe49a));
    }

    // 가로등 기둥 사이로 처지며 이어지는 페스툰 스트링 라이트 아치
    for (let i = 0; i < postCount; i += 1) {
      const p0 = postTops[i];
      const p1 = postTops[(i + 1) % postCount];
      const mid = new Vector3((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2 - s(0.65));
      const curve = new CatmullRomCurve3([p0, mid, p1]);
      lightPieces.push(paintGeometry(new TubeGeometry(curve, 10, s(0.055), 5, false), 0xffd274));
      for (const u of [0.25, 0.5, 0.75]) {
        const bp = curve.getPoint(u);
        lightPieces.push(
          paintGeometry(
            new SphereGeometry(s(0.15), 6, 5).translate(bp.x, bp.y, bp.z - s(0.08)),
            u === 0.5 ? 0xfff3cf : 0xffbe5c,
          ),
        );
      }
    }

    // 광장 바깥쪽 4곳에 아늑한 목재 겨울 마켓 부스(눈 덮인 박공지붕 + 따뜻한 창불)
    const boothAngles = [0.65, 2.35, 3.85, 5.45];
    for (const angle of boothAngles) {
      const bx = Math.cos(angle) * (rinkRx + s(5.2));
      const by = Math.sin(angle) * (rinkRy + s(4.8));
      const facing = angle + Math.PI / 2;
      const placeBooth = (geo: BufferGeometry) => {
        geo.rotateZ(facing);
        geo.translate(bx, by, 0);
        return geo;
      };
      bodyPieces.push(
        paintGeometry(placeBooth(new BoxGeometry(s(4.6), s(3.1), s(2.8)).translate(0, 0, s(1.4))), 0x6b3e26),
        paintGeometry(placeBooth(new BoxGeometry(s(5.0), s(3.5), s(0.4)).translate(0, 0, s(2.95))), 0x8f2432),
      );
      snowPieces.push(
        paintGeometry(placeBooth(new BoxGeometry(s(5.05), s(3.55), s(0.28)).translate(0, 0, s(3.25))), 0xeef6ff),
      );
      // 부스 전면 따뜻한 조명 창과 처마 전구
      lightPieces.push(
        paintGeometry(placeBooth(new BoxGeometry(s(3.2), s(0.16), s(1.15)).translate(0, -s(1.55), s(1.65))), 0xffd57e),
        paintGeometry(placeBooth(new BoxGeometry(s(3.2), s(0.16), s(1.15)).translate(0, s(1.55), s(1.65))), 0xffd57e),
      );
    }
  } else {
    // 보조 도심 광장 트리는 8개의 아담한 가로등 링으로 주변을 따뜻하게 감싼다.
    const postCount = 8;
    const ringR = s(9.5);
    for (let i = 0; i < postCount; i += 1) {
      const a = (i / postCount) * Math.PI * 2;
      const lx = Math.cos(a) * ringR;
      const ly = Math.sin(a) * ringR;
      const postH = s(3.8);
      const post = new CylinderGeometry(s(0.11), s(0.14), postH, 6);
      post.rotateX(Math.PI / 2);
      post.translate(lx, ly, postH / 2);
      bodyPieces.push(paintGeometry(post, 0x2c333c));
      lightPieces.push(paintGeometry(new SphereGeometry(s(0.32), 7, 6).translate(lx, ly, postH + s(0.12)), 0xffe49a));
    }
  }

  // 1-B. 트리 중앙 원형 단상과 나무 기둥
  const plinth = new CylinderGeometry(s(5.4), s(5.9), s(0.75), 24);
  plinth.rotateX(Math.PI / 2);
  plinth.translate(0, 0, s(0.375));
  bodyPieces.push(paintGeometry(plinth, 0x3b332d));

  const plinthRim = new TorusGeometry(s(5.45), s(0.18), 8, 28);
  plinthRim.translate(0, 0, s(0.75));
  bodyPieces.push(paintGeometry(plinthRim, 0xd4ad5a));

  const snowRing = new CircleGeometry(s(5.25), 24);
  snowRing.translate(0, 0, s(0.77));
  snowPieces.push(paintGeometry(snowRing, 0xe8f2ff));

  const trunk = new CylinderGeometry(s(0.65), s(0.92), s(3.2), 10);
  trunk.rotateX(Math.PI / 2);
  trunk.translate(0, 0, s(2.1));
  bodyPieces.push(paintGeometry(trunk, 0x4e3222));

  // 단상 위 트리 아래 선물 상자 8개
  const giftHexes = [0xb31e34, 0x16663d, 0xf0e0c4, 0xd49d35];
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2 + 0.25;
    const dist = s(2.85 + (i % 2) * 0.95);
    const gx = Math.cos(angle) * dist;
    const gy = Math.sin(angle) * dist;
    const w = s(1.15 + (i % 3) * 0.2);
    const h = s(0.95 + (i % 2) * 0.28);
    const gz = s(0.78) + h / 2;
    const box = new BoxGeometry(w, w * 0.92, h);
    box.rotateZ(angle + 0.35);
    box.translate(gx, gy, gz);
    bodyPieces.push(paintGeometry(box, giftHexes[i % giftHexes.length]));

    const rib = new BoxGeometry(w + s(0.06), s(0.16), h + s(0.06));
    rib.rotateZ(angle + 0.35);
    rib.translate(gx, gy, gz);
    bodyPieces.push(paintGeometry(rib, 0xffd76a));
  }

  // 2. 7단 전나무 잎층 + 각 층 끝단 설관 링 + 오너먼트
  const tierCount = 7;
  const pinePalette = [0x0f492a, 0x135430, 0x175f37, 0x1a683c];
  const baublePalette = [0xe0253f, 0xffd25a, 0xfaf0dc, 0xff7c43];

  for (let t = 0; t < tierCount; t += 1) {
    const frac = t / (tierCount - 1);
    const bottomZ = s(2.4 + frac * 15.8);
    const tierH = s(4.8 - frac * 1.45);
    const radius = s(5.65 * (1 - frac * 0.78) + 0.55);

    const cone = new ConeGeometry(radius, tierH, 12);
    cone.rotateX(Math.PI / 2);
    cone.rotateZ(t * 0.28);
    cone.translate(0, 0, bottomZ + tierH / 2);
    bodyPieces.push(paintGeometry(cone, pinePalette[t % pinePalette.length]));

    // 잎층 외곽에 얹히는 눈 덮임 링(적설 진행률에 따라 투명도·밝기 상승)
    const snowCap = new ConeGeometry(radius * 0.96, tierH * 0.36, 12);
    snowCap.rotateX(Math.PI / 2);
    snowCap.rotateZ(t * 0.28 + 0.14);
    snowCap.translate(0, 0, bottomZ + tierH * 0.76);
    snowPieces.push(paintGeometry(snowCap, 0xeaf4ff));

    // 층별 장식 오너먼트 볼
    const baubles = Math.max(5, 13 - t);
    for (let b = 0; b < baubles; b += 1) {
      const a = (b / baubles) * Math.PI * 2 + t * 0.55;
      const r = radius * 0.86;
      const bz = bottomZ + tierH * 0.22;
      bodyPieces.push(
        paintGeometry(
          new SphereGeometry(s(0.24 - frac * 0.06), 7, 6).translate(Math.cos(a) * r, Math.sin(a) * r, bz),
          baublePalette[(b + t) % baublePalette.length],
        ),
      );
    }
  }

  // 3. 트리를 감싸며 올라가는 이중 나선 황금빛 전구 가랜드
  for (const offset of [0, Math.PI]) {
    const spiralPts: Vector3[] = [];
    const steps = 42;
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const angle = offset + u * Math.PI * 2 * 4.2;
      const z = s(2.7 + u * 18.6);
      const r = s(5.6 * (1 - u * 0.88) + 0.32);
      const pt = new Vector3(Math.cos(angle) * r, Math.sin(angle) * r, z);
      spiralPts.push(pt);
      if (i % 2 === 0) {
        const bulbHex = i % 6 === 0 ? 0xff7058 : i % 4 === 0 ? 0xfff5d4 : 0xffd76a;
        lightPieces.push(paintGeometry(new SphereGeometry(s(0.19), 7, 6).translate(pt.x, pt.y, pt.z), bulbHex));
      }
    }
    const ribbon = new TubeGeometry(new CatmullRomCurve3(spiralPts), 64, s(0.065), 5, false);
    lightPieces.push(paintGeometry(ribbon, 0xffd978));
  }

  // 4. 꼭대기 황금 입체 별(3D 스타버스트) + 후광
  const starZ = s(22.4);
  const starA = new OctahedronGeometry(s(1.35), 0);
  starA.scale(1, 0.38, 1.35);
  starA.translate(0, 0, starZ);
  const starB = new OctahedronGeometry(s(1.35), 0);
  starB.scale(0.38, 1, 1.35);
  starB.translate(0, 0, starZ);
  const starC = new OctahedronGeometry(s(1.15), 0);
  starC.scale(1.25, 1.25, 0.38);
  starC.translate(0, 0, starZ);
  starPieces.push(
    paintGeometry(starA, 0xfff0a8),
    paintGeometry(starB, 0xffe074),
    paintGeometry(starC, 0xfff8d6),
  );

  const bodyGeo = mergePainted(bodyPieces);
  const snowGeo = mergePainted(snowPieces);
  const lightsGeo = mergePainted(lightPieces);
  const starGeo = mergePainted(starPieces);

  // 지면 광장을 동심원 띠 없이 밝히는 가우시안 GLSL 광원 디스크 + 볼류메트릭 대기·별 후광
  const plazaGlowGeo = new CircleGeometry(glowRadiusMeters, 64).translate(0, 0, 0.24);
  const auraGeo = new SphereGeometry(s(12.2), 20, 16);
  auraGeo.scale(1, 1, 1.32);
  auraGeo.translate(0, 0, s(12.2));
  const starHaloGeo = new SphereGeometry(s(4.6), 18, 14).translate(0, 0, starZ);

  const iceRinkMat = withRink ? createIceRinkMaterial() : null;
  const bodyMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.16,
    emissive: new Color(0x3a260c),
    emissiveIntensity: 0.5,
  });
  const snowMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.04,
    emissive: new Color(0x6c88a8),
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.35,
  });
  const lightsMat = createTwinkleLightsMaterial();
  const starMat = new MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
  });
  const plazaGlowMat = createPlazaLightPoolMaterial({
    innerColor: 0xfff5d6,
    midColor: 0xffbc58,
    outerColor: 0xd46a1f,
    intensity: 0.68,
  });
  const auraMat = createVolumetricHaloMaterial({
    coreColor: 0xffe4a3,
    outerColor: 0xff9b3d,
    intensity: 0.14,
    corePower: 3.8,
    outerPower: 2.1,
  });
  const starHaloMat = createVolumetricHaloMaterial({
    coreColor: 0xfff9de,
    outerColor: 0xffbc4c,
    intensity: 0.62,
    corePower: 5.5,
    outerPower: 2.3,
  });

  // 빙판 위를 부드럽게 미끄러지는 스케이터(메인 광장 아이스링크 전용)
  const skaterCount = withRink ? 16 : 0;
  const skaterGeo = withRink ? new CylinderGeometry(s(0.24), s(0.36), s(1.45), 7) : null;
  if (skaterGeo) {
    skaterGeo.rotateX(Math.PI / 2);
    skaterGeo.translate(0, 0, s(1.1));
  }
  const skaterMat = withRink
    ? new MeshBasicMaterial({
        color: 0xffe9b5,
        toneMapped: false,
      })
    : null;
  const skaterSpecs = Array.from({ length: skaterCount }, (_, i) => ({
    lane: 0.44 + ((i * 23) % 100) / 220,
    phase: (i / skaterCount) * Math.PI * 2,
    speed: 0.17 + (i % 4) * 0.045,
    wobble: 0.03 + (i % 3) * 0.015,
  }));
  const skaters =
    skaterGeo && skaterMat
      ? skaterSpecs.map(() => {
          const mesh = new Mesh(skaterGeo, skaterMat);
          mesh.frustumCulled = false;
          group.add(mesh);
          return mesh;
        })
      : [];

  const meshes = [
    new Mesh(plazaGlowGeo, plazaGlowMat),
    ...(iceRinkGeo && iceRinkMat ? [new Mesh(iceRinkGeo, iceRinkMat)] : []),
    new Mesh(auraGeo, auraMat),
    new Mesh(bodyGeo, bodyMat),
    new Mesh(snowGeo, snowMat),
    new Mesh(lightsGeo, lightsMat),
    new Mesh(starGeo, starMat),
    new Mesh(starHaloGeo, starHaloMat),
  ];
  for (const mesh of meshes) {
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  return {
    group,
    update(camera, timeSec, snowProgress) {
      // 눈이 쌓일수록 트리 위 설관과 빙판 서리·광장 반사광이 함께 살아난다.
      snowMat.opacity = 0.25 + snowProgress * 0.72;
      updateGlowMaterialUniforms(plazaGlowMat, camera, timeSec, snowProgress);
      if (iceRinkMat) updateGlowMaterialUniforms(iceRinkMat, camera, timeSec, snowProgress);
      updateGlowMaterialUniforms(auraMat, camera, timeSec);
      updateGlowMaterialUniforms(starHaloMat, camera, timeSec);
      updateGlowMaterialUniforms(lightsMat, camera, timeSec);

      for (let i = 0; i < skaters.length; i += 1) {
        const spec = skaterSpecs[i];
        const angle = spec.phase + timeSec * spec.speed;
        const lane = spec.lane + Math.sin(timeSec * 1.4 + spec.phase) * spec.wobble;
        skaters[i].position.set(Math.cos(angle) * rinkRx * lane, Math.sin(angle) * rinkRy * lane, 0);
      }
    },
    dispose() {
      for (const geo of [bodyGeo, snowGeo, lightsGeo, starGeo, plazaGlowGeo, auraGeo, starHaloGeo]) {
        geo.dispose();
      }
      iceRinkGeo?.dispose();
      skaterGeo?.dispose();
      for (const mat of [bodyMat, snowMat, lightsMat, starMat, plazaGlowMat, auraMat, starHaloMat]) {
        mat.dispose();
      }
      iceRinkMat?.dispose();
      skaterMat?.dispose();
    },
  };
}
