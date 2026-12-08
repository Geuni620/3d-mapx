import type { CustomLayerInterface, Map as MapLibreMap } from "maplibre-gl";
import {
  Camera, Color, CustomBlending, DoubleSide, Frustum, Mesh, OneFactor,
  OneMinusDstColorFactor, OneMinusSrcAlphaFactor, Scene, ShaderMaterial, Vector3, Vector4, type WebGLRenderer,
} from "three";
import type { MapTheme } from "../../../app/seoul-daylight";
import { acquireMapRenderer, renderWithMapRenderer } from "../../../app/shared-map-renderer";
import { DETAIL_START } from "../line-2-main-simulation";
import { SUBWAY_LINE_COLORS, type SubwayLineNumber } from "../subway-constants";
import { SUBWAY_TRAIN_LAYER_ID } from "../subway-layer-ids";
import { getSubwayMapPaths } from "../subway-paths";
import { createTunnelGeometry, indexTunnelBatches, PORTAL_FADE_METERS, tunnelToMercator, type TunnelBatch } from "./tunnel-tube-geometry";

let network: TunnelBatch[] | undefined;
// 거의 수평인 지하 카메라에서 수 km 밖의 터널이 지평선에 밝은 선으로 겹치지 않게 한다.
const FAR_METERS = 1250;

function glass(line: SubwayLineNumber, theme: MapTheme, opacity: number, eye: Vector3) {
  const light = theme === "light";
  const tint = new Color(SUBWAY_LINE_COLORS[line]).lerp(new Color(light ? "#57a7ad" : "#89cddd"), 0.45).convertLinearToSRGB();
  const material = new ShaderMaterial({
    uniforms: { tint: { value: tint }, opacity: { value: opacity }, eye: { value: eye } },
    vertexShader: `
      attribute vec3 trackDistance;
      varying vec3 distances;
      varying vec3 n, sight;
      uniform vec3 eye;
      void main() {
        n = normal;
        sight = eye - position;
        distances = trackDistance;
        gl_Position = projectionMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 distances;
      varying vec3 n, sight;
      uniform vec3 tint;
      uniform float opacity;
      void main() {
        float rim = pow(1. - min(1., abs(dot(normalize(n), normalize(sight)))), 2.);
        float mouth = smoothstep(0., ${PORTAL_FADE_METERS.toFixed(1)}, min(distances.x, distances.y));
        float nearView = 1. - smoothstep(600., ${FAR_METERS.toFixed(1)}, length(sight));
        float seamDistance = abs(fract(distances.z / 12. + .5) - .5) * 12.;
        float pixel = max(.025, fwidth(distances.z));
        float seam = (1. - smoothstep(.08, .08 + pixel, seamDistance)) * min(1., .16 / pixel);
        float a = opacity * (.12 + .73 * rim + .18 * seam) * mix(.12, 1., mouth) * nearView;
        gl_FragColor = vec4(tint * a, a);
      }`,
    // 투명 캔버스 아래의 지하 배경에도 유리가 보이도록 피복률을 누적한다.
    // RGB는 스크린 합성, 알파는 피복률의 합집합이므로 겹치는 면의 순서에 독립적이다.
    side: DoubleSide, transparent: true, depthTest: true, depthWrite: false,
    blending: CustomBlending, blendSrc: OneMinusDstColorFactor, blendDst: OneFactor,
    blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
  });
  material.forceSinglePass = true;
  return material;
}

interface TunnelTubeOptions { id: string; theme: MapTheme; opacity: number; highlightedLine?: SubwayLineNumber }

export function createTunnelTubeLayer({ id, theme, opacity, highlightedLine }: TunnelTubeOptions): CustomLayerInterface {
  const camera = new Camera(), scene = new Scene(), frustum = new Frustum();
  const eye = new Vector3(), homogeneousEye = new Vector4();
  const meshes = new Map<TunnelBatch, Mesh>(), materials = new Map<SubwayLineNumber, ShaderMaterial>();
  let map: MapLibreMap | undefined;
  let renderer: WebGLRenderer | undefined;
  let releaseRenderer: (() => void) | undefined;
  return {
    id, type: "custom", renderingMode: "3d",
    onAdd(loadedMap, gl) {
      map = loadedMap;
      const shared = acquireMapRenderer(loadedMap, gl);
      renderer = shared.renderer;
      releaseRenderer = shared.release;
    },
    render(gl, input) {
      if (!map || !renderer) return;
      if (map.getZoom() < DETAIL_START || opacity <= 0) {
        if (import.meta.env.DEV) map.getCanvas().dataset.tunnelTriangles = "0";
        return;
      }
      network ??= indexTunnelBatches(getSubwayMapPaths());
      camera.projectionMatrix.fromArray(input.defaultProjectionData.mainMatrix).multiply(tunnelToMercator);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      // 원근 투영의 시점은 클립 공간 (0, 0, 1, 0)의 역상이다. 지하 시점에서도 같은 림 계산을 쓴다.
      homogeneousEye.set(0, 0, 1, 0).applyMatrix4(camera.projectionMatrixInverse);
      eye.set(homogeneousEye.x, homogeneousEye.y, homogeneousEye.z).divideScalar(homogeneousEye.w);
      frustum.setFromProjectionMatrix(camera.projectionMatrix);
      let visible = false;
      for (const batch of network) {
        const inside = frustum.intersectsBox(batch.bounds) && batch.bounds.distanceToPoint(eye) <= FAR_METERS;
        let mesh = meshes.get(batch);
        if (inside && !mesh) {
          let material = materials.get(batch.line);
          if (!material) {
            const emphasis = highlightedLine && highlightedLine !== batch.line ? 0.4 : 1;
            material = glass(batch.line, theme, Math.min(1, opacity) * emphasis, eye);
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
        const activeRenderer = renderer;
        renderWithMapRenderer(
          activeRenderer,
          gl,
          () => {
            activeRenderer.render(scene, camera);
          },
          { sortObjects: false },
        );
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
      releaseRenderer?.();
      releaseRenderer = undefined;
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
    if (order[order.indexOf(SUBWAY_TRAIN_LAYER_ID) - 1] === id) return;
    // 유리가 깊이를 쓰지 않으므로 뒤이어 합성하는 열차의 창과 외장이 그대로 보인다.
    if (map.getLayer(id)) map.moveLayer(id, SUBWAY_TRAIN_LAYER_ID);
    else map.addLayer(createTunnelTubeLayer(options), SUBWAY_TRAIN_LAYER_ID);
  };
  map.on("styledata", sync);
  sync();
  return () => {
    map.off("styledata", sync);
    if (map.getLayer(id)) map.removeLayer(id);
  };
}
