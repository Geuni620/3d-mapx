import { bridgeCenterline } from "./bridge-alignment";
import cinemaPostFragmentSource from "./cinema-post.frag.glsl?raw";
import copyDepthFragmentShader from "./copy-depth.frag.glsl?raw";
import copyDepthVertexShader from "./copy-depth.vert.glsl?raw";
import {
  AlwaysDepth,
  Color,
  Matrix4,
  type PerspectiveCamera,
  DepthTexture,
  HalfFloatType,
  Mesh,
  MeshBasicMaterial,
  NoBlending,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  WebGLRenderTarget,
  type Material,
  type Scene,
  type WebGLRenderer,
  type Object3D,
} from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

export function createCinemaPost(renderer: WebGLRenderer) {
  const beauty = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: true });
  beauty.depthTexture = new DepthTexture(1, 1, UnsignedIntType);
  beauty.samples = Math.min(4, renderer.capabilities.maxSamples);
  const mask = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: true });
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.48, 0.32, 0.55);
  const black = new MeshBasicMaterial({ color: 0, toneMapped: false });
  const copyDepth = new ShaderMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    depthFunc: AlwaysDepth,
    uniforms: { depthMap: { value: beauty.depthTexture } },
    vertexShader: copyDepthVertexShader,
    fragmentShader: copyDepthFragmentShader,
  });
  const depthQuad = new FullScreenQuad(copyDepth);
  const savedClear = new Color();
  const fx = new ShaderMaterial({
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      beauty: { value: beauty.texture },
      depthMap: { value: beauty.depthTexture },
      glow: { value: bloom.renderTargetsHorizontal[0].texture },
      texel: { value: new Vector2() },
      bloomGain: { value: 0 },
      nearFar: { value: new Vector2(0.35, 60000) },
      ao: { value: 0.42 },
      mapMode: { value: 0 },
      bridgeNodes: { value: bridgeCenterline.map((p) => new Vector2(p.east, p.south)) },
      inverseViewProjection: { value: new Matrix4() },
      cameraWorld: { value: new Matrix4() },
    },
    vertexShader: copyDepthVertexShader,
    fragmentShader: cinemaPostFragmentSource.replaceAll(
      "__BRIDGE_NODE_COUNT__",
      String(bridgeCenterline.length),
    ),
  });
  const quad = new FullScreenQuad(fx);
  let w = 1,
    h = 1;
  let interactive = false;
  return {
    mapCamera(camera: PerspectiveCamera) {
      fx.uniforms.mapMode.value = 1;
      fx.uniforms.inverseViewProjection.value.multiplyMatrices(
        camera.matrixWorld,
        camera.projectionMatrixInverse,
      );
      fx.uniforms.cameraWorld.value.copy(camera.matrixWorld);
    },
    size(width: number, height: number, live: boolean) {
      if (w === width && h === height && live === interactive) return;
      if (live !== interactive) beauty.dispose();
      interactive = live;
      w = width;
      h = height;
      beauty.samples = interactive
        ? 0
        : Math.min(w * h > 6000000 ? 2 : 4, renderer.capabilities.maxSamples);
      beauty.setSize(w, h);
      const bw = Math.max(1, Math.round(w * 0.38)),
        bh = Math.max(1, Math.round(h * 0.38));
      mask.setSize(bw, bh);
      bloom.setSize(bw, bh);
      fx.uniforms.texel.value.set(1 / w, 1 / h);
    },
    render(
      scene: Scene,
      camera: PerspectiveCamera,
      gain: number,
      omit: Object3D[],
      maskMode: (on: boolean) => void,
    ) {
      fx.uniforms.nearFar.value.set(camera.near, camera.far);
      renderer.setRenderTarget(beauty);
      renderer.clear();
      renderer.render(scene, camera);
      if (gain > 0.05) {
        const restored: [Mesh, Material | Material[]][] = [];
        const visibility = omit.map((o) => o.visible);
        const backdrop = scene.background;
        scene.background = interactive ? null : new Color(0);
        const clearMode = renderer.autoClear;
        renderer.getClearColor(savedClear);
        const savedAlpha = renderer.getClearAlpha();
        omit.forEach((o) => {
          o.visible = false;
        });
        maskMode(true);
        try {
          scene.traverseVisible((o) => {
            if (o instanceof Mesh && !o.userData.glow) {
              restored.push([o, o.material]);
              if (interactive) o.visible = false;
              else o.material = black;
            }
          });
          renderer.setRenderTarget(mask);
          renderer.setClearColor(0x000000, 1);
          renderer.clear();
          if (interactive) {
            renderer.autoClear = false;
            depthQuad.render(renderer);
          }
          renderer.render(scene, camera);
          renderer.autoClear = clearMode;
          bloom.render(renderer, mask, mask, 0, false);
        } finally {
          restored.forEach(([o, m]) => {
            o.material = m;
            o.visible = true;
          });
          renderer.autoClear = clearMode;
          omit.forEach((o, i) => {
            o.visible = visibility[i];
          });
          maskMode(false);
          scene.background = backdrop;
          renderer.setClearColor(savedClear, savedAlpha);
        }
      }
      fx.uniforms.bloomGain.value = gain;
      renderer.setRenderTarget(null);
      quad.render(renderer);
    },
    dispose() {
      beauty.dispose();
      mask.dispose();
      bloom.dispose();
      black.dispose();
      copyDepth.dispose();
      depthQuad.dispose();
      fx.dispose();
      quad.dispose();
    },
  };
}
