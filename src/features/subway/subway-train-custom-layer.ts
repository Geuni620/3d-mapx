import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type Map as MapLibreMap,
  type CustomRenderMethodInput,
} from "maplibre-gl";
import {
  AmbientLight,
  Camera,
  DirectionalLight,
  Matrix4,
  Group,
  Scene,
  WebGLRenderer,
} from "three";
import { acquireMapRenderer, renderWithMapRenderer } from "../../app/shared-map-renderer";
import type { ScheduledTrain } from "./line-2-timetable";
import type { ModelSources } from "../cinematic/model-sources";
import type { TimetableTrip } from "./subway-timetable";
import { DETAIL_START, detailBlend } from "./line-2-main-simulation";
import type { createTrainClock } from "../night-pulse/train-clock";
import { SUBWAY_LINE_COLORS } from "./subway-constants";
import { SUBWAY_TRAIN_LAYER_ID } from "./subway-layer-ids";
import { getPlatformSide } from "./line-2-platform-side";
import { getDoorCycle } from "./line-2-door-cycle";
import { getSubwayCarElevation, MIN_SUBWAY_RAIL_ALTITUDE } from "./subway-elevation";
import {
  createSubwayTrainModel,
  applyTrainDoors,
  LINE_2_MAIN_CAR_COUNT,
  type SubwayTrainModel,
} from "./subway-train-model";

const LINE_2_COLOR = SUBWAY_LINE_COLORS[2];
export interface TrainLayerBounds {
  south: number;
  north: number;
  west: number;
  east: number;
}

export interface TrainLayerContent {
  update(timestamp: number, origin: MercatorCoordinate, bounds: TrainLayerBounds): boolean;
  dispose(): void;
}

export type RenderedTrains = Set<ScheduledTrain | TimetableTrip>;

interface SubwayTrainCustomLayerOptions {
  sources?: ModelSources;
  clock: Pick<ReturnType<typeof createTrainClock>, "now" | "getSnapshot" | "subscribe">;
  pulse: boolean;
  renderedTrains: RenderedTrains;
  getLine2: (timestamp: number) => { trains: readonly ScheduledTrain[]; timestamp: number } | null;
  createContent: (scene: Scene, map: MapLibreMap) => TrainLayerContent;
}

// 열차 모형과 이동 시뮬레이션을 MapLibre가 그릴 수 있는 Three.js 레이어로 묶는다.
export function createSubwayTrainCustomLayer({
  clock,
  pulse,
  renderedTrains,
  getLine2,
  createContent,
  sources,
}: SubwayTrainCustomLayerOptions): CustomLayerInterface {
  let map: MapLibreMap | undefined;
  let renderer: WebGLRenderer | undefined;
  let releaseRenderer: (() => void) | undefined;
  let prototype: SubwayTrainModel | undefined;
  let content: TrainLayerContent | undefined;
  const scene = new Scene(),
    camera = new Camera();
  const pool: Group[] = [];
  const localToMercator = new Matrix4();
  let anchor: MercatorCoordinate | undefined;
  let south = 0,
    north = 0,
    west = 0,
    east = 0;
  let surface: HTMLCanvasElement | undefined;
  let surfaceLost = false;
  let repaintFrame: number | undefined;
  let repaintDelay = 0;
  let unsubscribe: (() => void) | undefined;
  let wasPlaying = clock.getSnapshot().playing;
  let lastWidth = 0, lastHeight = 0;
  const tunnelFloor = MIN_SUBWAY_RAIL_ALTITUDE - 2;
  let previousFloor: number | undefined;

  function includeTunnelDepth() {
    if (!map || map.getZoom() < DETAIL_START || map.getTerrain()) return;
    const transform = map.transform;
    if (!transform.autoCalculateNearFarZ || transform.minElevationForCurrentTile <= tunnelFloor) return;
    // 그리기 직전에 자동 투영의 하한만 낮춘다. 고정한 원거리 평면은 다음 카메라 동작에 복사될 수 있다.
    previousFloor = transform.minElevationForCurrentTile;
    transform.setMinElevationForCurrentTile(tunnelFloor);
    transform.clearNearFarZOverride();
  }

  function restoreFloor() {
    if (previousFloor === undefined || !map) return;
    const transform = map.transform;
    if (transform.minElevationForCurrentTile === tunnelFloor) {
      transform.setMinElevationForCurrentTile(previousFloor);
      if (transform.autoCalculateNearFarZ) transform.clearNearFarZOverride();
    }
    previousFloor = undefined;
  }

  function releaseLine2() {
    for (const root of pool) root.removeFromParent();
    pool.length = 0;
    prototype?.dispose();
    prototype = undefined;
  }

  function updateLine2(line2: ReturnType<SubwayTrainCustomLayerOptions["getLine2"]>, origin: MercatorCoordinate) {
    if (!line2) {
      if (prototype) releaseLine2();
      return false;
    }
    const { trains, timestamp } = line2;
    let visible = 0;
    for (const train of trains) {
      const motion = train.getMotion(timestamp);
      const [lng, lat] = train.sampler.sample(motion.frontDistanceMeters).coordinate;
      // 열차 길이보다 넓게 여유를 둬 선두가 화면 밖에 있어도 마지막 칸까지 유지한다.
      if (lat < south || lat > north || lng < west || lng > east) continue;
      prototype ??= createSubwayTrainModel({
        lineColor: LINE_2_COLOR,
        carCount: LINE_2_MAIN_CAR_COUNT,
        onTextureLoad: () => map?.triggerRepaint(),
      });
      let root = pool[visible++];
      if (!root) {
        root = prototype.root.clone();
        pool.push(root);
        scene.add(root);
      }
      root.visible = true;
      root.userData.trainId = train.id;
      const state = train.getState(timestamp);
      const event = train.getStopEvent(timestamp);
      const side = event && getPlatformSide(event.station, train.direction);
      const doors = getDoorCycle(timestamp, side ? event : null);
      state.carPoses.forEach((pose, carIndex) => {
        const car = root.children[carIndex];
        prototype!.setUnderground(car, train.sampler.trackPositionAt?.(pose.distanceMeters) === "underground");
        const { altitude, pitch } = getSubwayCarElevation(train.sampler, pose.distanceMeters);
        const coordinate = MercatorCoordinate.fromLngLat(
          { lng: pose.coordinate[0], lat: pose.coordinate[1] },
          altitude,
        );
        const meterScale = coordinate.meterInMercatorCoordinateUnits();
        // 확인한 승강장 쪽만 열고, 풀에서 재사용한 칸은 알 수 없는 역에서도 반드시 닫는다.
        applyTrainDoors(car, doors.open, doors.light, side ?? "right", doors.closing);

        car.position.set(coordinate.x - origin.x, origin.y - coordinate.y, coordinate.z - origin.z);
        car.rotation.set(pitch, 0, -pose.headingRadians, "ZXY");
        car.scale.setScalar(meterScale);
      });
      renderedTrains.add(train);
    }
    for (let i = visible; i < pool.length; i++) pool[i].visible = false;
    return visible > 0;
  }

  function cancelRepaint() {
    if (repaintFrame !== undefined) cancelAnimationFrame(repaintFrame);
    repaintFrame = undefined;
  }

  function scheduleRepaint(visible: boolean) {
    if (!clock.getSnapshot().playing || document.hidden) return;
    const delay = visible ? 1000 / 24 : 1000;
    if (repaintFrame !== undefined && delay === repaintDelay) return;
    cancelRepaint();
    repaintDelay = delay;
    const start = performance.now();
    const repaint = () => {
      if (performance.now() - start + .5 < delay) { repaintFrame = requestAnimationFrame(repaint); return; }
      repaintFrame = undefined;
      if (!document.hidden && clock.getSnapshot().playing && !map?.isMoving()) map?.triggerRepaint();
    };
    repaintFrame = requestAnimationFrame(repaint);
  }

  function visibilityChanged() {
    cancelRepaint();
    if (!document.hidden) map?.triggerRepaint();
  }

  function clockChanged() {
    const { playing } = clock.getSnapshot();
    if (!playing || !wasPlaying) visibilityChanged();
    wasPlaying = playing;
  }

  function surfaceContextChanged(event: Event) {
    surfaceLost = event.type === "webglcontextlost";
    cancelRepaint();
    if (surfaceLost) renderedTrains.clear();
    else map?.triggerRepaint();
  }

  function setCamera({ defaultProjectionData, nearZ, farZ }: CustomRenderMethodInput) {
    camera.projectionMatrix.fromArray(defaultProjectionData.mainMatrix).multiply(localToMercator);
    if (surface && map) {
      // 야간 맥박의 전용 캔버스만 독립적인 지하 원거리 평면을 쓴다.
      const far = farZ - MIN_SUBWAY_RAIL_ALTITUDE * map.transform.pixelsPerMeter / Math.cos(map.transform.pitchInRadians);
      const depthScale = (far + nearZ) / (far - nearZ);
      const m = camera.projectionMatrix.elements;
      m[2] = depthScale * m[3];
      m[6] = depthScale * m[7];
      m[10] = depthScale * m[11];
      m[14] = depthScale * m[15] - (depthScale + 1) * nearZ;
    }
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  function dispose() {
    sources?.delete(scene);
    cancelRepaint();
    unsubscribe?.();
    unsubscribe = undefined;
    document.removeEventListener("visibilitychange", visibilityChanged);
    map?.off("render", restoreFloor);
    map?.off("webglcontextlost", dispose);
    restoreFloor();
    renderedTrains.clear();
    content?.dispose();
    content = undefined;
    releaseLine2();
    if (surface) {
      renderer?.dispose();
      surface.removeEventListener("webglcontextlost", surfaceContextChanged);
      surface.removeEventListener("webglcontextrestored", surfaceContextChanged);
      renderer?.forceContextLoss();
      surface.remove();
      surface = undefined;
    } else {
      releaseRenderer?.();
      releaseRenderer = undefined;
    }
    renderer = undefined;
    scene.clear();
    map = undefined;
  }

  return {
    id: SUBWAY_TRAIN_LAYER_ID,
    type: "custom",
    renderingMode: "3d",
    prerender: pulse ? undefined : includeTunnelDepth,
    onAdd(nextMap, gl) {
      map = nextMap;
      if (pulse) {
        surface = document.createElement("canvas");
        surface.className = "line2-train-surface night-pulse-detail";
        surface.dataset.trainLayer = SUBWAY_TRAIN_LAYER_ID;
        surface.setAttribute("aria-hidden", "true");
        renderer = new WebGLRenderer({ canvas: surface, alpha: true, antialias: true });
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
        nextMap.getCanvas().after(surface);
        surface.addEventListener("webglcontextlost", surfaceContextChanged);
        surface.addEventListener("webglcontextrestored", surfaceContextChanged);
      } else {
        if (sources) sources.set(scene, localToMercator);
        else {
          const shared = acquireMapRenderer(nextMap, gl);
          renderer = shared.renderer;
          releaseRenderer = shared.release;
        }
        nextMap.on("render", restoreFloor);
      }
      anchor = MercatorCoordinate.fromLngLat(nextMap.getCenter());
      localToMercator.makeScale(1, -1, 1).setPosition(anchor.x, anchor.y, anchor.z);
      const key = new DirectionalLight("#ffffff", 2.4);
      key.position.set(-30, -50, 90);
      if (!sources) scene.add(new AmbientLight("#b8d6dd", 1.8), key);
      content = createContent(scene, nextMap);
      document.addEventListener("visibilitychange", visibilityChanged);
      nextMap.on("webglcontextlost", dispose);
      unsubscribe = clock.subscribe(clockChanged);
    },
    render(gl, input) {
      if (!map || (!renderer && !sources) || !anchor || document.hidden || surfaceLost) return;
      const zoom = map.getZoom();
      const opacity = pulse ? detailBlend(zoom, true) : Number(zoom >= DETAIL_START);
      if (sources) scene.visible = opacity > 0;
      if (surface) surface.style.opacity = String(opacity);
      renderedTrains.clear();
      if (!opacity) {
        cancelRepaint();
        if (prototype && !getLine2(clock.now())) releaseLine2();
        return;
      }
      const bounds = map.getBounds();
      south = bounds.getSouth() - 0.0022;
      north = bounds.getNorth() + 0.0022;
      west = bounds.getWest() - 0.0028;
      east = bounds.getEast() + 0.0028;
      const timestamp = clock.now();
      const fleet = content?.update(timestamp, anchor, { south, north, west, east });
      const line2 = updateLine2(getLine2(timestamp), anchor);
      const visible = Boolean(fleet || line2);
      if (renderer && (surface || visible)) {
        setCamera(input);
        if (surface) {
          const { clientWidth, clientHeight } = map.getCanvas();
          if (clientWidth !== lastWidth || clientHeight !== lastHeight) {
            lastWidth = clientWidth;
            lastHeight = clientHeight;
            renderer.setSize(clientWidth, clientHeight, false);
          }
          renderer.render(scene, camera);
        } else {
          const activeRenderer = renderer;
          renderWithMapRenderer(activeRenderer, gl, () => {
            activeRenderer.render(scene, camera);
          });
        }
      }
      scheduleRepaint(visible);
    },
    onRemove: dispose,
  };
}
