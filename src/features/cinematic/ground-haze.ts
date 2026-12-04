import { Color, DoubleSide, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial } from "three";

// 기본 지도 건물에도 낮은 대기층이 겹치도록, 공유 깊이 버퍼에서 보이는 공기만 합성한다.
// 카메라 앞의 얇은 단면을 한 번에 그린다. 지면 아래와 지평선 위쪽에서는 밀도가 사라진다.
export function groundHaze(horizon: string, density: number) {
  const uniforms = { haze: { value: new Color(horizon) }, density: { value: density },
    inverseProjection: { value: new Matrix4() }, cameraWorld: { value: new Matrix4() } };
  const material = new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false,
    vertexShader: `uniform mat4 inverseProjection, cameraWorld;
      varying float altitude;
      varying float travel;
      void main() {
        float slice = 8.0-float(gl_InstanceID);
        travel = 85.0*pow(1.5,slice);
        vec4 ray = inverseProjection*vec4(position.xy,-1.0,1.0);
        vec3 point = ray.xyz*(travel/-ray.z);
        altitude = (cameraWorld*vec4(point,1.0)).y;
        gl_Position = projectionMatrix*vec4(point,1.0);
      }`,
    fragmentShader: `uniform vec3 haze;
      uniform float density;
      varying float altitude, travel;
      void main() {
        float air = smoothstep(-1.0,3.0,altitude)*exp(-max(0.0,altitude)/85.0);
        float alpha = air*(1.0-exp(-travel*0.33*density));
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(haze,alpha);
        #include <colorspace_fragment>
      }`,
  });
  material.forceSinglePass = true;
  const mesh = new InstancedMesh(new PlaneGeometry(2,2),material,9);
  mesh.frustumCulled = false; mesh.renderOrder = 100;
  return { mesh, uniforms, dispose() { mesh.dispose(); mesh.geometry.dispose(); material.dispose(); } };
}
