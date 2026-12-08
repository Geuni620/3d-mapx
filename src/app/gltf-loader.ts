import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

// meshopt 압축 GLB를 일관되게 디코딩할 수 있도록 MeshoptDecoder를 연결한 로더를 생성한다.
export function createGltfLoader() {
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
}
