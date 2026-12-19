import {
  AnimationMixer,
  DetachedBindMode,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  SkinnedMesh,
  type AnimationAction,
  type AnimationClip,
  type Bone,
  type Object3D,
} from "three";
import { clone as cloneSkinnedScene } from "three/addons/utils/SkeletonUtils.js";
import { createGltfLoader } from "../../app/gltf-loader";
import { ROOF } from "../subway/subway-train-shell";

const BLENDER_SANTA_GLB_URL = "/christmas/santa-claus.glb";
const CLIP_CYCLE = ["wave", "spin", "groove", "manse"] as const;
const CLIP_SLOT_SEC = 2.0;

// 2호선 전동차 폭(2.96m) 위에서 아이소메트릭 시점 가독성과 비율을 함께 살리는 스케일(키 ~3.1m)
const ROOF_SANTA_SCALE = 1.52;
const ROOF_SANTA_POS = { x: 0.04, y: 1.55, z: ROOF + 0.1 };

interface BlenderSantaTemplate {
  scene: Object3D;
  animations: AnimationClip[];
}

interface MountedBlenderSanta {
  root: Group;
  mixer: AnimationMixer;
  actions: Map<string, AnimationAction>;
  activeClip: string | null;
  updateLocalSkeletons: () => void;
}

let cachedTemplate: BlenderSantaTemplate | null = null;
let loadState: "idle" | "loading" | "ready" | "failed" = "idle";

/**
 * 오프라인 Blender 5.2로 생성한 `public/christmas/santa-claus.glb`를 세션당 1회만 비동기 로드한다.
 * 테스트 환경(jsdom/Node)이나 오프라인 오류 시에는 기존 프로시저럴 산타로 자연스럽게 폴백한다.
 */
function ensureBlenderSantaTemplate(): BlenderSantaTemplate | null {
  if (loadState === "ready") return cachedTemplate;
  if (loadState === "loading" || loadState === "failed") return null;
  if (typeof window === "undefined" || typeof fetch === "undefined") {
    loadState = "failed";
    return null;
  }

  loadState = "loading";
  const loader = createGltfLoader();
  loader.load(
    BLENDER_SANTA_GLB_URL,
    gltf => {
      // MapLibre 커스텀 레이어는 localToMercator.makeScale(1, -1, 1) 반전 투영을 쓰므로
      // glTF 기본 FrontSide 머티리얼이 뒷면 컬링되지 않도록 DoubleSide를 적용한다.
      gltf.scene.traverse(obj => {
        if (!(obj instanceof Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (mat) {
            mat.side = DoubleSide;
            mat.needsUpdate = true;
          }
        }
      });
      cachedTemplate = {
        scene: gltf.scene,
        animations: gltf.animations ?? [],
      };
      loadState = "ready";
    },
    undefined,
    () => {
      loadState = "failed";
    },
  );
  return null;
}

function createMeterSpaceSkeletonUpdater(skinnedMeshes: SkinnedMesh[]): () => void {
  const localMats = new Map<Object3D, Matrix4>();
  const offsetMat = new Matrix4();
  const identityMat = new Matrix4();

  const computeLocalMatrix = (bone: Bone, stopAt: Object3D | null): Matrix4 => {
    const cached = localMats.get(bone);
    if (cached) return cached;
    bone.updateMatrix();
    const mat = new Matrix4();
    const parent = bone.parent;
    if (parent && parent !== stopAt && (parent as Bone).isBone) {
      mat.multiplyMatrices(computeLocalMatrix(parent as Bone, stopAt), bone.matrix);
    } else {
      mat.copy(bone.matrix);
    }
    localMats.set(bone, mat);
    return mat;
  };

  for (const mesh of skinnedMeshes) {
    // MapLibre Mercator 좌표계(car.scale ≈ 3e-8)에서 AttachedBindMode를 쓰면
    // Float32 boneMatrices가 이중 축소·정밀도 손실로 무너지므로, 1m 로컬 공간 DetachedBindMode로 스키닝한다.
    mesh.bindMode = DetachedBindMode;
    mesh.bindMatrix.identity();
    mesh.bindMatrixInverse.identity();
    // Three.js 렌더러가 매 프레임 기본 Skeleton.update()(matrixWorld 기반)로 덮어쓰지 않도록 막는다.
    mesh.skeleton.update = () => {};
  }

  return () => {
    localMats.clear();
    for (const mesh of skinnedMeshes) {
      const { bones, boneInverses, boneMatrices, boneTexture } = mesh.skeleton;
      if (!boneMatrices) continue;
      const armatureRoot = mesh.parent;
      for (let i = 0; i < bones.length; i += 1) {
        const bone = bones[i];
        const boneLocal = bone ? computeLocalMatrix(bone, armatureRoot) : identityMat;
        offsetMat.multiplyMatrices(boneLocal, boneInverses[i]);
        offsetMat.toArray(boneMatrices, i * 16);
      }
      if (boneTexture !== null) {
        boneTexture.needsUpdate = true;
      }
    }
  };
}

function mountBlenderSantaOnCar(car: Object3D, template: BlenderSantaTemplate): MountedBlenderSanta | null {
  const decor = car.getObjectByName("christmas-train-decor");
  if (!decor) return null;

  const wrapper = new Group();
  wrapper.name = "santa-blender-root";
  wrapper.position.set(ROOF_SANTA_POS.x, ROOF_SANTA_POS.y, ROOF_SANTA_POS.z);
  // glTF 표준(+Y 위, +Z 정면)을 2호선 차량 로컬(+Z 위, +Y 진행방향)으로 무왜곡 매핑
  // Three.js 기본 XYZ 순서는 Rx * Ry * Rz 이므로 Rx(π/2) * Ry(π)가 (x,y,z) -> (-x, +z, +y)가 된다.
  wrapper.rotation.set(Math.PI / 2, Math.PI, 0);
  wrapper.scale.setScalar(ROOF_SANTA_SCALE);

  const cloned = cloneSkinnedScene(template.scene);
  const skinnedMeshes: SkinnedMesh[] = [];
  cloned.traverse(obj => {
    // MapLibre 커스텀 레이어 투영 행렬에서 지붕 위 돌출 메시가 잘못 컬링되지 않도록 방지
    obj.frustumCulled = false;
    if (obj instanceof SkinnedMesh) {
      skinnedMeshes.push(obj);
    }
  });

  // 2호선 폭(2.96m) 안쪽에 깔끔하게 들어가도록 독립 소품(랜턴·선물 보따리)을 앞/뒤 종방향으로 재배치
  const lantern = cloned.getObjectByName("Prop_Brass_Lantern");
  if (lantern) lantern.position.set(0.38, 0, 0.56);
  const sack = cloned.getObjectByName("Prop_Gift_Sack");
  if (sack) sack.position.set(-0.98, 0, -0.88);

  wrapper.add(cloned);
  decor.add(wrapper);

  // Blender GLB가 장착되면 중복되는 기존 프로시저럴 산타·보따리·랜턴 파트를 숨기고 눈 레이어·글로우·별가루는 유지
  for (const legacyName of ["santa-dance-root", "santa-legacy-props", "santa-legacy-lantern-core"]) {
    const legacy = decor.getObjectByName(legacyName);
    if (legacy) legacy.visible = false;
  }

  const mixer = new AnimationMixer(cloned);
  const actions = new Map<string, AnimationAction>();
  for (const clip of template.animations) {
    actions.set(clip.name, mixer.clipAction(clip));
  }

  const updateLocalSkeletons = createMeterSpaceSkeletonUpdater(skinnedMeshes);

  const mounted: MountedBlenderSanta = {
    root: wrapper,
    mixer,
    actions,
    activeClip: null,
    updateLocalSkeletons,
  };
  car.userData.blenderRoofSanta = mounted;
  return mounted;
}

/**
 * 선두차에 Blender `.glb` 산타를 지연 장착하고 8초 주기의 4종 NLA 액션(wave → spin → groove → manse)을 구동한다.
 * @returns Blender GLB가 장착되어 구동되었으면 `true`, 아직 로딩 중이거나 폴백 상태면 `false`
 */
export function updateBlenderCarRoofSanta(car: Object3D, timeSec: number, phaseOffset: number): boolean {
  let mounted = car.userData.blenderRoofSanta as MountedBlenderSanta | undefined;
  if (!mounted) {
    const template = ensureBlenderSantaTemplate();
    if (!template) return false;
    mounted = mountBlenderSantaOnCar(car, template) ?? undefined;
    if (!mounted) return false;
  }

  const cycleLen = CLIP_CYCLE.length * CLIP_SLOT_SEC;
  const ct = (((timeSec + phaseOffset * 1.7) % cycleLen) + cycleLen) % cycleLen;
  const slotIdx = Math.floor(ct / CLIP_SLOT_SEC) % CLIP_CYCLE.length;
  const targetClip = CLIP_CYCLE[slotIdx];
  const localTime = ct - slotIdx * CLIP_SLOT_SEC;

  if (mounted.activeClip !== targetClip) {
    if (mounted.activeClip) mounted.actions.get(mounted.activeClip)?.stop();
    const nextAction = mounted.actions.get(targetClip) ?? mounted.actions.values().next().value;
    if (nextAction) nextAction.reset().play();
    mounted.activeClip = targetClip;
  }

  mounted.mixer.setTime(localTime);
  mounted.updateLocalSkeletons();
  return true;
}
