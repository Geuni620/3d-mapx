// @vitest-environment jsdom
import type { ReactNode } from "react";
import { gunzipSync } from "node:zlib";
import type { CustomLayerInterface, LayerSpecification } from "maplibre-gl";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTrainClock, TrainClock } from "../../app/train-clock";
import { busFile, loadTestBuses } from "./bus-test-fixture";
import { BusNetwork } from "./bus-network";
import { journeyParts, legFocusTarget, resolvedParts } from "./journey-paths";
import * as busLoader from "./load-bus-network";
import { ROUTE_FLOW_ARROWS_LAYER_ID } from "./route-flow-arrows";
import { buildTravelNetwork, TIME_BANDS } from "./travel-network";
import { REGIONAL_LINES, REGIONAL_TIMINGS } from "./travel-regional";
import { findTravelRoute } from "./travel-route";
import { BASE_GRAPH, FUTURE_LINES } from "./travel-time-data";
import TravelTimeMode from "./travel-time-mode";

type GeoFeature = {
  properties: { role?: string; label?: string; legIndex?: number };
  geometry: { coordinates: unknown };
};

const layers: (LayerSpecification & { beforeId?: string })[] = [];
const sources = new Map<string, GeoFeature[]>();
const customLayers = new Map<string, CustomLayerInterface>();
const layerOrder: string[] = [];
const fitBoundsMock = vi.fn();
const easeToMock = vi.fn();
const triggerRepaintMock = vi.fn();
const fakeCanvas = document.createElement("canvas");
const fakeMap = {
  getContainer: () => document.body,
  getCanvas: () => fakeCanvas,
  getCenterElevation: () => 0,
  getZoom: () => 12,
  jumpTo: vi.fn(),
  fitBounds: fitBoundsMock,
  easeTo: easeToMock,
  triggerRepaint: triggerRepaintMock,
  isStyleLoaded: () => true,
  getLayer: (id: string) => customLayers.get(id) ?? layers.find(layer => layer.id === id),
  getLayersOrder: () => [...layerOrder, ...layers.map(layer => layer.id)],
  addLayer: vi.fn((layer: CustomLayerInterface, beforeId?: string) => {
    customLayers.set(layer.id, layer);
    const index = beforeId ? layerOrder.indexOf(beforeId) : -1;
    if (index >= 0) layerOrder.splice(index, 0, layer.id);
    else layerOrder.push(layer.id);
    layer.onAdd?.(fakeMap as never, {} as WebGL2RenderingContext);
  }),
  moveLayer: vi.fn((id: string, beforeId?: string) => {
    const current = layerOrder.indexOf(id);
    if (current < 0) return;
    layerOrder.splice(current, 1);
    const target = beforeId ? layerOrder.indexOf(beforeId) : -1;
    if (target >= 0) layerOrder.splice(target, 0, id);
    else layerOrder.push(id);
  }),
  removeLayer: vi.fn((id: string) => {
    const existing = customLayers.get(id);
    existing?.onRemove?.(fakeMap as never, {} as WebGL2RenderingContext);
    customLayers.delete(id);
    const index = layerOrder.indexOf(id);
    if (index >= 0) layerOrder.splice(index, 1);
  }),
  on: vi.fn(),
  off: vi.fn(),
  project: () => ({ x: 0, y: 0 }),
};

const mockMapCollection = { current: { getMap: () => fakeMap } };

vi.mock("react-map-gl/maplibre", () => ({
  useMap: () => mockMapCollection,
  Marker: ({ children }: { children: ReactNode }) => children,
  Source: ({ id, children, data }: { id: string; children: ReactNode; data?: { features?: GeoFeature[] } }) => {
    if (data?.features) sources.set(id, data.features);
    return children;
  },
  Layer: (layer: LayerSpecification & { beforeId?: string }) => {
    layers.push(layer);
    return null;
  },
}));

function renderTrip(search: string) {
  history.replaceState(null, "", search);
  const clock = createTrainClock({ readWall: () => Date.UTC(2026, 11, 4, 0), reduced: true, replaceTime: () => {} });
  return render(
    <TrainClock.Provider value={clock}>
      <TravelTimeMode theme="light" settingsOpen={false} onClose={() => {}} />
    </TrainClock.Provider>,
  );
}

beforeAll(async () => {
  await loadTestBuses();
});

beforeEach(() => {
  layers.length = 0;
  sources.clear();
  customLayers.clear();
  layerOrder.length = 0;
  fitBoundsMock.mockClear();
  easeToMock.mockClear();
  triggerRepaintMock.mockClear();
  fakeMap.addLayer.mockClear();
  fakeMap.removeLayer.mockClear();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(busLoader, "loadBusShapes").mockResolvedValue(false);
  vi.spyOn(busLoader, "getBusNetwork").mockReturnValue(new BusNetwork(JSON.parse(gunzipSync(busFile()).toString())));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("소요시간 경로 구간 클릭 하이라이트 및 포커스", () => {
  it("journeyParts·resolvedParts가 legIndex를 보존하고 legFocusTarget이 구간별 목표를 계산한다", () => {
    const network = buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, 2030, TIME_BANDS[0], REGIONAL_LINES, REGIONAL_TIMINGS);
    const route = findTravelRoute(network, { kind: "station", complex: "신림" }, { kind: "station", complex: "안양" });
    expect(route).not.toBeNull();
    const parts = journeyParts(route, network, "light");
    const rideIndex = route!.legs.findIndex(leg => leg.kind === "ride");
    const transferIndex = route!.legs.findIndex(leg => leg.kind === "transfer");
    expect(parts.some(part => part.legIndex === rideIndex)).toBe(true);
    expect(resolvedParts(parts, {}).every(part => typeof part.legIndex === "number")).toBe(true);

    const rideFocus = legFocusTarget(route, rideIndex, parts, {}, network);
    expect(rideFocus?.bounds).toBeDefined();
    expect(rideFocus?.center).toBeUndefined();

    const transferFocus = legFocusTarget(route, transferIndex, parts, {}, network);
    expect(transferFocus?.center).toHaveLength(2);
    expect(transferFocus?.zoom).toBe(15.2);
    expect(legFocusTarget(route, null, parts, {}, network)).toBeNull();
  });

  it("탑승·환승 구간을 클릭하면 지도 스포트라이트·화살표·카메라 포커스가 동작하고 다시 해제된다", () => {
    const view = renderTrip("?travel=1&od=%EC%8B%A0%EB%A6%BC,%EC%95%88%EC%96%91&year=2030&access=walk");
    const list = within(screen.getByRole("list", { name: "경로 구간" }));
    const triggers = list.getAllByRole("button");
    expect(triggers.length).toBeGreaterThanOrEqual(3);
    const focusFilter = (layerId: string) => {
      const matching = layers.filter(layer => layer.id === layerId);
      const latest = matching.at(-1);
      return latest && "filter" in latest ? JSON.stringify(latest.filter) : "";
    };
    expect(sources.get("travel-leg-focus")).toEqual([]);
    expect(layers.some(layer => layer.id === "travel-route-direction")).toBe(false);
    expect(layers.some(layer => layer.id === "travel-route-focus-direction")).toBe(false);
    expect(customLayers.has(ROUTE_FLOW_ARROWS_LAYER_ID)).toBe(true);
    expect(fakeMap.addLayer).toHaveBeenCalledTimes(1);

    // 1. 첫 탑승 구간 클릭 → 구간 스포트라이트 + 진행 방향 화살표 갱신 + fitBounds
    fitBoundsMock.mockClear();
    triggerRepaintMock.mockClear();
    fireEvent.click(triggers[0]);
    expect(triggers[0].getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "전체 경로 보기" })).toBeTruthy();
    expect(focusFilter("travel-route-focus-line")).toContain(",0]");
    expect(triggerRepaintMock).toHaveBeenCalled();
    const focusStops = sources.get("travel-leg-focus") ?? [];
    expect(focusStops.map(feature => feature.properties.role)).toEqual(["start", "end"]);
    expect(fitBoundsMock).toHaveBeenCalledTimes(1);

    // 2. 환승 구간 클릭 → 환승 중심 easeTo
    const transferButton = triggers.find(button => button.textContent?.includes("환승"))!;
    easeToMock.mockClear();
    fireEvent.click(transferButton);
    expect(transferButton.getAttribute("aria-pressed")).toBe("true");
    expect(triggers[0].getAttribute("aria-pressed")).toBe("false");
    expect(sources.get("travel-leg-focus")?.map(feature => feature.properties.role)).toEqual(["transfer"]);
    expect(easeToMock).toHaveBeenCalledTimes(1);

    // 3. Escape로 선택 해제 → 스포트라이트 제거
    fireEvent.keyDown(window, { key: "Escape" });
    expect(transferButton.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("button", { name: "전체 경로 보기" })).toBeNull();
    expect(sources.get("travel-leg-focus")).toEqual([]);

    // 4. 언마운트 시 커스텀 화살표 레이어 정리
    view.unmount();
    expect(fakeMap.removeLayer).toHaveBeenCalledWith(ROUTE_FLOW_ARROWS_LAYER_ID);
    expect(customLayers.has(ROUTE_FLOW_ARROWS_LAYER_ID)).toBe(false);
  });

  it("접근 구간의 세부 시간을 열어도 구간 선택이 발동하지 않는다", () => {
    renderTrip("?travel=1&od=@37.55566_126.91065,@37.55062_126.91500&year=2026&access=bus");
    const list = screen.getByRole("list", { name: "경로 구간" });
    const summary = list.querySelector(".travel-leg-parts summary")!;
    fireEvent.click(summary);
    expect(screen.queryByRole("button", { name: "전체 경로 보기" })).toBeNull();
  });
});
