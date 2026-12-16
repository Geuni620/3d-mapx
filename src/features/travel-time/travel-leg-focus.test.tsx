// @vitest-environment jsdom
import type { ReactNode } from "react";
import { gunzipSync } from "node:zlib";
import type { LayerSpecification } from "maplibre-gl";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTrainClock, TrainClock } from "../../app/train-clock";
import { busFile, loadTestBuses } from "./bus-test-fixture";
import { BusNetwork } from "./bus-network";
import { journeyParts, legFocusTarget, resolvedParts } from "./journey-paths";
import * as busLoader from "./load-bus-network";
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
const fitBoundsMock = vi.fn();
const easeToMock = vi.fn();
const fakeMap = {
  getContainer: () => document.body,
  getCenterElevation: () => 0,
  getZoom: () => 12,
  jumpTo: vi.fn(),
  fitBounds: fitBoundsMock,
  easeTo: easeToMock,
  on: vi.fn(),
  off: vi.fn(),
  project: () => ({ x: 0, y: 0 }),
};

vi.mock("react-map-gl/maplibre", () => ({
  useMap: () => ({ current: { getMap: () => fakeMap } }),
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
  fitBoundsMock.mockClear();
  easeToMock.mockClear();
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
    renderTrip("?travel=1&od=%EC%8B%A0%EB%A6%BC,%EC%95%88%EC%96%91&year=2030&access=walk");
    const list = within(screen.getByRole("list", { name: "경로 구간" }));
    const triggers = list.getAllByRole("button");
    expect(triggers.length).toBeGreaterThanOrEqual(3);
    const focusFilter = (layerId: string) => {
      const matching = layers.filter(layer => layer.id === layerId);
      const latest = matching.at(-1);
      return latest && "filter" in latest ? JSON.stringify(latest.filter) : "";
    };
    expect(sources.get("travel-leg-focus")).toEqual([]);
    expect(focusFilter("travel-route-focus-direction")).toContain(",-1]");

    // 1. 첫 탑승 구간 클릭 → 구간 스포트라이트 + 방향 화살표 + fitBounds
    fitBoundsMock.mockClear();
    fireEvent.click(triggers[0]);
    expect(triggers[0].getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "전체 경로 보기" })).toBeTruthy();
    expect(focusFilter("travel-route-focus-line")).toContain(",0]");
    expect(focusFilter("travel-route-focus-direction")).toContain(",0]");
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
  });

  it("접근 구간의 세부 시간을 열어도 구간 선택이 발동하지 않는다", () => {
    renderTrip("?travel=1&od=@37.55566_126.91065,@37.55062_126.91500&year=2026&access=bus");
    const list = screen.getByRole("list", { name: "경로 구간" });
    const summary = list.querySelector(".travel-leg-parts summary")!;
    fireEvent.click(summary);
    expect(screen.queryByRole("button", { name: "전체 경로 보기" })).toBeNull();
  });
});
