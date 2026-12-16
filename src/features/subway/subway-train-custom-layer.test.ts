import { MercatorCoordinate, type CustomRenderMethodInput, type Map as MapLibreMap } from "maplibre-gl";
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Scene, type Camera } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";
import { createSubwayTrainCustomLayer } from "./subway-train-custom-layer";
import { MIN_SUBWAY_RAIL_ALTITUDE } from "./subway-elevation";
import { createTrainClock } from "../../app/train-clock";
import { createSubwayRollingStock } from "./subway-rolling-stock";
import { getActiveSubwayTrips, getSubwayServiceSecond, sampleSubwayTrip } from "./subway-timetable";

const rendererCreated = vi.hoisted(() => vi.fn());
vi.mock("three", async original => ({
  ...await original<typeof import("three")>(),
  // three가 new로 만들므로 생성자만 있는 클래스 모양이 필요하다.
  // oxlint-disable-next-line typescript/no-extraneous-class
  WebGLRenderer: class { constructor(options: unknown) { return rendererCreated(options); } },
}));

function setup({ playing = false, sources }: {playing?:boolean;sources?:Map<Scene,Matrix4>} = {}) {
  vi.useFakeTimers();
  const pending = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  vi.stubGlobal("requestAnimationFrame", (cb:FrameRequestCallback) => {pending.set(++nextFrame,cb); return nextFrame;});
  vi.stubGlobal("cancelAnimationFrame", (id:number) => pending.delete(id));
  const advanceFrame = (ms:number) => {
    vi.advanceTimersByTime(ms);
    const callbacks = [...pending.values()];
    pending.clear();
    callbacks.forEach(cb=>cb(performance.now()));
  };
  const surface = Object.assign(new EventTarget(), { dataset: {}, style: {}, setAttribute: vi.fn(), remove: vi.fn() });
  const doc = Object.assign(new EventTarget(), { hidden: false, createElement: vi.fn(() => surface) });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("devicePixelRatio", 2);
  const clock = createTrainClock({ readWall: () => Date.UTC(2026, 10, 23, 2), search: new URLSearchParams(),
    replaceTime: () => {}, reduced: !playing });
  const canvas = { clientWidth: 320, clientHeight: 180, after: vi.fn(), remove: vi.fn(), style: {} };
  const context = { drawingBufferWidth: 640, drawingBufferHeight: 360 } as WebGL2RenderingContext;
  const render = vi.fn<(_scene: Scene, _camera: Camera) => void>();
  const renderer = { render, autoClear: true, setClearColor: vi.fn(), setPixelRatio: vi.fn(),
    setSize: vi.fn(), setViewport: vi.fn(), clear: vi.fn(), resetState: vi.fn(), dispose: vi.fn(), forceContextLoss: vi.fn() };
  rendererCreated.mockReset().mockReturnValue(renderer);
  const transform = {
    nearZ: 7, farZ: 700, autoCalculateNearFarZ: true, pixelsPerMeter: 3, pitchInRadians: 0.8,
    minElevationForCurrentTile: 0,
    setMinElevationForCurrentTile(floor: number) { this.minElevationForCurrentTile = floor; },
    clearNearFarZOverride() { this.farZ = this.minElevationForCurrentTile < 0 ? 900 : 700; this.autoCalculateNearFarZ = true; },
  };
  const map = {
    on: vi.fn(), off: vi.fn(), triggerRepaint: vi.fn(), transform, getCanvas: () => canvas,
    getCenter: () => ({ lng: 127.09, lat: 37.53 }), getTerrain: () => null, getZoom: () => 18, isMoving: () => false,
    getBounds: () => ({ getSouth: () => 37.5, getNorth: () => 37.6, getWest: () => 127, getEast: () => 127.2 }),
  };
  const content = { update: vi.fn(() => true), dispose: vi.fn() };
  const layer = createSubwayTrainCustomLayer({ clock, sources, renderedTrains: new Set(), getLine2: () => null, createContent: () => content });
  const input = { nearZ: 7, farZ: 900, defaultProjectionData: { mainMatrix: new Matrix4().makeScale(2, 3, 4).toArray() } } as CustomRenderMethodInput;
  const add = () => layer.onAdd!(map as unknown as MapLibreMap, context);
  const prepare = () => layer.prerender?.(context, input);
  const draw = () => layer.render(context, input);
  const remove = () => layer.onRemove!(map as unknown as MapLibreMap, context);
  return { pending, advanceFrame, add, prepare, draw, remove, clock, map, canvas, surface, doc, renderer, content, context, input };
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("녹화 시 차량은 같은 지리 좌표로 조명 장면에 등록하고 제거할 때 등록을 해제한다", () => {
  const sources = new Map<Scene, Matrix4>();
  const f = setup({sources});
  rendererCreated.mockClear();
  f.add(); f.draw();
  const anchor = MercatorCoordinate.fromLngLat(f.map.getCenter());
  expect([...sources.values()][0].elements).toEqual(new Matrix4().makeScale(1,-1,1).setPosition(anchor.x,anchor.y,anchor.z).elements);
  expect(f.content.update).toHaveBeenCalledOnce();
  expect(rendererCreated).not.toHaveBeenCalled();
  f.remove();
  expect(sources.size).toBe(0);
});

it("일반 편성은 MapLibre 캔버스·깊이·행렬에 그리며 공유 자원은 지도에 돌려준다", () => {
  const f = setup();
  f.add();
  expect(rendererCreated).toHaveBeenCalledWith({ canvas: f.canvas, context: f.context });
  expect(f.doc.createElement).not.toHaveBeenCalled();
  expect(f.renderer.autoClear).toBe(false);
  f.prepare();
  expect(f.map.transform.minElevationForCurrentTile).toBe(MIN_SUBWAY_RAIL_ALTITUDE - 2);
  expect(f.map.transform.farZ).toBe(900);
  f.draw();
  const origin = MercatorCoordinate.fromLngLat(f.map.getCenter());
  const expected = new Matrix4().fromArray(f.input.defaultProjectionData.mainMatrix)
    .multiply(new Matrix4().makeScale(1, -1, 1).setPosition(origin.x, origin.y, origin.z));
  expect(f.renderer.render.mock.calls[0][1].projectionMatrix.elements).toEqual(expected.elements);
  expect(f.renderer.resetState).toHaveBeenCalledTimes(2);
  expect(f.renderer.setViewport).toHaveBeenCalledWith(0, 0, 640, 360);
  expect(f.renderer.setSize).not.toHaveBeenCalled();
  expect(f.renderer.clear).not.toHaveBeenCalled();
  f.renderer.render.mockImplementationOnce(() => { throw new Error("draw"); });
  expect(f.draw).toThrow("draw");
  expect(f.renderer.resetState).toHaveBeenCalledTimes(4);
  f.remove();
  expect(f.map.transform.autoCalculateNearFarZ).toBe(true);
  expect(f.renderer.dispose).toHaveBeenCalledOnce();
  expect(f.content.dispose).toHaveBeenCalledOnce();
  expect(f.canvas.remove).not.toHaveBeenCalled();
  expect(f.renderer.forceContextLoss).not.toHaveBeenCalled();
});

it("지하 편성을 그린 뒤 축소해도 다음 카메라는 지평선 거리를 자동 계산한다", () => {
  const f = setup();
  f.add();
  const afterFrame = f.map.on.mock.calls.find(([event]) => event === "render")![1];
  f.prepare();
  expect(f.map.transform.autoCalculateNearFarZ).toBe(true);
  afterFrame();
  expect(f.map.transform.minElevationForCurrentTile).toBe(0);
  expect(f.map.transform.farZ).toBe(700);
  vi.spyOn(f.map, "getZoom").mockReturnValue(12);
  f.prepare();
  expect(f.map.transform.farZ).toBe(700);
  f.remove();
});

it("재생 타이머는 지도 프레임만 요청하고 빈 화면·일시정지·숨김에서는 렌더를 줄인다", () => {
  const f = setup({ playing: true });
  f.add();
  f.content.update.mockReturnValue(false);
  f.draw();
  expect(f.renderer.render).not.toHaveBeenCalled();
  f.advanceFrame(999);
  expect(f.map.triggerRepaint).not.toHaveBeenCalled();
  f.advanceFrame(1);
  expect(f.map.triggerRepaint).toHaveBeenCalledOnce();
  f.content.update.mockReturnValue(true);
  f.draw();
  f.advanceFrame(12);
  expect(f.map.triggerRepaint).toHaveBeenCalledOnce();
  f.advanceFrame(6);
  expect(f.map.triggerRepaint).toHaveBeenCalledTimes(2);
  expect(f.renderer.render).toHaveBeenCalledOnce();
  f.clock.togglePlaying();
  f.draw();
  expect(f.pending.size).toBe(0);
  f.clock.togglePlaying();
  f.draw();
  expect(f.pending.size).toBe(1);
  f.doc.hidden = true;
  f.doc.dispatchEvent(new Event("visibilitychange"));
  expect(f.pending.size).toBe(0);
  f.remove();
});

it("GLB 도착 전의 시간표 편성도 동일 위치·수량의 입체 차체에서 실차 모형으로 교체된다", () => {
  const timestamp = Date.parse("2026-11-23T08:30:00+09:00");
  const trip = getActiveSubwayTrips(timestamp, [4])[0];
  const train = sampleSubwayTrip(trip, getSubwayServiceSecond(timestamp))!;
  const [lng, lat] = train.front;
  const bounds = { west: lng - 0.000001, east: lng + 0.000001, south: lat - 0.000001, north: lat + 0.000001 };
  const origin = MercatorCoordinate.fromLngLat(train.front);
  const scene = new Scene(), drawn = new Set<typeof trip>();
  const stock = createSubwayRollingStock(scene, { triggerRepaint() {} } as MapLibreMap, () => [4], new Set(), drawn, true);
  const load = vi.spyOn(GLTFLoader.prototype, "load").mockImplementation(() => {});
  try {
    expect(stock.update(timestamp, origin, bounds)).toBe(true);
    const placeholder = scene.getObjectByName("scheduled-train-placeholder") as InstancedMesh;
    expect(drawn.has(trip)).toBe(true);
    expect(placeholder.count).toBe(train.carCount);
    const before = new Matrix4();
    placeholder.getMatrixAt(0, before);
    const asset = new Group();
    for (const part of ["cab", "trailer"]) {
      const group = new Group(), mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
      group.name = part;
      mesh.name = part + "-fixture";
      group.add(mesh);
      asset.add(group);
    }
    const loaded = load.mock.calls[0][1]!;
    loaded({ scene: asset } as Parameters<typeof loaded>[0]);
    expect(stock.update(timestamp, origin, bounds)).toBe(true);
    expect(placeholder.count).toBe(0);
    const cab = scene.getObjectByName("cab-fixture") as InstancedMesh;
    const after = new Matrix4();
    cab.getMatrixAt(0, after);
    expect(after.elements.slice(12)).toEqual(before.elements.slice(12));
    expect(cab.count).toBe(2);
    expect((scene.getObjectByName("trailer-fixture") as InstancedMesh).count).toBe(train.carCount - 2);
  } finally {
    stock.dispose();
    load.mockRestore();
  }
});

it("지하 고피치 시점에서 getBounds가 중심을 놓쳐도 카메라 중심 좌표를 컬링 범위에 포함한다", () => {
  const f = setup();
  f.map.getCenter = () => ({ lng: 127.01, lat: 37.56 });
  f.map.getBounds = () => ({
    getSouth: () => 37.40,
    getNorth: () => 37.42,
    getWest: () => 126.90,
    getEast: () => 126.92,
  });
  f.add();
  f.draw();
  expect(f.content.update).toHaveBeenCalledWith(
    expect.any(Number),
    expect.anything(),
    expect.objectContaining({
      south: expect.any(Number),
      north: expect.any(Number),
      west: expect.any(Number),
      east: expect.any(Number),
    }),
  );
  const bounds = (f.content.update as ReturnType<typeof vi.fn>).mock.calls[0][2] as {
    south: number; north: number; west: number; east: number;
  };
  expect(bounds.south).toBeLessThan(37.56);
  expect(bounds.north).toBeGreaterThan(37.56);
  expect(bounds.west).toBeLessThan(127.01);
  expect(bounds.east).toBeGreaterThan(127.01);
  f.remove();
});
