import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from "maplibre-gl";
import {
  AmbientLight,
  Camera,
  DirectionalLight,
  HemisphereLight,
  Matrix4,
  Scene,
  type WebGLRenderer,
} from "three";
import { acquireMapRenderer, renderWithMapRenderer } from "../../app/shared-map-renderer";
import type { MapTheme } from "../../app/seoul-daylight";
import { createDroneModel, type DroneModelHandle } from "./drone-model";
import type { DroneCameraView, DroneState } from "./drone-physics";

export const DRONE_LAYER_ID = "drone-vehicle-layer";

export interface DroneLayerSource {
  state: DroneState;
  cameraView: DroneCameraView;
  theme: MapTheme;
}

const REANCHOR_THRESHOLD_MERCATOR = 0.00018;

// 3D 건물·열차와 같은 WebGL2 깊이 버퍼 위에서 드론 기체를 렌더링한다.
export function createDroneCustomLayer(getSource: () => DroneLayerSource): CustomLayerInterface {
  let map: MapLibreMap | undefined;
  let renderer: WebGLRenderer | undefined;
  let releaseRenderer: (() => void) | undefined;
  let model: DroneModelHandle | undefined;
  let anchor: MercatorCoordinate | undefined;
  let startedAt = performance.now();

  const scene = new Scene();
  const camera = new Camera();
  const localToMercator = new Matrix4();
  const ambientLight = new AmbientLight("#d8e8e2", 1.5);
  const hemiLight = new HemisphereLight("#eef7ff", "#25332d", 1.1);
  const keyLight = new DirectionalLight("#ffffff", 2.4);
  keyLight.position.set(-40, -60, 110);

  function updateAnchor(lng: number, lat: number) {
    anchor = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
    // Mercator +Y(남쪽)를 Three.js 로컬 +Y(북쪽)로 뒤집어 열차 커스텀 레이어와 같은 기준계를 쓴다.
    localToMercator.makeScale(1, -1, 1).setPosition(anchor.x, anchor.y, anchor.z);
  }

  function applyThemeLighting(theme: MapTheme) {
    if (theme === "dark") {
      ambientLight.intensity = 1.65;
      hemiLight.intensity = 0.95;
      keyLight.intensity = 2.0;
    } else {
      ambientLight.intensity = 1.35;
      hemiLight.intensity = 1.25;
      keyLight.intensity = 2.55;
    }
  }

  function dispose() {
    model?.dispose();
    model = undefined;
    releaseRenderer?.();
    releaseRenderer = undefined;
    renderer = undefined;
    scene.clear();
    anchor = undefined;
    map = undefined;
  }

  return {
    id: DRONE_LAYER_ID,
    type: "custom",
    renderingMode: "3d",
    onAdd(nextMap, gl) {
      map = nextMap;
      startedAt = performance.now();
      const shared = acquireMapRenderer(nextMap, gl);
      renderer = shared.renderer;
      releaseRenderer = shared.release;

      const { state, theme } = getSource();
      updateAnchor(state.lng, state.lat);
      applyThemeLighting(theme);

      model = createDroneModel();
      scene.add(ambientLight, hemiLight, keyLight, model.root);
    },
    render(gl, input: CustomRenderMethodInput) {
      if (!map || !renderer || !model || !anchor || document.hidden) return;
      const { state, cameraView, theme } = getSource();

      // 1인칭 카메라에서는 기체 자체가 시야를 가리지 않도록 생략한다.
      if (cameraView === "fpv") return;

      const coordinate = MercatorCoordinate.fromLngLat({ lng: state.lng, lat: state.lat }, state.altitude);
      if (
        Math.abs(coordinate.x - anchor.x) > REANCHOR_THRESHOLD_MERCATOR ||
        Math.abs(coordinate.y - anchor.y) > REANCHOR_THRESHOLD_MERCATOR
      ) {
        updateAnchor(state.lng, state.lat);
      }

      applyThemeLighting(theme);

      // 도시 스케일에서도 기체가 또렷이 보이되 전방 풍경을 가리지 않도록 크기를 절제한다.
      const visualMeters = 2.9 + Math.min(5.5, state.altitude * 0.011);
      const scale = coordinate.meterInMercatorCoordinateUnits() * visualMeters;

      model.root.position.set(coordinate.x - anchor.x, anchor.y - coordinate.y, coordinate.z - anchor.z);
      model.root.rotation.set(state.pitch, state.roll, -state.heading, "ZXY");
      model.root.scale.setScalar(scale);
      model.update(state.rotorPhase, (performance.now() - startedAt) / 1000);

      camera.projectionMatrix.fromArray(input.defaultProjectionData.mainMatrix).multiply(localToMercator);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      const activeRenderer = renderer;
      renderWithMapRenderer(activeRenderer, gl, () => {
        activeRenderer.render(scene, camera);
      });
    },
    onRemove: dispose,
  };
}
