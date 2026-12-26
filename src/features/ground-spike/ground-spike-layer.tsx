import { useEffect, useRef } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { CustomLayerInterface, Map as LibreMap } from "maplibre-gl";
import {
  BufferAttribute, BufferGeometry, Camera, Color, DataTexture, DoubleSide, HalfFloatType, LinearFilter, Matrix4, Mesh,
  RGBAFormat, RGFormat, Scene, ShaderMaterial, Vector3, Vector4, type PixelFormat, type WebGLRenderer,
} from "three";
import { BUILDING_LAYER_ID } from "../../app/map-style";
import type { MapTheme } from "../../app/seoul-daylight";
import { acquireMapRenderer, renderWithMapRenderer } from "../../app/shared-map-renderer";
import { lightingProfiles, sunDirection, type LightingTime } from "../cinematic/lighting-preset";
import { canopyByEntrance } from "../subway/station-canopies";
import { FACILITIES, facilityStationIds } from "../subway/station-facilities";
import { publicEntrance } from "../subway/station-public-metrics";
import type { BakeRequest, BakeResult, EntranceInput } from "./ground-bake-worker";
import { CELL_INNER, CELL_TEXELS, MAX_LEVEL, MIN_LEVEL, cellFrame, cellId, groundTilesUrl, type CellFrame } from "./ground-cells";
import { ALONG_PERIOD } from "./ground-field";
import { auditBusLanes } from "./ground-bus-lanes";
import { LANE_WIDTH } from "./ground-roads";
import { GROUND_SITES } from "./ground-sites";
import { GROUND_SOLID_ZOOM, setGroundState, type GroundEntrance } from "./ground-state";
import { mercatorMeters, mercatorOf } from "./ground-tile-codec";
import groundFragmentShader from "./ground.frag.glsl?raw";
import groundVertexShader from "./ground.vert.glsl?raw";

// 바닥 재질 시험. 수도권 OSM 도로 조각(public/ground-tiles)에서 차도와 보도를 구워 건물 아래에 깐다.
// 화면에 걸친 땅을 칸으로 나눠 워커에서 굽고, 다 된 칸부터 이어 붙인다. 가까운 칸은 잘게, 먼 칸은 크게 굽는다.
const LAYER_ID = "ground-spike";
/** 건물이 서기 시작하는 줌부터 서서히 나타난다. */
const FADE_ZOOM = [14.8, 15.6] as const;
/** 지도 중심에서 이 거리(m) 밖의 땅은 굽지 않는다. 기울인 화면의 먼 쪽은 기존 지도가 그대로 보인다. */
const FAR = 3200;
/** 칸의 텍셀이 화면 픽셀의 이 배수보다 크게 보이면 한 단계 잘게 굽는다. */
const DETAIL = 1.6;
/** 한 화면에 그리는 칸의 상한. 넘으면 먼 칸부터 큰 칸으로 바꾼다. 칸 하나가 그래픽 메모리 약 9MB다. */
const DRAWN_LIMIT = 36;
/** 들고 있는 칸의 상한. 넘으면 오래 안 쓴 칸부터 버린다. */
const CACHE_LIMIT = 56;
/** 새로 구운 칸이 나타나는 시간(ms). 아래에 깔린 큰 칸 위로 겹쳐 오르므로 깜빡이지 않는다. */
const FADE_MS = 280;
/** 다시 놓은 출입구를 모아서 알리는 간격(ms). */
const PUBLISH_MS = 160;
/** 무늬 좌표의 기준점에서 이만큼(m) 멀어지면 기준점을 옮긴다. 멀수록 셰이더의 실수 정밀도가 떨어져 잔무늬가 뭉개진다. */
const PATTERN_RANGE = 6000;

interface Cell {
  id: string; level: number; x: number; y: number; frame: CellFrame;
  state: "idle" | "baking" | "ready";
  /** 차도도 보도도 없는 칸은 다 구워도 그릴 것이 없다. */
  mesh?: Mesh<BufferGeometry, ShaderMaterial>;
  textures: DataTexture[];
  /** 칸의 0~1 좌표를 메르카토르 좌표로 옮기는 행렬. */
  model: Matrix4;
  /** 처음 그린 시각(ms). 0이면 아직 그린 적이 없다. */
  shownAt: number;
  /** 마지막으로 필요했던 프레임과 그때의 굽는 순서(작을수록 먼저). */
  wantedAt: number; rank: number;
}

let entranceBuckets: Map<string, EntranceInput[]> | undefined;

/** 가장 잘게 굽는 칸과 그 둘레 여덟 칸에 놓인 역 출입구. */
function entrancesAround(x: number, y: number) {
  if (!entranceBuckets) {
    const byId = new Map<string, { key: string; entrance: EntranceInput }>(), scale = 2 ** MAX_LEVEL;
    for (const feature of FACILITIES.features) {
      if (feature.properties.kind !== "entrance" || feature.geometry.type !== "Point") continue;
      const [lon, lat] = feature.geometry.coordinates, [mx, my] = mercatorOf(lon, lat);
      const width = publicEntrance(facilityStationIds(feature), feature.properties.ref)?.width ?? 3.1;
      const canopy = canopyByEntrance.get(feature.properties.osm)?.geometry.coordinates[0].map(([canopyLon, canopyLat]): [number, number] => [canopyLon, canopyLat]);
      byId.set(feature.properties.osm, { key: cellId(MAX_LEVEL, Math.floor(mx * scale), Math.floor(my * scale)), entrance: { id: feature.properties.osm, lon, lat, width, canopy } });
    }
    entranceBuckets = new Map();
    for (const { key, entrance } of byId.values()) {
      const list = entranceBuckets.get(key);
      if (list) list.push(entrance); else entranceBuckets.set(key, [entrance]);
    }
  }
  const found: EntranceInput[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) found.push(...(entranceBuckets.get(cellId(MAX_LEVEL, x + dx, y + dy)) ?? []));
  return found;
}

function createGroundLayer() {
  // 빛은 모든 칸이 같은 값을 본다.
  const shared = {
    sunDirection: { value: new Vector3(0, 1, 0) }, sunLight: { value: new Color() }, skyLight: { value: new Color() },
    skyColor: { value: new Color() }, lampLight: { value: new Color(0, 0, 0) }, grain: { value: 0 },
  };
  const defines = {
    FIELD_SIZE: CELL_TEXELS.toFixed(1), FIELD_INNER: CELL_INNER.toFixed(1),
    LANE_WIDTH: LANE_WIDTH.toFixed(2), ALONG_PERIOD: ALONG_PERIOD.toFixed(1),
  };
  const quad = new BufferGeometry();
  quad.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1]), 3));
  quad.setIndex([0, 2, 1, 0, 3, 2]);
  const scene = new Scene(), camera = new Camera(), main = new Matrix4();
  const cells = new Map<string, Cell>(), entrances = new Map<string, GroundEntrance>();
  const wanted: { level: number; x: number; y: number; distance: number }[] = [], drawn = new Set<Cell>();
  const workers: { worker: Worker; busy: boolean }[] = [];
  let map: LibreMap | undefined, renderer: WebGLRenderer | undefined, release: (() => void) | undefined, disposed = false;
  let frameNo = 0, solid = false, grainSet = false, base = "", waiting = 0;
  /** 무늬 좌표의 기준점(메르카토르)과 그 위도에서 메르카토르 좌표 1의 길이(m). */
  let pattern: { x: number; y: number; unit: number } | undefined;

  let publishing: ReturnType<typeof setTimeout> | undefined;
  /** 칸이 잇달아 구워지는 동안 역사 모형이 칸마다 다시 계산되지 않게 잠깐 모아서 알린다. 그리는 도중에 React 상태를 바꾸지 않는 뜻도 있다. */
  const publish = () => {
    publishing ??= setTimeout(() => {
      publishing = undefined;
      if (!disposed) setGroundState(solid ? { entrances: new Map(entrances) } : null);
    }, PUBLISH_MS);
  };

  const drop = (cell: Cell) => {
    if (cell.mesh) { scene.remove(cell.mesh); cell.mesh.material.dispose(); }
    for (const texture of cell.textures) texture.dispose();
    cells.delete(cell.id);
  };

  const receive = (slot: { busy: boolean }, result: BakeResult) => {
    slot.busy = false;
    const cell = cells.get(result.id);
    if (disposed || !cell) { map?.triggerRepaint(); return; }
    cell.state = "ready";
    if (result.error) console.error("ground-spike", result.id, result.error);
    if (!result.empty && result.a && result.b && result.c && result.d && result.e) {
      const texture = (data: Uint16Array, format: PixelFormat) => {
        const made = new DataTexture(data, CELL_TEXELS, CELL_TEXELS, format, HalfFloatType);
        made.minFilter = made.magFilter = LinearFilter; made.needsUpdate = true;
        // 그래픽 메모리에 올린 뒤에는 원본을 놓아 준다. 렌더러는 이 레이어가 살아 있는 동안 붙들고 있어 다시 올릴 일이 없다.
        made.onUpdate = () => { (made.image as { data: Uint16Array | null }).data = null; };
        cell.textures.push(made);
        return { value: made };
      };
      const material = new ShaderMaterial({
        uniforms: {
          ...shared,
          fieldA: texture(result.a, RGBAFormat), fieldB: texture(result.b, RGBAFormat), fieldC: texture(result.c, RGBAFormat),
          fieldD: texture(result.d, RGBAFormat), fieldE: texture(result.e, RGFormat),
          cellMatrix: { value: new Matrix4() }, cellSize: { value: cell.frame.width }, eye: { value: new Vector3() },
          fade: { value: 0 }, pattern: { value: new Vector4() },
        },
        vertexShader: groundVertexShader, fragmentShader: groundFragmentShader, defines,
        // 깊이를 쓰지 않아 뒤에 그리는 건물과 열차가 그대로 위에 놓인다.
        transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false,
      });
      cell.mesh = new Mesh(quad, material);
      cell.mesh.frustumCulled = false; cell.mesh.matrixAutoUpdate = false; cell.mesh.visible = false;
      // 큰 칸을 먼저 그려 잘게 구운 칸이 그 위에 놓이게 한다.
      cell.mesh.renderOrder = cell.level;
      scene.add(cell.mesh);
      if (!grainSet) { grainSet = true; shared.grain.value = result.grain; }
    }
    if (result.entrances.length) {
      for (const seat of result.entrances) entrances.set(seat.id, { point: seat.point, bearing: seat.bearing });
      if (solid) publish();
    }
    if (import.meta.env.DEV) console.info("ground-cell", result.id, JSON.stringify({ ...result.stats, seated: result.entrances.length, empty: result.empty }));
    map?.triggerRepaint();
  };

  const ensure = (level: number, x: number, y: number) => {
    const id = cellId(level, x, y);
    let cell = cells.get(id);
    if (!cell) {
      const frame = cellFrame(level, x, y);
      cell = {
        id, level, x, y, frame, state: "idle", textures: [], shownAt: 0, wantedAt: 0, rank: 0,
        model: new Matrix4().set(frame.span, 0, 0, frame.x0, 0, 0, frame.span, frame.y0, 0, 1, 0, 0, 0, 0, 0, 1),
      };
      cells.set(id, cell);
    }
    return cell;
  };

  /** 쉬는 워커에 지금 화면에 필요한 칸 가운데 가장 급한 것을 맡긴다. */
  const dispatch = () => {
    if (!workers.length) {
      const count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2));
      for (let i = 0; i < count; i++) {
        const slot = { worker: new Worker(new URL("./ground-bake-worker.ts", import.meta.url), { type: "module" }), busy: false };
        slot.worker.onmessage = (event: MessageEvent<BakeResult>) => receive(slot, event.data);
        workers.push(slot);
      }
    }
    for (const slot of workers) {
      if (slot.busy) continue;
      let next: Cell | undefined;
      for (const cell of cells.values()) {
        if (cell.state === "idle" && cell.wantedAt === frameNo && (!next || cell.rank < next.rank)) next = cell;
      }
      if (!next) return;
      next.state = "baking"; slot.busy = true;
      const request: BakeRequest = {
        id: next.id, level: next.level, x: next.x, y: next.y, base,
        entrances: next.level === MAX_LEVEL ? entrancesAround(next.x, next.y) : [],
      };
      slot.worker.postMessage(request);
    }
  };

  /** 아직 덜 나타난 칸 자리에 대신 깔 칸을 고른다. 위 단계의 큰 칸이 있으면 그것을, 없으면 아래 단계의 잘게 구운 칸들을 쓴다. */
  const underlay = (cell: Cell) => {
    for (let level = cell.level - 1; level >= MIN_LEVEL; level--) {
      const shift = cell.level - level, above = cells.get(cellId(level, cell.x >> shift, cell.y >> shift));
      if (above?.state === "ready") { if (above.mesh) drawn.add(above); return; }
    }
    const below = (level: number, x: number, y: number) => {
      if (level > MAX_LEVEL) return;
      for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) {
        const child = cells.get(cellId(level, x * 2 + dx, y * 2 + dy));
        if (child?.state === "ready") { if (child.mesh) drawn.add(child); } else below(level + 1, x * 2 + dx, y * 2 + dy);
      }
    };
    below(cell.level + 1, cell.x, cell.y);
  };

  const layer: CustomLayerInterface = {
    id: LAYER_ID, type: "custom", renderingMode: "3d",
    onAdd(instance, gl) {
      map = instance;
      base = groundTilesUrl();
      const acquired = acquireMapRenderer(instance, gl);
      if (renderer && renderer !== acquired.renderer) {
        // 그래픽 컨텍스트가 새로 만들어졌으면 올려 둔 텍스처를 못 쓴다. 다시 굽는다.
        for (const cell of cells.values()) drop(cell);
        release?.(); release = undefined;
      }
      if (release) acquired.release(); else ({ renderer, release } = acquired);
    },
    render(gl, input) {
      if (!map || !renderer) return;
      const zoom = map.getZoom(), now = performance.now(), active = renderer;
      if (solid && zoom < GROUND_SOLID_ZOOM) { solid = false; publish(); }
      if (zoom <= FADE_ZOOM[0]) return;
      frameNo++;

      const centre = map.getCenter(), [centreX, centreY] = mercatorOf(centre.lng, centre.lat), unit = mercatorMeters(centre.lat);
      const cameraAt = map.transform.getCameraLngLat(), altitude = map.transform.getCameraAltitude();
      const [eyeX, eyeY] = mercatorOf(cameraAt.lng, cameraAt.lat);
      const matrix = input.defaultProjectionData.mainMatrix;
      // 화면 가운데 땅의 한 픽셀 길이(m)와 거기까지의 거리. 다른 곳의 픽셀 길이는 거리에 비례한다.
      const pixel = unit / (512 * 2 ** zoom), reach = Math.hypot(Math.hypot(eyeX - centreX, eyeY - centreY) * unit, altitude);

      /** 칸의 네 모서리가 모두 화면의 같은 쪽 바깥이면 보이지 않는다. */
      const hidden = (x0: number, y0: number, span: number) => {
        let left = 0, right = 0, below = 0, above = 0, behind = 0;
        for (let corner = 0; corner < 4; corner++) {
          const px = x0 + (corner & 1) * span, py = y0 + (corner >> 1) * span;
          const cx = matrix[0] * px + matrix[4] * py + matrix[12], cy = matrix[1] * px + matrix[5] * py + matrix[13];
          const cw = matrix[3] * px + matrix[7] * py + matrix[15], edge = Math.abs(cw) * 1.1;
          if (cw <= 0) behind++;
          if (cx < -edge) left++;
          if (cx > edge) right++;
          if (cy < -edge) below++;
          if (cy > edge) above++;
        }
        return behind === 4 || (behind === 0 && (left === 4 || right === 4 || below === 4 || above === 4));
      };
      const visit = (level: number, x: number, y: number, detail: number) => {
        const span = 1 / 2 ** level, x0 = x * span, y0 = y * span;
        const nearX = Math.max(x0, Math.min(x0 + span, centreX)), nearY = Math.max(y0, Math.min(y0 + span, centreY));
        if (Math.hypot(nearX - centreX, nearY - centreY) * unit > FAR || hidden(x0, y0, span)) return;
        const eyeNearX = Math.max(x0, Math.min(x0 + span, eyeX)), eyeNearY = Math.max(y0, Math.min(y0 + span, eyeY));
        const distance = Math.hypot(Math.hypot(eyeNearX - eyeX, eyeNearY - eyeY) * unit, altitude);
        if (level < MAX_LEVEL && span * unit / CELL_INNER > detail * pixel * distance / reach) {
          for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) visit(level + 1, x * 2 + dx, y * 2 + dy, detail);
        } else wanted.push({ level, x, y, distance });
      };
      const coarse = 1 / 2 ** MIN_LEVEL, far = FAR / unit;
      for (let detail = DETAIL, attempt = 0; attempt < 5; attempt++, detail *= 1.35) {
        wanted.length = 0;
        for (let x = Math.floor((centreX - far) / coarse); x <= Math.floor((centreX + far) / coarse); x++) {
          for (let y = Math.floor((centreY - far) / coarse); y <= Math.floor((centreY + far) / coarse); y++) visit(MIN_LEVEL, x, y, detail);
        }
        if (wanted.length <= DRAWN_LIMIT) break;
      }

      drawn.clear();
      let settling = false;
      waiting = 0;
      for (const want of wanted) {
        const cell = ensure(want.level, want.x, want.y);
        cell.wantedAt = frameNo; cell.rank = want.distance;
      }
      for (const want of wanted) {
        const cell = cells.get(cellId(want.level, want.x, want.y))!;
        const settled = cell.state === "ready" && (!cell.mesh || (cell.shownAt > 0 && now - cell.shownAt >= FADE_MS));
        if (cell.state === "ready" && cell.mesh) drawn.add(cell);
        if (settled) continue;
        settling = true;
        if (cell.state !== "ready") waiting++;
        underlay(cell);
        if (cell.state === "ready" || want.level === MIN_LEVEL) continue;
        // 아무것도 깔리지 않은 자리는 가장 큰 칸부터 구워 먼저 덮는다.
        const shift = want.level - MIN_LEVEL, cover = ensure(MIN_LEVEL, want.x >> shift, want.y >> shift);
        if (cover.state === "idle") { cover.rank = cover.wantedAt === frameNo ? Math.min(cover.rank, want.distance - 1e7) : want.distance - 1e7; cover.wantedAt = frameNo; }
      }
      dispatch();
      // 바닥이 실제로 한 칸이라도 깔린 뒤에야 역사 모형과 땅속 열차를 내린다. 한번 내리면 멀리 빠질 때까지 그대로 둬 깜빡이지 않게 한다.
      if (!solid && zoom >= GROUND_SOLID_ZOOM && drawn.size) { solid = true; publish(); }

      // 무늬 좌표의 기준점. 그리던 칸이 없을 때는 바로 옮기고, 있을 때는 멀어졌을 때만 옮긴다.
      if (!pattern || !drawn.size || Math.hypot(centreX - pattern.x, centreY - pattern.y) * unit > PATTERN_RANGE) {
        const snap = 1 / 2 ** MAX_LEVEL;
        pattern = { x: Math.round(centreX / snap) * snap, y: Math.round(centreY / snap) * snap, unit };
      }
      const zoomFade = Math.min(1, (zoom - FADE_ZOOM[0]) / (FADE_ZOOM[1] - FADE_ZOOM[0]));
      main.fromArray(matrix);
      for (const cell of cells.values()) {
        if (!cell.mesh) continue;
        cell.mesh.visible = drawn.has(cell);
        if (!cell.mesh.visible) continue;
        cell.wantedAt = frameNo;
        if (!cell.shownAt) cell.shownAt = now;
        const uniforms = cell.mesh.material.uniforms, { frame } = cell, age = (now - cell.shownAt) / FADE_MS;
        if (age < 1) settling = true;
        uniforms.fade.value = zoomFade * Math.min(1, age);
        (uniforms.cellMatrix.value as Matrix4).multiplyMatrices(main, cell.model);
        // 반사 각도 계산에 쓰는 카메라 위치(칸 북서 모서리에서 잰 미터).
        (uniforms.eye.value as Vector3).set((eyeX - frame.x0) * frame.unit, altitude, (eyeY - frame.y0) * frame.unit);
        (uniforms.pattern.value as Vector4).set((frame.x0 - pattern.x) * pattern.unit, (frame.y0 - pattern.y) * pattern.unit, frame.span * pattern.unit, 0);
      }
      if (cells.size > CACHE_LIMIT) {
        const stale = [...cells.values()].filter(cell => cell.wantedAt !== frameNo && cell.state !== "baking").sort((p, q) => p.wantedAt - q.wantedAt);
        for (const cell of stale.slice(0, cells.size - CACHE_LIMIT)) drop(cell);
      }
      if (drawn.size) renderWithMapRenderer(active, gl, () => active.render(scene, camera));
      // 나타나는 중인 칸이 있으면 다음 프레임도 그린다.
      if (settling && drawn.size) map.triggerRepaint();
    },
    onRemove() {
      // 스타일이 다시 실리는 동안에도 구운 칸과 렌더러를 놓지 않는다. 다시 붙으면 그대로 쓴다.
      solid = false;
      publish();
    },
  };

  return {
    layer,
    setTime(time: LightingTime) {
      const profile = lightingProfiles[time];
      shared.sunDirection.value.set(...sunDirection(time));
      shared.sunLight.value.set(profile.sun).multiplyScalar(profile.power / Math.PI);
      shared.skyLight.value.set(profile.horizon).multiplyScalar(profile.fill / Math.PI);
      shared.skyColor.value.set(profile.sky).lerp(new Color(profile.horizon), 0.5);
      if (time === "night") shared.lampLight.value.setRGB(0.105, 0.082, 0.060);
      else shared.lampLight.value.setRGB(0, 0, 0);
      map?.triggerRepaint();
    },
    /** 개발 중에 화면 밖에서 굽기 상태를 들여다본다. */
    summary() {
      const states = { idle: 0, baking: 0, ready: 0 };
      for (const cell of cells.values()) states[cell.state]++;
      return { ...states, waiting, drawn: drawn.size, levels: [...drawn].map(cell => cell.level).sort().join(""), entrances: entrances.size, solid };
    },
    dispose() {
      disposed = true;
      clearTimeout(publishing);
      for (const cell of cells.values()) drop(cell);
      for (const { worker } of workers) worker.terminate();
      quad.dispose();
      release?.(); release = undefined; renderer = undefined;
    },
  };
}

export default function GroundSpikeLayer({ theme, lighting }: { theme: MapTheme; lighting?: LightingTime }) {
  const { current: ref } = useMap();
  const ground = useRef<ReturnType<typeof createGroundLayer> | undefined>(undefined);
  const time: LightingTime = lighting ?? (theme === "dark" ? "night" : "day");

  useEffect(() => {
    const map = ref?.getMap();
    if (!map) return;
    const created = createGroundLayer();
    ground.current = created;
    const install = () => {
      if (!map.style?.getLayer("background") || map.getLayer(LAYER_ID)) return;
      // 건물보다 먼저 그려야 건물 벽과 지붕이 바닥을 덮는다.
      map.addLayer(created.layer, map.getLayer(BUILDING_LAYER_ID) ? BUILDING_LAYER_ID : undefined);
    };
    install(); map.on("style.load", install);
    // 주소에 site=<id>가 있고 시점이 없을 때만 해당 대표 시점으로 옮긴다.
    const params = new URLSearchParams(location.search);
    const requestedSite = params.get("site");
    if (requestedSite && !params.has("center")) {
      const matched = GROUND_SITES.find(site => site.id === requestedSite);
      if (matched) map.jumpTo(matched.view);
    }
    if (import.meta.env.DEV) Object.assign(window, { groundSpike: { map, sites: GROUND_SITES, summary: created.summary, auditBusLanes } });
    return () => {
      map.off("style.load", install);
      if (map.style?.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
      created.dispose(); ground.current = undefined;
      setGroundState(null);
    };
  }, [ref]);

  useEffect(() => { ground.current?.setTime(time); }, [ref, time]);
  return null;
}
