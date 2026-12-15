// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BusNetwork, type PackedBusNetwork } from "./bus-network";
import { prepareBusPaths } from "./bus-motion";
import type { BusPick } from "./bus-motion-layer";
import * as busLoader from "./load-bus-network";
import { createTrainClock, TrainClock } from "../night-pulse/train-clock";
import BusVehicles from "./bus-vehicles";

const fixture: PackedBusNetwork = {
  version: 1,
  stops: [
    [1, "기점", "", 12700000, 3750000],
    [2, "종점", "", 12702000, 3750000],
  ],
  patterns: [[0, 1, "271", "간선", [[10, 300, 1380], null, null], [3, 7]]],
};

function createFixtureNetwork() {
  const network = new BusNetwork(fixture);
  network.attachShapes({
    version: 1,
    networkPatterns: 1,
    networkSha256: "",
    shapes: [[0, [12700000, 3750000, 1000, 400, 1000, -400], [0, 2]]],
  });
  return network;
}

type FakeCamera = {
  center: { lng: number; lat: number };
  zoom: number;
  pitch: number;
  bearing: number;
  elevation: number;
  padding: { top: number; bottom: number; left: number; right: number };
};

let activeMap: ReturnType<typeof createFakeMap>;
let activeMapRef: { getMap: () => ReturnType<typeof createFakeMap> };
const renderedLayers: string[] = [];

vi.mock("react-map-gl/maplibre", () => ({
  useMap: () => ({ current: activeMapRef }),
  Source: ({ children }: { children: ReactNode }) => children,
  Layer: ({ id }: { id: string }) => {
    renderedLayers.push(id);
    return null;
  },
}));

let nextPick: BusPick | null = null;
const layerSelectSpy = vi.fn();
const layerHoverSpy = vi.fn();

vi.mock("./bus-motion-layer", () => ({
  BUS_LAYER: "scheduled-road-buses",
  createBusLayer: () => ({
    layer: { id: "scheduled-road-buses", type: "custom", render: () => {} },
    pick: () => nextPick,
    hover: layerHoverSpy,
    select: layerSelectSpy,
  }),
}));

function createFakeMap(initialCamera: FakeCamera) {
  let camera = { ...initialCamera };
  const layers = new Set<string>(["background"]);
  const handlers = new Map<string, Set<(event: unknown) => void>>();
  const canvas = document.createElement("canvas");
  const container = document.createElement("div");
  Object.defineProperty(container, "clientWidth", { value: 1280, configurable: true });
  Object.defineProperty(container, "clientHeight", { value: 720, configurable: true });
  container.append(canvas);

  const fitBounds = vi.fn();
  const easeTo = vi.fn();
  const jumpTo = vi.fn();
  const triggerRepaint = vi.fn();

  return {
    canvas,
    setCamera(next: FakeCamera) {
      camera = { ...next };
    },
    emit(type: string, event: unknown) {
      for (const listener of handlers.get(type) ?? []) listener(event);
    },
    getContainer: () => container,
    getCanvas: () => canvas,
    getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
    addLayer: (layer: { id: string }) => {
      layers.add(layer.id);
    },
    removeLayer: (id: string) => {
      layers.delete(id);
    },
    queryRenderedFeatures: () => [],
    getCenter: () => camera.center,
    getZoom: () => camera.zoom,
    getPitch: () => camera.pitch,
    getBearing: () => camera.bearing,
    getCenterElevation: () => camera.elevation,
    getPadding: () => camera.padding,
    fitBounds,
    easeTo,
    jumpTo,
    triggerRepaint,
    on(type: string, listener: (event: unknown) => void) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type)!.add(listener);
    },
    off(type: string, listener: (event: unknown) => void) {
      handlers.get(type)?.delete(listener);
    },
  };
}

function renderBusVehicles() {
  const clock = createTrainClock({
    readWall: () => Date.UTC(2026, 11, 4, 0),
    reduced: true,
    replaceTime: () => {},
  });
  return render(
    <TrainClock.Provider value={clock}>
      <BusVehicles theme="dark" />
    </TrainClock.Provider>,
  );
}

beforeEach(() => {
  renderedLayers.length = 0;
  layerSelectSpy.mockReset();
  layerHoverSpy.mockReset();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));

  const network = createFixtureNetwork();
  const route = prepareBusPaths(network).routes[0];
  nextPick = { route, trip: 0 };

  vi.spyOn(busLoader, "loadBusNetwork").mockResolvedValue(network);
  vi.spyOn(busLoader, "loadBusShapes").mockResolvedValue(true);

  activeMap = createFakeMap({
    center: { lng: 127.005, lat: 37.501 },
    zoom: 16.4,
    pitch: 58,
    bearing: -15,
    elevation: 0,
    padding: { top: 0, bottom: 0, left: 0, right: 0 },
  });
  activeMapRef = { getMap: () => activeMap };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function clickBusOnMap() {
  await act(async () => {
    const event = {
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      originalEvent: { target: activeMap.canvas },
      point: { x: 240, y: 180 },
    };
    activeMap.emit("click", event);
  });
}

describe("버스 선택 카메라 동작", () => {
  it("버스를 선택해도 카메라를 전체 노선으로 줌아웃하지 않고 닫을 때도 카메라를 움직이지 않는다", async () => {
    renderBusVehicles();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await clickBusOnMap();

    const card = screen.getByRole("complementary", { name: "선택한 버스" });
    expect(card.textContent).toContain("271");
    expect(card.textContent).toContain("기점 → 종점");
    expect(layerSelectSpy).toHaveBeenLastCalledWith(expect.objectContaining({ trip: 0 }));
    expect(renderedLayers).toContain("selected-bus-line");
    expect(activeMap.fitBounds).not.toHaveBeenCalled();
    expect(activeMap.easeTo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "버스 선택 해제" }));
    expect(screen.queryByRole("complementary", { name: "선택한 버스" })).toBeNull();
    expect(layerSelectSpy).toHaveBeenLastCalledWith(null);
    expect(activeMap.easeTo).not.toHaveBeenCalled();
  });

  it("노선 전체 보기를 눌렀을 때만 fitBounds를 호출하고 닫을 때 원래 카메라로 복원한다", async () => {
    renderBusVehicles();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await clickBusOnMap();
    expect(activeMap.fitBounds).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "노선 전체 보기" }));
    expect(activeMap.fitBounds).toHaveBeenCalledTimes(1);

    // 줌아웃 이후 다시 노선 전체 보기를 눌러도 최초 카메라를 보존한다.
    activeMap.setCamera({
      center: { lng: 127.01, lat: 37.5 },
      zoom: 12.1,
      pitch: 0,
      bearing: 0,
      elevation: 0,
      padding: { top: 40, bottom: 40, left: 40, right: 40 },
    });
    fireEvent.click(screen.getByRole("button", { name: "노선 전체 보기" }));
    expect(activeMap.fitBounds).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "버스 선택 해제" }));
    expect(activeMap.easeTo).toHaveBeenCalledTimes(1);
    expect(activeMap.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: { lng: 127.005, lat: 37.501 },
        zoom: 16.4,
        pitch: 58,
        bearing: -15,
      }),
    );
  });
});
