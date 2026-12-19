import {
  BoxGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import type { SantaShaderPalette } from "./santa-studio-shaders";

export type SantaActionMode = "loop" | "wave" | "spin" | "groove" | "manse" | "idle" | "manual";

export interface SantaSculptParams {
  belly: number;
  headScale: number;
  beardScale: number;
  hatTilt: number;
  coatColor: string;
  velvetRim: number;
  sparkle: number;
  showSack: boolean;
  showTrainRoof: boolean;
}

export interface SantaManualPose {
  rightArmPitch: number;
  rightArmWave: number;
  leftArmPitch: number;
  leftArmWave: number;
  bodyYaw: number;
  jumpHeight: number;
}

export interface SantaSculptedRig {
  /** GLB로 내보낼 순수 산타 + 보따리 루트(Y-up 표준 glTF 좌표계, 단위 미터) */
  exportRoot: Group;
  /** 움직임(점프·회전·스텝)이 적용되는 산타 본체 루트 */
  dancerRoot: Group;
  /** 2호선 실제 폭(2.96m) 기준 지붕 프록시 */
  trainRoofProxy: Group;
  applySculpt: (params: SantaSculptParams) => void;
  applyPose: (timeSec: number, mode: SantaActionMode, manual: SantaManualPose) => void;
  dispose: () => void;
}

/** 부드러운 볼륨감의 산타 벨-코트를 LatheGeometry로 조형한다(Y-up). */
function createPlushCoatGeometry(): LatheGeometry {
  const pts = [
    new Vector2(0.01, 0.0),
    new Vector2(0.54, 0.02),
    new Vector2(0.58, 0.16),
    new Vector2(0.56, 0.42),
    new Vector2(0.51, 0.68),
    new Vector2(0.42, 0.92),
    new Vector2(0.28, 1.08),
    new Vector2(0.01, 1.12),
  ];
  return new LatheGeometry(pts, 32);
}

/** 잘록한 입구와 빵빵한 배를 가진 선물 보따리를 LatheGeometry로 조형한다(Y-up). */
function createGiftSackGeometry(): LatheGeometry {
  const pts = [
    new Vector2(0.01, 0.0),
    new Vector2(0.46, 0.05),
    new Vector2(0.58, 0.28),
    new Vector2(0.54, 0.56),
    new Vector2(0.36, 0.78),
    new Vector2(0.16, 0.92),
    new Vector2(0.26, 1.08),
    new Vector2(0.01, 1.05),
  ];
  return new LatheGeometry(pts, 28);
}

/**
 * Y-up 표준 glTF 좌표계(키 약 2.3m)의 조형 3D 산타 캐릭터 리그와
 * 선택적으로 띄울 수 있는 2호선 지붕 프록시를 생성한다.
 */
export function createSantaSculptedRig(palette: SantaShaderPalette): SantaSculptedRig {
  const exportRoot = new Group();
  exportRoot.name = "santa-asset-root";

  const dancerRoot = new Group();
  dancerRoot.name = "santa-dancer";
  exportRoot.add(dancerRoot);

  const ownedGeos: { dispose: () => void }[] = [];
  const ownedMats: { dispose: () => void }[] = [];
  const trackGeo = <T extends { dispose: () => void }>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <T extends { dispose: () => void }>(m: T): T => {
    ownedMats.push(m);
    return m;
  };

  // === 1. 다리 & 둥근 부츠(좌우 독립 관절) ===
  const createLeg = (side: -1 | 1) => {
    const leg = new Group();
    leg.name = side < 0 ? "santa-left-leg" : "santa-right-leg";
    leg.position.set(side * 0.22, 0.56, 0);

    const thigh = new Mesh(trackGeo(new CylinderGeometry(0.145, 0.13, 0.34, 16)), palette.velvetCoat);
    thigh.position.set(0, -0.17, 0);
    const cuff = new Mesh(trackGeo(new TorusGeometry(0.14, 0.048, 12, 20)), palette.fluffyFur);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(0, -0.34, 0);
    const bootShaft = new Mesh(trackGeo(new CylinderGeometry(0.135, 0.145, 0.22, 16)), palette.boots);
    bootShaft.position.set(0, -0.44, 0);
    const bootToe = new Mesh(trackGeo(new SphereGeometry(0.155, 16, 12)), palette.boots);
    bootToe.scale.set(0.95, 0.68, 1.38);
    bootToe.position.set(0, -0.5, 0.08);

    leg.add(thigh, cuff, bootShaft, bootToe);
    return leg;
  };
  const leftLeg = createLeg(-1);
  const rightLeg = createLeg(1);
  dancerRoot.add(leftLeg, rightLeg);

  // === 2. 상체 그룹(통통한 벨 코트 + 털 밑단 + 벨트 + 금버클) ===
  const torsoGroup = new Group();
  torsoGroup.name = "santa-torso";
  torsoGroup.position.set(0, 0.52, 0);
  dancerRoot.add(torsoGroup);

  const bellyGroup = new Group();
  bellyGroup.name = "santa-belly";
  torsoGroup.add(bellyGroup);

  const coat = new Mesh(trackGeo(createPlushCoatGeometry()), palette.velvetCoat);
  const hemFur = new Mesh(trackGeo(new TorusGeometry(0.55, 0.088, 14, 32)), palette.fluffyFur);
  hemFur.rotation.x = Math.PI / 2;
  hemFur.position.set(0, 0.06, 0);

  const lapelFur = new Mesh(trackGeo(new CylinderGeometry(0.065, 0.075, 0.96, 12)), palette.fluffyFur);
  lapelFur.position.set(0, 0.54, 0.48);

  const collarFur = new Mesh(trackGeo(new TorusGeometry(0.28, 0.075, 12, 24)), palette.fluffyFur);
  collarFur.rotation.x = Math.PI / 2;
  collarFur.position.set(0, 1.06, 0);

  const belt = new Mesh(trackGeo(new TorusGeometry(0.545, 0.068, 12, 32)), palette.boots);
  belt.rotation.x = Math.PI / 2;
  belt.position.set(0, 0.44, 0);

  const buckleFrame = new Mesh(trackGeo(new BoxGeometry(0.22, 0.18, 0.07)), palette.gold);
  buckleFrame.position.set(0, 0.44, 0.57);

  bellyGroup.add(coat, hemFur, lapelFur, collarFur, belt, buckleFrame);

  // === 3. 머리 & 표정(풍성한 수염·콧수염·장밋빛 볼·반짝이는 눈·관절 산타 모자) ===
  const headGroup = new Group();
  headGroup.name = "santa-head";
  headGroup.position.set(0, 1.18, 0.02);
  torsoGroup.add(headGroup);

  const skull = new Mesh(trackGeo(new SphereGeometry(0.31, 24, 20)), palette.skin);
  skull.position.set(0, 0.24, 0);
  headGroup.add(skull);

  // 귀여운 둥근 귀 & 장밋빛 볼 & 빨간 코
  const rosyMat = trackMat(new MeshStandardMaterial({ color: "#ee7b74", roughness: 0.45, metalness: 0.02 }));
  const catchlightMat = trackMat(new MeshStandardMaterial({ color: "#ffffff", emissive: "#ffffff", emissiveIntensity: 0.9 }));

  const nose = new Mesh(trackGeo(new SphereGeometry(0.072, 16, 12)), rosyMat);
  nose.scale.set(1.12, 0.92, 1.08);
  nose.position.set(0, 0.23, 0.325);
  headGroup.add(nose);

  for (const s of [-1, 1] as const) {
    const ear = new Mesh(trackGeo(new SphereGeometry(0.075, 12, 10)), palette.skin);
    ear.position.set(s * 0.3, 0.22, -0.02);
    const cheek = new Mesh(trackGeo(new SphereGeometry(0.068, 12, 10)), rosyMat);
    cheek.scale.set(1.15, 0.82, 0.55);
    cheek.position.set(s * 0.165, 0.2, 0.268);
    const eye = new Mesh(trackGeo(new SphereGeometry(0.045, 14, 10)), palette.eyes);
    eye.position.set(s * 0.11, 0.305, 0.275);
    const sparkleDot = new Mesh(trackGeo(new SphereGeometry(0.015, 8, 6)), catchlightMat);
    sparkleDot.position.set(s * 0.098, 0.32, 0.314);
    const brow = new Mesh(trackGeo(new SphereGeometry(0.052, 10, 8)), palette.fluffyFur);
    brow.scale.set(1.5, 0.5, 0.65);
    brow.rotation.z = -s * 0.14;
    brow.position.set(s * 0.115, 0.382, 0.268);
    headGroup.add(ear, cheek, eye, sparkleDot, brow);
  }

  // 풍성한 입체 수염 그룹(볼륨 슬라이더 연동) — 코·볼 아래로 자연스럽게 드리워지도록 배치
  const beardGroup = new Group();
  beardGroup.name = "santa-beard";
  beardGroup.position.set(0, 0.065, 0.13);
  headGroup.add(beardGroup);

  const mainBeard = new Mesh(trackGeo(new SphereGeometry(0.245, 22, 18)), palette.fluffyFur);
  mainBeard.scale.set(1.04, 1.24, 0.82);
  mainBeard.position.set(0, -0.14, 0.06);
  const chinTip = new Mesh(trackGeo(new SphereGeometry(0.145, 16, 14)), palette.fluffyFur);
  chinTip.scale.set(0.95, 1.15, 0.76);
  chinTip.position.set(0, -0.36, 0.075);
  beardGroup.add(mainBeard, chinTip);

  for (const s of [-1, 1] as const) {
    const sideBeard = new Mesh(trackGeo(new SphereGeometry(0.145, 16, 14)), palette.fluffyFur);
    sideBeard.position.set(s * 0.185, -0.02, 0.02);
    const mustache = new Mesh(trackGeo(new SphereGeometry(0.088, 14, 12)), palette.fluffyFur);
    mustache.scale.set(1.38, 0.56, 0.65);
    mustache.rotation.z = -s * 0.24;
    mustache.position.set(s * 0.105, 0.075, 0.155);
    beardGroup.add(sideBeard, mustache);
  }

  // 관절 산타 모자(뒤로 부드럽게 처진 꼬리 + 흔들리는 흰 폼폼)
  const hatGroup = new Group();
  hatGroup.name = "santa-hat";
  hatGroup.position.set(0, 0.45, -0.02);
  headGroup.add(hatGroup);

  const hatBrim = new Mesh(trackGeo(new TorusGeometry(0.31, 0.082, 14, 28)), palette.fluffyFur);
  hatBrim.rotation.x = Math.PI / 2 - 0.14;
  hatGroup.add(hatBrim);

  const hatCurve = new CatmullRomCurve3([
    new Vector3(0, 0.02, 0),
    new Vector3(0.02, 0.36, -0.08),
    new Vector3(0.08, 0.58, -0.32),
    new Vector3(0.14, 0.46, -0.62),
  ]);
  // 아래가 넓고 끝으로 갈수록 가늘어지는 산타 모자 튜브
  const hatBaseCone = new Mesh(trackGeo(new CylinderGeometry(0.14, 0.3, 0.42, 22)), palette.velvetCoat);
  hatBaseCone.position.set(0, 0.2, -0.04);
  hatBaseCone.rotation.x = -0.22;
  const hatTail = new Mesh(trackGeo(new TubeGeometry(hatCurve, 20, 0.115, 12, false)), palette.velvetCoat);
  const pomPom = new Mesh(trackGeo(new SphereGeometry(0.135, 16, 14)), palette.fluffyFur);
  pomPom.position.set(0.15, 0.43, -0.66);
  hatGroup.add(hatBaseCone, hatTail, pomPom);

  // === 4. 양팔(어깨 관절, 부드러운 튜브 소매 + 털 커프스 + 벙어리장갑) ===
  const createArm = (side: -1 | 1) => {
    const arm = new Group();
    arm.name = side < 0 ? "santa-left-arm" : "santa-right-arm";
    arm.position.set(side * 0.43, 0.94, 0.04);

    const armCurve = new CatmullRomCurve3([
      new Vector3(0, 0, 0),
      new Vector3(side * 0.26, 0.18, 0.12),
      new Vector3(side * 0.42, 0.56, 0.18),
    ]);
    const sleeve = new Mesh(trackGeo(new TubeGeometry(armCurve, 16, 0.125, 14, false)), palette.velvetCoat);
    const cuff = new Mesh(trackGeo(new TorusGeometry(0.132, 0.052, 12, 20)), palette.fluffyFur);
    cuff.position.set(side * 0.41, 0.52, 0.18);
    cuff.rotation.x = Math.PI / 2 - 0.25;
    cuff.rotation.y = side * 0.28;

    const mitten = new Mesh(trackGeo(new SphereGeometry(0.16, 16, 14)), palette.velvetCoat);
    mitten.scale.set(0.95, 1.2, 0.85);
    mitten.position.set(side * 0.44, 0.68, 0.2);

    const thumb = new Mesh(trackGeo(new SphereGeometry(0.075, 10, 8)), palette.velvetCoat);
    thumb.position.set(side * 0.31, 0.64, 0.24);

    arm.add(sleeve, cuff, mitten, thumb);
    return arm;
  };
  const leftArm = createArm(-1);
  const rightArm = createArm(1);
  torsoGroup.add(leftArm, rightArm);

  // === 5. 선물 보따리 + 황금 랜턴(선택 토글) ===
  const sackGroup = new Group();
  sackGroup.name = "santa-gift-sack-group";
  sackGroup.position.set(-0.96, 0, -0.46);
  exportRoot.add(sackGroup);

  const sack = new Mesh(trackGeo(createGiftSackGeometry()), palette.darkSack);
  const sackTie = new Mesh(trackGeo(new TorusGeometry(0.18, 0.045, 10, 20)), palette.gold);
  sackTie.rotation.x = Math.PI / 2;
  sackTie.position.set(0, 0.91, 0);

  const greenGiftMat = trackMat(new MeshStandardMaterial({ color: "#17693f", roughness: 0.42 }));
  const creamGiftMat = trackMat(new MeshStandardMaterial({ color: "#f3e5cb", roughness: 0.48 }));
  const g1 = new Mesh(trackGeo(new BoxGeometry(0.42, 0.42, 0.42)), greenGiftMat);
  g1.position.set(0.46, 0.21, 0.34);
  g1.rotation.y = 0.28;
  const g1r = new Mesh(trackGeo(new BoxGeometry(0.44, 0.44, 0.08)), palette.gold);
  g1.add(g1r);
  const g2 = new Mesh(trackGeo(new BoxGeometry(0.36, 0.34, 0.36)), creamGiftMat);
  g2.position.set(-0.34, 0.17, 0.44);
  g2.rotation.y = -0.35;
  const g2r = new Mesh(trackGeo(new BoxGeometry(0.07, 0.36, 0.38)), palette.velvetCoat);
  g2.add(g2r);

  // 보따리 옆 황금 랜턴 + 은은한 볼류메트릭 글로우(산타 장화를 가리지 않도록 바깥쪽에 배치)
  const lanternBody = new Mesh(trackGeo(new CylinderGeometry(0.11, 0.12, 0.28, 12)), palette.gold);
  lanternBody.position.set(-0.22, 0.48, 0.56);
  const lanternCore = new Mesh(
    trackGeo(new SphereGeometry(0.088, 12, 10)),
    trackMat(new MeshStandardMaterial({ color: "#fff6cc", emissive: "#ffd36e", emissiveIntensity: 2.0 })),
  );
  lanternCore.position.set(-0.22, 0.48, 0.56);
  const lanternAura = new Mesh(trackGeo(new SphereGeometry(0.44, 20, 16)), palette.lanternGlow);
  lanternAura.position.set(-0.22, 0.48, 0.56);

  sackGroup.add(sack, sackTie, g1, g2, lanternBody, lanternCore, lanternAura);

  // === 6. 2호선 지붕 프록시 (실제 2호선 전동차 폭 2.96m 기준 스케일 레퍼런스) ===
  const trainRoofProxy = new Group();
  trainRoofProxy.name = "line2-roof-proxy";
  const roofMat = trackMat(new MeshStandardMaterial({ color: "#3b4658", roughness: 0.52, metalness: 0.34 }));
  const hvacMat = trackMat(new MeshStandardMaterial({ color: "#4e5c72", roughness: 0.58, metalness: 0.28 }));
  const stripeMat = trackMat(new MeshStandardMaterial({ color: "#28b45c", roughness: 0.38, metalness: 0.12 }));
  const snowDeckMat = trackMat(new MeshStandardMaterial({ color: "#9eb4cf", roughness: 0.92, metalness: 0.02 }));

  const deck = new Mesh(trackGeo(new BoxGeometry(2.96, 0.36, 6.4)), roofMat);
  deck.position.set(0, -0.22, -0.2);
  const snowBlanket = new Mesh(trackGeo(new BoxGeometry(2.82, 0.06, 6.2)), snowDeckMat);
  snowBlanket.position.set(0, -0.02, -0.2);
  const hvacRear = new Mesh(trackGeo(new BoxGeometry(1.75, 0.24, 1.35)), hvacMat);
  hvacRear.position.set(0, 0.1, -2.15);
  const leftStripe = new Mesh(trackGeo(new BoxGeometry(0.08, 0.16, 6.4)), stripeMat);
  leftStripe.position.set(-1.49, -0.26, -0.2);
  const rightStripe = new Mesh(trackGeo(new BoxGeometry(0.08, 0.16, 6.4)), stripeMat);
  rightStripe.position.set(1.49, -0.26, -0.2);
  trainRoofProxy.add(deck, snowBlanket, hvacRear, leftStripe, rightStripe);

  return {
    exportRoot,
    dancerRoot,
    trainRoofProxy,
    applySculpt(params) {
      bellyGroup.scale.set(params.belly, 1, params.belly);
      headGroup.scale.setScalar(params.headScale);
      beardGroup.scale.setScalar(params.beardScale);
      hatGroup.rotation.x = -0.1 + params.hatTilt;
      sackGroup.visible = params.showSack;
      trainRoofProxy.visible = params.showTrainRoof;
    },
    applyPose(timeSec, mode, manual) {
      let posX = 0;
      let posY = 0;
      let rotX = 0;
      let rotY = 0;
      let rotZ = 0;
      let torsoX = 0;
      let torsoZ = 0;
      let lLegX = 0;
      let rLegX = 0;
      let rArmX = 0;
      let rArmZ = 0;
      let lArmX = 0;
      let lArmZ = 0;
      let headNod = 0;

      if (mode === "manual") {
        posY = manual.jumpHeight;
        rotY = manual.bodyYaw;
        rArmX = manual.rightArmPitch;
        rArmZ = manual.rightArmWave;
        lArmX = manual.leftArmPitch;
        lArmZ = manual.leftArmWave;
      } else if (mode === "idle") {
        const breath = Math.sin(timeSec * 2.4);
        posY = breath * 0.02;
        headNod = breath * 0.05;
        rArmZ = -0.38 + breath * 0.06;
        lArmZ = 0.38 - breath * 0.06;
      } else {
        const ct =
          mode === "loop"
            ? ((timeSec % 8.0) + 8.0) % 8.0
            : mode === "wave"
              ? ((timeSec % 2.2) + 2.2) % 2.2
              : mode === "spin"
                ? 2.2 + (((timeSec % 1.6) + 1.6) % 1.6)
                : mode === "groove"
                  ? 3.8 + (((timeSec % 2.2) + 2.2) % 2.2)
                  : 6.0 + (((timeSec % 2.0) + 2.0) % 2.0);
        const beat = timeSec * 7.2;

        if (ct < 2.2) {
          // ① 정면 손 흔들기 인사
          const wave = Math.sin(beat * 1.45);
          posX = Math.sin(beat * 0.5) * 0.14;
          posY = Math.abs(Math.sin(beat)) * 0.18;
          rotZ = Math.sin(beat * 0.5) * 0.12;
          rotY = Math.sin(beat * 0.5) * 0.18;
          headNod = Math.cos(beat) * 0.08;
          lLegX = Math.max(0, Math.sin(beat * 0.5)) * 0.32;
          rLegX = Math.max(0, -Math.sin(beat * 0.5)) * 0.32;
          rArmX = 0.25 + Math.cos(beat) * 0.16;
          rArmZ = -0.1 + wave * 0.62;
          lArmX = 0.12;
          lArmZ = 0.48 - wave * 0.22;
        } else if (ct < 3.8) {
          // ② 공중 360° 뱅글 점프
          const u = (ct - 2.2) / 1.6;
          const ease = -(Math.cos(Math.PI * u) - 1) / 2;
          const arc = Math.sin(Math.PI * u);
          posY = arc * 0.85;
          rotY = ease * Math.PI * 2;
          rotX = arc * 0.12;
          lLegX = arc * 0.58;
          rLegX = -arc * 0.42;
          rArmZ = -0.68 - Math.sin(u * Math.PI * 4) * 0.12;
          lArmZ = 0.68 + Math.sin(u * Math.PI * 4) * 0.12;
        } else if (ct < 6.0) {
          // ③ 덩실덩실 어깨춤 + 탭댄스 킥
          const g = (ct - 3.8) * 6.0;
          const sway = Math.sin(g);
          posX = sway * 0.34;
          posY = Math.abs(Math.sin(g * 2)) * 0.36;
          rotZ = -sway * 0.24;
          rotY = sway * 0.38;
          torsoZ = -sway * 0.14;
          headNod = Math.cos(g * 2) * 0.12;
          lLegX = Math.max(0, sway) * 0.78;
          rLegX = Math.max(0, -sway) * 0.78;
          rArmX = 0.24 + sway * 0.45;
          rArmZ = -0.25 + Math.cos(g * 2) * 0.48;
          lArmX = 0.24 - sway * 0.45;
          lArmZ = 0.25 - Math.cos(g * 2) * 0.48;
        } else {
          // ④ 양손 만세 점프 환호
          const u = (ct - 6.0) / 2.0;
          const doubleJump = Math.abs(Math.sin(u * Math.PI * 2));
          posY = doubleJump * 0.72;
          posX = Math.sin(u * Math.PI * 2) * 0.16;
          rotY =
            u > 0.5
              ? -((Math.cos(Math.PI * ((u - 0.5) * 2)) - 1) / 2) * Math.PI * 2
              : Math.sin(u * Math.PI * 4) * 0.18;
          lLegX = doubleJump * 0.46;
          rLegX = doubleJump * 0.46;
          rArmX = 0.28;
          rArmZ = 0.12 + Math.sin(beat * 2.0) * 0.36;
          lArmX = 0.28;
          lArmZ = -0.12 - Math.sin(beat * 2.0) * 0.36;
        }
      }

      dancerRoot.position.set(posX, posY, 0);
      dancerRoot.rotation.set(rotX, rotY, rotZ);
      torsoGroup.rotation.set(torsoX, 0, torsoZ);
      headGroup.rotation.x = headNod;
      leftLeg.rotation.x = -lLegX;
      rightLeg.rotation.x = -rLegX;
      rightArm.rotation.set(rArmX, 0, rArmZ);
      leftArm.rotation.set(lArmX, 0, lArmZ);
    },
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    },
  };
}
