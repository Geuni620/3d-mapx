// @vitest-environment jsdom
import type { ReactNode } from "react";
import { createRequire } from "node:module";
import type { LayerSpecification } from "maplibre-gl";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMPARISON_MODES, MODE_LABELS, type AccessLeg, type AccessMode, type DisplayRoute } from "./travel-access";
import { compareAvailableModes } from "./travel-access-comparison";
import type { Coordinate } from "./travel-time-data";
import { routeBounds } from "./travel-time-format";
import TravelTimeMode from "./travel-time-mode";
import { BUILDING_LAYER_ID } from "../../app/map-style";

vi.mock("./travel-access-comparison", { spy: true });
vi.mock("react-map-gl/maplibre", () => ({
  useMap: () => ({}),
  Marker: ({ children }: { children: ReactNode }) => children,
  Source: ({ id, children, data }: { id: string; children: ReactNode; data: unknown }) =>
    <>{id === "travel-route" && <output data-testid="map-route">{JSON.stringify(data)}</output>}{children}</>,
  Layer: (layer: LayerSpecification & { beforeId?: string }) => { layers.push(layer); return null; },
}));

const layers: (LayerSpecification & { beforeId?: string })[] = [];
const origin: Coordinate = [127.2, 37.7];
const station: Coordinate = [127.1, 37.6];
const exitStation: Coordinate = [127.05, 37.55];
const destination: Coordinate = [127.04, 37.55];
const stop: Coordinate = [127.21, 37.72];
const parts = [
  { label: "정류장까지 보행", seconds: 60 }, { label: "버스 대기", seconds: 120 }, { label: "버스 차내", seconds: 180 },
];
function access(mode: AccessMode, role: AccessLeg["role"], seconds: number): AccessLeg {
  const from = role === "egress" ? exitStation : origin;
  const to = role === "access" ? station : destination;
  return {
    kind: "access", mode, role, estimated: true, seconds, meters: 1000, name: "환승역",
    from, to, path: mode === "bus" ? [from, stop, to] : [from, to],
    parts: mode === "bus" ? parts : [{ label: "이동", seconds }],
    facilities: mode === "bus" ? [{ kind: "bus-stop", name: "예시 정류장", coordinate: stop }] : undefined,
  };
}

function fixture(legs: DisplayRoute["legs"], totalSeconds: number): DisplayRoute {
  return { legs, totalSeconds, breakdown: { walkAccess: 0, entry: 0, wait: 0, ride: 0, transferWalk: 0, transferWait: 0, exit: 0, walkEgress: 0 } };
}
const bus = fixture([
  access("bus", "access", 360),
  { kind: "ride", service: "2", services: ["2"], fromPlatform: "환승역", toPlatform: "하차역", stops: 2,
    waitSeconds: 60, assumedWait: false, assumedRide: false, seconds: 600, approxMeters: 0, path: [station, exitStation] },
  access("walk", "egress", 180),
], 1200);

function openTrip(mode = "auto") {
  history.replaceState(null, "", `/?od=@37.7_127.2,@37.55_127.04&year=2026&access=${mode}`);
  return render(<TravelTimeMode theme="light" settingsOpen={false} onClose={() => {}} />);
}
function modeButton(name: string) {
  return within(screen.getByRole("region", { name: "수단별 총시간" })).getByRole("button", { name: new RegExp(name) });
}
const routeDetails = () => within(screen.getByRole("tabpanel", { name: "경로" })).getByRole("list", { name: "경로 구간" });
const mapFeatures = () => JSON.parse(screen.getByTestId("map-route").textContent!).features;

beforeEach(() => {
  layers.length = 0;
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.mocked(compareAvailableModes).mockImplementation(network => COMPARISON_MODES.map(mode => {
    if (mode === "bus" || mode === "auto") return { mode, route: bus };
    const seconds = network.year === 2026 ? 1800 : network.year === 2030 ? 1500 : 1440;
    return { mode, route: mode === "car" ? null : fixture([access(mode === "car-only" ? "car" : mode, "direct", seconds)], seconds) };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("다수단 소요시간 패널과 지도", () => {
  it("일곱 수단의 총시간과 버스·지하철·도보 구간의 아이콘, 시간, 추정 배지를 표시한다", () => {
    openTrip();
    for (const mode of COMPARISON_MODES) expect(modeButton(MODE_LABELS[mode])).toBeTruthy();
    const [first, ride, last] = within(routeDetails()).getAllByRole("listitem").filter(el => el.classList.contains("travel-leg"));
    expect(first.querySelector('svg[data-mode="bus"]')).toBeTruthy();
    expect(first.textContent).toContain("6분");
    expect(ride.querySelector('svg[data-mode="rail"]')).toBeTruthy();
    expect(ride.textContent).toContain("탑승 10분");
    expect(last.querySelector('svg[data-mode="walk"]')).toBeTruthy();
    expect(last.textContent).toContain("3분");
    expect(within(routeDetails()).getAllByText("앱 추정")).toHaveLength(2);
    fireEvent.click(within(first).getByText("세부 시간"));
    expect(first.querySelector("details")?.open).toBe(true);
    expect(first.querySelector("details li:nth-child(2)")?.textContent).toBe("버스 대기2분");
    expect(mapFeatures()[0].geometry.coordinates).toEqual([origin, stop, station]);
    expect(routeBounds(bus, [])?.[1]).toEqual(stop);
    expect(screen.getByRole("img", { name: "정류장 · 예시 정류장" })).toBeTruthy();
  });

  it("수단 선택으로 패널·지도·공유 링크를 함께 바꾸고 연도를 바꿔도 같은 수단을 비교한다", () => {
    openTrip();
    for (const [name, icon] of [["자전거", "bike"], ["따릉이", "ddareungi"], ["승용차 단독", "car"]]) {
      fireEvent.click(modeButton(name));
      expect(modeButton(name).getAttribute("aria-pressed")).toBe("true");
      expect(routeDetails().querySelector(`svg[data-mode="${icon}"]`)).toBeTruthy();
      expect(mapFeatures().map((feature: { properties: { mode: string } }) => feature.properties.mode)).toEqual([icon]);
    }
    expect(screen.queryByRole("img", { name: /정류장/ })).toBeNull();
    expect(new URL(location.href).searchParams.get("access")).toBe("car-only");
    for (const [year, minutes] of [[2030, 25], [2040, 24]]) {
      fireEvent.click(screen.getByRole("radio", { name: new RegExp(String(year)) }));
      expect(screen.getByText(`${year}년 예상 · 승용차 단독`)).toBeTruthy();
      expect(modeButton("승용차 단독").textContent).toContain(`${minutes}분`);
      expect(routeDetails().textContent).toContain(`${minutes}분`);
      expect(new URL(location.href).searchParams.get("year")).toBe(String(year));
    }
    expect(compareAvailableModes).toHaveBeenCalledTimes(3);
  });

  it("선택한 수단만 불가능한 연도에는 다른 수단을 선택할 수 있다", () => {
    const car = fixture([access("car", "access", 180), bus.legs[1]], 840);
    vi.mocked(compareAvailableModes).mockImplementation(network => COMPARISON_MODES.map(mode => ({
      mode, route: mode === "car" ? network.year === 2026 ? car : null : bus,
    })));
    openTrip("car");
    expect(screen.getByText("승용차 → 지하철")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /2030/ }));
    expect(screen.queryByText(/경로 없음/)).toBeNull();
    expect(screen.getByText(/승용차 P&R 이용 불가/)).toBeTruthy();
    expect((modeButton("승용차 P&R") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(modeButton("버스"));
    expect(routeDetails().querySelector('svg[data-mode="bus"]')).toBeTruthy();
  });

  it("기존 경로 레이어 순서를 유지하고 접근선의 다섯 대시를 지도 스타일로 평가한다", () => {
    openTrip();
    const routeLayers = layers.filter(layer => layer.id.startsWith("travel-route-"));
    expect(routeLayers.map(layer => layer.id)).toEqual(["travel-route-casing", "travel-route-line", "travel-route-walk", "travel-route-flow"]);
    expect(routeLayers.every(layer => layer.beforeId === BUILDING_LAYER_ID)).toBe(true);
    const accessLayer = routeLayers[2];
    if (accessLayer.type !== "line") throw new Error("접근선 레이어 누락");
    const spec = createRequire(createRequire(import.meta.url).resolve("maplibre-gl"))("@maplibre/maplibre-gl-style-spec");
    const dash = spec.normalizePropertyExpression(accessLayer.paint?.["line-dasharray"], spec.latest.paint_line["line-dasharray"]);
    const patterns = ["walk", "bike", "ddareungi", "bus", "car"].map(mode =>
      dash.evaluate({ zoom: 12 }, { type: 2, properties: { mode } }));
    expect(patterns[0]).toEqual([0.2, 1.8]);
    expect(new Set(patterns.map(pattern => JSON.stringify(pattern))).size).toBe(5);
  });

  it("시설은 엔진이 명시한 위치만 대여소·주차 지점으로 한 번씩 표시한다", () => {
    const bike = access("ddareungi", "access", 180);
    const parking = access("car", "egress", 240);
    const dock = { kind: "bike-station" as const, name: "예시 대여소", coordinate: station };
    bike.facilities = [dock, dock];
    parking.facilities = [{ kind: "parking", name: "예시 환승주차장", coordinate: exitStation }];
    vi.mocked(compareAvailableModes).mockReturnValue([{ mode: "auto", route: fixture([bike, parking], 420) }]);
    openTrip();
    expect(screen.getAllByRole("img", { name: /대여소/ })).toHaveLength(1);
    expect(screen.getByRole("img", { name: "주차 지점 · 예시 환승주차장" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: /정류장/ })).toBeNull();
  });

  it("일곱 수단 모두 실패했을 때만 경로 없음을 표시한다", () => {
    vi.mocked(compareAvailableModes).mockReturnValue(COMPARISON_MODES.map(mode => ({ mode, route: null })));
    openTrip();
    expect(screen.getByText(/어느 수단으로도/).textContent).toContain("경로 없음");
    expect(mapFeatures()).toEqual([]);
  });

  it("미연결 수단이나 도착지 미선택은 경로 없음으로 처리하지 않는다", () => {
    vi.mocked(compareAvailableModes).mockReturnValue([{ mode: "auto", route: null }]);
    openTrip();
    expect(screen.queryByText(/경로 없음/)).toBeNull();
    expect(modeButton("버스").textContent).toContain("미연결");
    fireEvent.click(screen.getByRole("button", { name: "다시 선택" }));
    expect(screen.queryByRole("region", { name: "수단별 총시간" })).toBeNull();
    expect(screen.queryByText(/경로 없음/)).toBeNull();
  });
});
