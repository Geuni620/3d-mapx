import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from "maplibre-gl";
import { Matrix4, Vector3, type Mesh, type Scene, type ShaderMaterial } from "three";
import { expect, it, vi } from "vitest";
import { SUBWAY_TRAIN_LAYER_ID } from "../subway-layer-ids";
import { createSubwayRoutePaths } from "../subway-paths";
import { indexTunnelBatches, tunnelToMercator } from "./tunnel-tube-geometry";
import { attachTunnelTubeLayer, createTunnelTubeLayer } from "./tunnel-tube-layer";

const draw = vi.hoisted(() => vi.fn<(_scene: Scene) => void>());
vi.mock("three", async original => ({
  ...await original<typeof import("three")>(),
  WebGLRenderer: class {
    info = { render: { triangles: 0 } };
    render = draw;
    setViewport() {} resetState() {} dispose() {}
  },
}));

it("상세 배율·시야 안에서 처음 만들고 같은 배치로 돌아오면 재사용하며 제거 시 자원을 해제한다", () => {
  const tube = createTunnelTubeLayer({ id: "tube", theme: "light", opacity: 0.8 });
  let zoom = 14;
  const canvas = { dataset: {} };
  const map = { getCanvas: () => canvas, getZoom: () => zoom } as unknown as MapLibreMap;
  const gl = {} as WebGL2RenderingContext;
  const batch = indexTunnelBatches(createSubwayRoutePaths([2]))[0];
  const center = batch.bounds.getCenter(new Vector3());
  function view(x: number, height = 100) {
    const projection = new Matrix4().makePerspective(-1, 1, 1, -1, 1, height + 200)
      .multiply(new Matrix4().makeTranslation(-x, -center.y, -center.z - height))
      .multiply(tunnelToMercator.clone().invert());
    return { defaultProjectionData: { mainMatrix: projection.toArray() } } as CustomRenderMethodInput;
  }
  tube.onAdd!(map, gl);
  tube.render(gl, view(center.x));
  expect(draw).not.toHaveBeenCalled();
  zoom = 18;
  tube.render(gl, view(center.x + 2e5));
  expect(draw).not.toHaveBeenCalled();
  // 원거리 평면 안에 있는 선로라도 눈에서 멀면 메시를 만들지 않는다.
  tube.render(gl, view(center.x, 3000));
  expect(draw).not.toHaveBeenCalled();
  tube.render(gl, view(center.x));
  const scene = draw.mock.calls.at(-1)![0];
  const meshes = [...scene.children] as Mesh[];
  expect(meshes.length).toBeGreaterThan(0);
  const dispose = meshes.map(mesh => vi.spyOn(mesh.geometry, "dispose"));
  const material = meshes[0].material as ShaderMaterial;
  expect(material.depthWrite).toBe(false);
  expect(material.depthTest).toBe(true);
  expect(material.forceSinglePass).toBe(true);
  const release = vi.spyOn(material, "dispose");
  tube.render(gl, view(center.x + 2e5));
  expect(meshes.every(mesh => !mesh.visible)).toBe(true);
  tube.render(gl, view(center.x));
  expect(scene.children).toEqual(meshes);
  tube.onRemove!(map, gl);
  expect(dispose.every(spy => spy.mock.calls.length === 1)).toBe(true);
  expect(release).toHaveBeenCalledOnce();
});

it("열차가 늦게 붙거나 스타일이 복원돼도 차체 바로 앞에 유리를 등록한다", () => {
  const order = ["background", "labels"];
  let sync: (() => void) | undefined;
  const insert = (id: string, next?: string) => order.splice(next ? order.indexOf(next) : order.length, 0, id);
  const remove = (id: string) => order.splice(order.indexOf(id), 1);
  const map = {
    getLayer: (id: string) => order.includes(id), getLayersOrder: () => order,
    addLayer: (layer: CustomLayerInterface, next?: string) => insert(layer.id, next),
    moveLayer: (id: string, next?: string) => { remove(id); insert(id, next); },
    removeLayer: remove, on: (_: string, cb: () => void) => { sync = cb; }, off: () => { sync = undefined; },
  } as unknown as MapLibreMap;
  const detach = attachTunnelTubeLayer(map, { id: "subway-tunnel-tubes", theme: "dark", opacity: 1 });
  expect(order).toEqual(["background", "labels"]);
  insert(SUBWAY_TRAIN_LAYER_ID, "labels"); sync!();
  const expected = ["background", "subway-tunnel-tubes", SUBWAY_TRAIN_LAYER_ID, "labels"];
  expect(order).toEqual(expected);
  map.moveLayer("subway-tunnel-tubes", "labels"); sync!();
  expect(order).toEqual(expected);
  remove(SUBWAY_TRAIN_LAYER_ID); sync!();
  expect(order).toEqual(["background", "labels"]);
  insert(SUBWAY_TRAIN_LAYER_ID, "labels"); sync!();
  expect(order).toEqual(expected);
  detach();
  expect(order).toEqual(["background", SUBWAY_TRAIN_LAYER_ID, "labels"]);
  expect(sync).toBeUndefined();
});
