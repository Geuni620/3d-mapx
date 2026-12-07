import { Color, DoubleSide, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial } from "three";
import groundHazeFragmentShader from "./ground-haze.frag.glsl?raw";
import groundHazeVertexShader from "./ground-haze.vert.glsl?raw";

// 기본 지도 건물에도 낮은 대기층이 겹치도록, 공유 깊이 버퍼에서 보이는 공기만 합성한다.
// 카메라 앞의 얇은 단면을 한 번에 그린다. 지면 아래와 지평선 위쪽에서는 밀도가 사라진다.
export function groundHaze(horizon: string, density: number) {
  const uniforms = { haze: { value: new Color(horizon) }, density: { value: density },
    inverseProjection: { value: new Matrix4() }, cameraWorld: { value: new Matrix4() } };
  const material = new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false,
    vertexShader: groundHazeVertexShader,
    fragmentShader: groundHazeFragmentShader,
  });
  material.forceSinglePass = true;
  const mesh = new InstancedMesh(new PlaneGeometry(2,2),material,9);
  mesh.frustumCulled = false; mesh.renderOrder = 100;
  return { mesh, uniforms, dispose() { mesh.dispose(); mesh.geometry.dispose(); material.dispose(); } };
}
