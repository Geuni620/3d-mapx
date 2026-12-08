import {
  Camera, DepthTexture, DoubleSide, Matrix4, Mesh, MeshDepthMaterial, PlaneGeometry, Scene,
  ShaderMaterial, Vector2, WebGLRenderTarget, type WebGLRenderer,
} from "three";
import contactShadowsFragmentShader from "./contact-shadows.frag.glsl?raw";
import contactShadowsVertexShader from "./contact-shadows.vert.glsl?raw";

// 지도와 깊이 버퍼를 공유하므로 전체 화면 색을 교체하지 않고, 보이는 표면에만 근거리 차폐를 합성한다.
export function createContactShadows() {
  const depth = new DepthTexture(1,1);
  const target = new WebGLRenderTarget(1,1,{ depthTexture: depth });
  const depthMaterial = new MeshDepthMaterial({ side: DoubleSide });
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { depths: { value: depth }, inverseProjection: { value: new Matrix4() },
      size: { value: new Vector2() }, focalLength: { value: 1 } },
    vertexShader: contactShadowsVertexShader,
    fragmentShader: contactShadowsFragmentShader,
  });
  const quad = new Mesh(new PlaneGeometry(2,2),material), screen = new Scene(), screenCamera = new Camera();
  quad.frustumCulled = false; screen.add(quad);
  return {
    draw(renderer: WebGLRenderer, scene: Scene, camera: Camera, width: number, height: number) {
      const w = Math.max(1, Math.round(width*0.5)), h = Math.max(1, Math.round(height*0.5));
      target.setSize(w,h);
      const layers = camera.layers.mask;
      const previousTarget = renderer.getRenderTarget();
      try {
        camera.layers.set(1);
        scene.overrideMaterial = depthMaterial;
        renderer.shadowMap.autoUpdate = false;
        renderer.setRenderTarget(target);
        renderer.clear();
        renderer.render(scene,camera);
      } finally {
        scene.overrideMaterial = null;
        camera.layers.mask = layers;
        renderer.shadowMap.autoUpdate = true;
        renderer.setRenderTarget(previousTarget);
        renderer.setViewport(0,0,width,height);
      }
      material.uniforms.size.value.set(w,h);
      const projection = camera.projectionMatrix.elements;
      material.uniforms.focalLength.value = Math.abs(projection[5]/projection[11])*h*0.5;
      material.uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
      renderer.render(screen,screenCamera);
    },
    dispose() { target.dispose(); depthMaterial.dispose(); quad.geometry.dispose(); material.dispose(); },
  };
}
