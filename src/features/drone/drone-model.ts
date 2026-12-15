import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
} from "three";

export interface DroneModelHandle {
  root: Group;
  update(rotorPhase: number, elapsedSeconds: number): void;
  dispose(): void;
}

// 기체 로컬 좌표계: +Y 전방(노즈), +X 우측, +Z 상방.
// 도시 스케일 3인칭 시점에서 기체와 회전 로터가 선명히 읽히도록 약 1m 기준 단위 모델로 만든다.
export function createDroneModel(): DroneModelHandle {
  const root = new Group();
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const rotors: Group[] = [];

  const trackGeometry = <T extends BufferGeometry>(geometry: T) => {
    geometries.push(geometry);
    return geometry;
  };
  const trackMaterial = <T extends Material>(material: T) => {
    materials.push(material);
    return material;
  };

  const chassisMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: "#2b363c",
      emissive: "#0d161a",
      emissiveIntensity: 0.5,
      metalness: 0.4,
      roughness: 0.42,
      side: DoubleSide,
    }),
  );
  const canopyMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: "#f2f8f5",
      emissive: "#263f35",
      emissiveIntensity: 0.45,
      metalness: 0.12,
      roughness: 0.28,
      side: DoubleSide,
    }),
  );
  const accentMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: "#22d389",
      emissive: "#108f5b",
      emissiveIntensity: 0.55,
      metalness: 0.2,
      roughness: 0.35,
      side: DoubleSide,
    }),
  );
  const bladeMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: "#1b2429",
      metalness: 0.25,
      roughness: 0.5,
      side: DoubleSide,
    }),
  );
  const blurDiscMaterial = trackMaterial(
    new MeshBasicMaterial({
      color: "#d9ece4",
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  const frontLedMaterial = trackMaterial(
    new MeshBasicMaterial({ color: "#4dffb5", side: DoubleSide }),
  );
  const rearLedMaterial = trackMaterial(
    new MeshBasicMaterial({ color: "#ff5c66", side: DoubleSide }),
  );
  const beaconMaterial = trackMaterial(
    new MeshBasicMaterial({ color: "#fff5d6", side: DoubleSide }),
  );
  const lensMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: "#0d1a26",
      metalness: 0.85,
      roughness: 0.1,
      side: DoubleSide,
    }),
  );

  // 중앙 본체와 상단 밝은 캐노피(낮/밤 지도 모두에서 실루엣 대비 확보)
  const coreBody = new Mesh(trackGeometry(new BoxGeometry(0.46, 0.82, 0.16)), chassisMaterial);
  const topCanopy = new Mesh(trackGeometry(new BoxGeometry(0.38, 0.68, 0.1)), canopyMaterial);
  topCanopy.position.set(0, 0.03, 0.11);

  const noseStripe = new Mesh(trackGeometry(new BoxGeometry(0.24, 0.14, 0.04)), accentMaterial);
  noseStripe.position.set(0, 0.34, 0.16);

  // 전방 하단 짐벌 카메라
  const gimbalPod = new Mesh(trackGeometry(new SphereGeometry(0.11, 14, 10)), chassisMaterial);
  gimbalPod.position.set(0, 0.42, -0.06);
  const lens = new Mesh(trackGeometry(new CylinderGeometry(0.055, 0.055, 0.06, 12)), lensMaterial);
  lens.position.set(0, 0.5, -0.07);

  // 하부 착륙 스키드 2개
  const skidGeo = trackGeometry(new BoxGeometry(0.045, 0.72, 0.045));
  const strutGeo = trackGeometry(new BoxGeometry(0.035, 0.045, 0.2));
  for (const side of [-1, 1]) {
    const skid = new Mesh(skidGeo, chassisMaterial);
    skid.position.set(side * 0.26, 0, -0.24);
    root.add(skid);

    for (const yOffset of [-0.18, 0.18]) {
      const strut = new Mesh(strutGeo, chassisMaterial);
      strut.position.set(side * 0.22, yOffset, -0.14);
      strut.rotation.y = side * 0.24;
      root.add(strut);
    }
  }

  // 하단 스트로브 비콘
  const beacon = new Mesh(trackGeometry(new SphereGeometry(0.045, 10, 8)), beaconMaterial);
  beacon.position.set(0, -0.16, -0.11);

  root.add(coreBody, topCanopy, noseStripe, gimbalPod, lens, beacon);

  // 4개 암 + 모터 + 회전 로터 + 항법등(전방 초록, 후방 빨강)
  const armGeometry = trackGeometry(new BoxGeometry(0.085, 0.86, 0.065));
  const motorGeometry = trackGeometry(new CylinderGeometry(0.085, 0.095, 0.12, 14));
  motorGeometry.rotateX(Math.PI / 2);
  const guardGeometry = trackGeometry(new TorusGeometry(0.35, 0.018, 6, 24));
  const bladeGeometry = trackGeometry(new BoxGeometry(0.64, 0.065, 0.016));
  const blurDiscGeometry = trackGeometry(new CircleGeometry(0.32, 20));
  const ledGeometry = trackGeometry(new SphereGeometry(0.055, 10, 8));

  const armAngles = [
    { x: 1, y: 1, front: true, spinDir: 1 },
    { x: -1, y: 1, front: true, spinDir: -1 },
    { x: 1, y: -1, front: false, spinDir: -1 },
    { x: -1, y: -1, front: false, spinDir: 1 },
  ] as const;

  for (const spec of armAngles) {
    const arm = new Mesh(armGeometry, chassisMaterial);
    arm.position.set(spec.x * 0.36, spec.y * 0.36, 0.03);
    arm.rotation.z = Math.atan2(-spec.x, spec.y);
    root.add(arm);

    const tipX = spec.x * 0.64;
    const tipY = spec.y * 0.64;

    const motor = new Mesh(motorGeometry, chassisMaterial);
    motor.position.set(tipX, tipY, 0.07);
    root.add(motor);

    const guard = new Mesh(guardGeometry, spec.front ? accentMaterial : chassisMaterial);
    guard.position.set(tipX, tipY, 0.12);
    root.add(guard);

    const led = new Mesh(ledGeometry, spec.front ? frontLedMaterial : rearLedMaterial);
    led.position.set(tipX, tipY, -0.02);
    root.add(led);

    const rotorGroup = new Group();
    rotorGroup.position.set(tipX, tipY, 0.145);
    rotorGroup.userData.spinDir = spec.spinDir;

    const bladeA = new Mesh(bladeGeometry, bladeMaterial);
    const bladeB = new Mesh(bladeGeometry, bladeMaterial);
    bladeB.rotation.z = Math.PI / 2;
    const disc = new Mesh(blurDiscGeometry, blurDiscMaterial);
    rotorGroup.add(bladeA, bladeB, disc);
    root.add(rotorGroup);
    rotors.push(rotorGroup);
  }

  return {
    root,
    update(rotorPhase: number, elapsedSeconds: number) {
      for (const rotor of rotors) {
        const spinDir = Number(rotor.userData.spinDir ?? 1);
        rotor.rotation.z = rotorPhase * spinDir;
      }
      // 1.2초 주기의 짧은 항법 스트로브 점멸
      const pulse = (elapsedSeconds % 1.2) < 0.14;
      beacon.visible = pulse;
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      root.clear();
    },
  };
}
