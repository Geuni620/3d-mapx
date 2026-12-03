import { Mesh, Texture, type Material, type Object3D } from "three";

export const JAYANG_ID = "osm-node-6048955206";
export const JAYANG_PHOTO_ID = 189425143;
export const JAYANG_ANCHOR: [number, number] = [127.06672, 37.53155];
export const JAYANG_BEARING = 19.7937829573;

export function jayangCamera(detail: boolean, mobile: boolean) {
  return detail
    ? { center: [127.06665, 37.53100] as [number, number], zoom: mobile ? 19.0 : 19.62, bearing: -111, pitch: 73 }
    : { center: JAYANG_ANCHOR, zoom: mobile ? 17.18 : 18.02, bearing: -45, pitch: 58 };
}

export function loadStationExterior(file = "jayang-exterior.glb") {
  return loadSceneAsset(`/station-models/${file}`);
}

export async function loadSceneAsset(url:string) {
  const {GLTFLoader}=await import("three/examples/jsm/loaders/GLTFLoader.js");
  const { scene } = await new GLTFLoader().loadAsync(url);
  const materials = new Set<Material>(), textures = new Set<Texture>();
  scene.traverse(object => {
    if (!(object instanceof Mesh)) return;
    // 반투명 차양이나 창을 불투명한 깊이로 그리면 내부 전체가 판처럼 어두워진다.
    object.castShadow = [object.material].flat().some(material=>!material.transparent);
    object.receiveShadow = true;
    for (const material of [object.material].flat()) {
      materials.add(material);
      if (material.map instanceof Texture) textures.add(material.map);
    }
  });
  function dispose() {
    scene.traverse((object: Object3D) => { if (object instanceof Mesh) object.geometry.dispose(); });
    for (const material of materials) material.dispose();
    for (const texture of textures) {
      texture.dispose();
      const bitmap = texture.source.data;
      if (typeof ImageBitmap !== "undefined" && bitmap instanceof ImageBitmap) bitmap.close();
    }
  }
  return { scene, dispose };
}

export const loadJayangExterior = () => loadStationExterior();
