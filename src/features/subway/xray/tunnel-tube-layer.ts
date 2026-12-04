import type { CustomLayerInterface, Map as MapLibreMap } from "maplibre-gl";
import {
  Camera, Color, CustomBlending, DoubleSide, DstColorFactor, Frustum, Mesh, OneFactor,
  OneMinusSrcAlphaFactor, Scene, ShaderMaterial, Vector3, Vector4, WebGLRenderer, ZeroFactor,
} from "three";
import type { MapTheme } from "../../../app/seoul-daylight";
import { DETAIL_START } from "../line-2-main-simulation";
import { SUBWAY_LINE_COLORS, SUBWAY_LINES, type SubwayLineNumber } from "../subway-constants";
import { SUBWAY_TRAIN_LAYER_ID } from "../subway-layer-ids";
import { createSubwayRoutePaths } from "../subway-paths";
import { createTunnelGeometry, indexTunnelBatches, PORTAL_FADE_METERS, tunnelToMercator, type TunnelBatch } from "./tunnel-tube-geometry";

let network: TunnelBatch[] | undefined;

function glass(line: SubwayLineNumber, theme: MapTheme, opacity: number, eye: Vector3) {
  const light = theme === "light";
  const tint = new Color(SUBWAY_LINE_COLORS[line]).lerp(new Color(light ? "#57a7ad" : "#89cddd"), 0.45).convertLinearToSRGB();
  const material = new ShaderMaterial({
    uniforms: { tint: { value: tint }, opacity: { value: opacity }, eye: { value: eye } },
    vertexShader: `
      attribute vec2 portalDistance;
      varying vec2 portals;
      varying vec3 n, sight;
      uniform vec3 eye;
      void main() {
        n = normal;
        sight = eye - position;
        portals = portalDistance;
        gl_Position = projectionMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 portals;
      varying vec3 n, sight;
      uniform vec3 tint;
      uniform float opacity;
      void main() {
        float rim = pow(1. - min(1., abs(dot(normalize(n), normalize(sight)))), 2.);
        float mouth = smoothstep(0., ${PORTAL_FADE_METERS.toFixed(1)}, min(portals.x, portals.y));
        float a = opacity * (.12 + .73 * rim) * mix(.12, 1., mouth);
        gl_FragColor = vec4(tint * a, a);
      }`,
    // 낮은 투과색을 곱하고 밤은 빛을 더한다. 두 연산 모두 터널 교차·안팎 면의 그리기 순서에 독립적이다.
    side: DoubleSide, transparent: true, depthTest: true, depthWrite: false,
    blending: CustomBlending, blendSrc: light ? DstColorFactor : OneFactor,
    blendDst: light ? OneMinusSrcAlphaFactor : OneFactor,
    blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  });
  material.forceSinglePass = true;
  return material;
}

interface TunnelTubeOptions { id: string; theme: MapTheme; opacity: number }

export function createTunnelTubeLayer({ id, theme, opacity }: TunnelTubeOptions): CustomLayerInterface {
  const camera = new Camera(), scene = new Scene(), frustum = new Frustum();
  const eye = new Vector3(), homogeneousEye = new Vector4();
  const meshes = new Map<TunnelBatch, Mesh>(), materials = new Map<SubwayLineNumber, ShaderMaterial>();
  let map: MapLibreMap | undefined;
  let renderer: WebGLRenderer | undefined;
  return {
    id, type: "custom", renderingMode: "3d",
    onAdd(loadedMap, gl) {
      map = loadedMap;
      renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext });
      renderer.autoClear = false;
      renderer.sortObjects = false;
    },
    render(gl, input) {
      if (!map || !renderer) return;
      if (map.getZoom() < DETAIL_START || opacity <= 0) {
        if (import.meta.env.DEV) map.getCanvas().dataset.tunnelTriangles = "0";
        return;
      }
      network ??= indexTunnelBatches(createSubwayRoutePaths(SUBWAY_LINES));
      camera.projectionMatrix.fromArray(input.defaultProjectionData.mainMatrix).multiply(tunnelToMercator);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      // 원근 투영의 시점은 클립 공간 (0, 0, 1, 0)의 역상이다. 지하 시점에서도 같은 림 계산을 쓴다.
      homogeneousEye.set(0, 0, 1, 0).applyMatrix4(camera.projectionMatrixInverse);
      eye.set(homogeneousEye.x, homogeneousEye.y, homogeneousEye.z).divideScalar(homogeneousEye.w);
      frustum.setFromProjectionMatrix(camera.projectionMatrix);
      let visible = false;
      for (const batch of network) {
        const inside = frustum.intersectsBox(batch.bounds);
        let mesh = meshes.get(batch);
        if (inside && !mesh) {
          let material = materials.get(batch.line);
          if (!material) {
            material = glass(batch.line, theme, Math.min(1, opacity), eye);
            materials.set(batch.line, material);
          }
          mesh = new Mesh(createTunnelGeometry(batch), material);
          mesh.frustumCulled = false;
          meshes.set(batch, mesh);
          scene.add(mesh);
        }
        if (mesh) mesh.visible = inside;
        visible ||= inside;
      }
      if (visible) {
        renderer.resetState();
        try {
          renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
          renderer.render(scene, camera);
        } finally {
          renderer.resetState();
        }
      }
      if (import.meta.env.DEV) {
        map.getCanvas().dataset.tunnelTriangles = String(visible ? renderer.info.render.triangles : 0);
      }
    },
    onRemove() {
      for (const mesh of meshes.values()) mesh.geometry.dispose();
      for (const material of materials.values()) material.dispose();
      meshes.clear();
      materials.clear();
      scene.clear();
      renderer?.dispose();
      renderer = undefined;
      if (map && import.meta.env.DEV) delete map.getCanvas().dataset.tunnelTriangles;
      map = undefined;
    },
  };
}

export function attachTunnelTubeLayer(map: MapLibreMap, options: TunnelTubeOptions) {
  const { id } = options;
  const sync = () => {
    if (!map.getLayer(SUBWAY_TRAIN_LAYER_ID)) {
      if (map.getLayer(id)) map.removeLayer(id);
      return;
    }
    const order = map.getLayersOrder();
    const next = order[order.indexOf(SUBWAY_TRAIN_LAYER_ID) + 1];
    if (next === id) return;
    // 불투명 차체가 먼저 깊이를 기록해야 유리의 앞면만 차량 위에 섞인다.
    if (map.getLayer(id)) map.moveLayer(id, next);
    else map.addLayer(createTunnelTubeLayer(options), next);
  };
  map.on("styledata", sync);
  sync();
  return () => {
    map.off("styledata", sync);
    if (map.getLayer(id)) map.removeLayer(id);
  };
}
