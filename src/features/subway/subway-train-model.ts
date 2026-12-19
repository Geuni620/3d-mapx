import { Group, Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { createSubwayTrainMaterials } from "./subway-train-materials";
import { TUNNEL_BODY_TINT } from "./track-position";
import { createCabNose, createDoorLamps, createSideSkin } from "./subway-train-shell";
import { createCarBody, createPantograph, createRunningGear } from "./subway-train-equipment";
import { createRudolphCarGroup, createRudolphTrainResources } from "../christmas/rudolph-train-decor";

export interface CreateSubwayTrainModelOptions {
  lineColor: string;
  bodyColor?: string;
  carCount: number;
  onTextureLoad?: () => void;
}

export interface SubwayTrainModel {
  root: Group;
  cars: Group[];
  setUnderground(car: Object3D, underground: boolean): void;
  setChristmas(car: Object3D, enabled: boolean): void;
  dispose: () => void;
}

const MAIN_FORMATION = ["Tc", "M", "M'", "T", "M'", "T1", "T", "M", "M'", "Tc"];
export const LINE_2_MAIN_CAR_COUNT = MAIN_FORMATION.length;

let cabVertices: [number, number, number][] | undefined;
/** 본선 선두차는 GLB와 달리 차체 밖에 연결기가 있다. 정차면에는 렌더러와 같은 꼭짓점을 쓴다. */
export function getLine2CabVertices() {
  if (cabVertices) return cabVertices;
  const points = new Map<string, [number, number, number]>();
  for (const geometry of [createCarBody(true, false), createCabNose(false), createSideSkin(true),
    createDoorLamps(true), createRunningGear()]) {
    const positions = geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i++) {
      const point: [number, number, number] = [positions.getX(i), positions.getY(i), positions.getZ(i)];
      points.set(point.join(","), point);
    }
    geometry.dispose();
  }
  cabVertices = [...points.values()];
  return cabVertices;
}

const controlsByCar = new WeakMap<Object3D, { leaves: Mesh; lamps: Mesh }>();

export function applyTrainDoors(
  car: Object3D,
  open: number,
  light: number | boolean,
  side: "left" | "right",
  closing = false,
) {
  let controls = controlsByCar.get(car);
  if (!controls) {
    const leaves = car.getObjectByName("train-door-window-skin");
    const lamps = car.getObjectByName("train-door-lamps");
    if (!(leaves instanceof Mesh) || !(lamps instanceof Mesh)) return;
    controls = { leaves, lamps };
    controlsByCar.set(car, controls);
  }
  const leafWeights = controls.leaves.morphTargetInfluences!;
  const lampWeights = controls.lamps.morphTargetInfluences!;
  // 후미 운전실은 차체만 반대로 조립하므로 같은 승강장을 향하려면 로컬 좌우를 바꾼다.
  const index = (side === "right") !== Boolean(car.userData.reversedCab) ? 0 : 1;
  leafWeights[index] = Math.max(0, Math.min(1, open));
  leafWeights[1 - index] = 0;
  const colorChannel = index + (closing ? 2 : 0);
  const intensity = Math.max(0, Math.min(1, Number(light)));
  lampWeights.fill(0);
  lampWeights[colorChannel] = intensity;
  controls.lamps.visible = intensity > 0;
}

function carType(count: number, index: number) {
  if (count === MAIN_FORMATION.length) return MAIN_FORMATION[index];
  if (index === 0 || index === count - 1) return "Tc";
  if (count === 6) return ["M", "M'", "T", "M'"][index - 1];
  return count === 4 ? "M'" : "M";
}

export function createSubwayTrainModel({
  lineColor,
  bodyColor,
  carCount,
  onTextureLoad,
}: CreateSubwayTrainModelOptions): SubwayTrainModel {
  const materials = createSubwayTrainMaterials(lineColor, bodyColor, onTextureLoad);
  // 터널에 들어간 차량은 지상 불투명 차체와 즉시 구분되도록 쿨톤 반투명 투시 재질을 쓴다.
  const tunnelBody = materials.body.clone();
  const tunnelSkin = materials.skin.clone();
  tunnelBody.color.set(TUNNEL_BODY_TINT).multiply(materials.body.color);
  tunnelBody.transparent = true;
  tunnelBody.opacity = 0.72;
  tunnelSkin.color.set(TUNNEL_BODY_TINT);
  tunnelSkin.transparent = true;
  tunnelSkin.opacity = 0.76;
  const geometries = new Map<string, BufferGeometry>();
  const rudolphResources = createRudolphTrainResources();
  function part(name: string, key: string, build: () => BufferGeometry, material: Material) {
    const geometry = geometries.get(key) ?? build();
    geometries.set(key, geometry);
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    return mesh;
  }

  const root = new Group();
  root.name = "subway-train";
  const cars = Array.from({ length: carCount }, (_, index) => {
    const type = carType(carCount, index);
    const cab = type === "Tc",
      tail = cab && index > 0;
    const car = new Group(),
      shell = new Group();
    car.name = `train-car-${index + 1}`;
    car.userData.carType = type;
    car.userData.reversedCab = tail;
    if (tail) shell.rotation.z = Math.PI;
    const powered = type.startsWith("M");
    shell.add(
      part(
        "train-car-body",
        `body-${cab}-${powered}`,
        () => createCarBody(cab, powered),
        materials.body,
      ),
    );
    shell.add(
      part("train-door-window-skin", `side-${cab}`, () => createSideSkin(cab), materials.skin),
    );
    const lamps = part(
      "train-door-lamps",
      `lamps-${cab}`,
      () => createDoorLamps(cab),
      materials.doorLight,
    );
    lamps.visible = false;
    shell.add(lamps);
    if (cab) {
      shell.add(
        part(
          tail ? "train-tail-lights" : "train-headlights",
          tail ? "tail" : "head",
          () => createCabNose(tail),
          materials.skin,
        ),
      );
    }
    if (type === "M'")
      shell.add(part("train-pantograph", "pantograph", createPantograph, materials.body));
    shell.add(createRudolphCarGroup(cab, rudolphResources, cab && !tail));
    car.add(shell, part("train-bogie", "bogies", createRunningGear, materials.body));
    return car;
  });
  root.add(...cars);
  return {
    root,
    cars,
    setUnderground(car, underground) {
      if (Boolean(car.userData.underground) === underground) return;
      car.userData.underground = underground;
      car.traverse(child => {
        if (!(child instanceof Mesh)) return;
        if (child.material === materials.body || child.material === tunnelBody)
          child.material = underground ? tunnelBody : materials.body;
        if (child.material === materials.skin || child.material === tunnelSkin)
          child.material = underground ? tunnelSkin : materials.skin;
      });
    },
    setChristmas(car, enabled) {
      if (Boolean(car.userData.christmas) === enabled) return;
      car.userData.christmas = enabled;
      const decor = car.getObjectByName("christmas-train-decor");
      if (decor) decor.visible = enabled;
    },
    dispose() {
      tunnelBody.dispose();
      tunnelSkin.dispose();
      geometries.forEach((geometry) => geometry.dispose());
      rudolphResources.dispose();
      materials.dispose();
      root.clear();
    },
  };
}
