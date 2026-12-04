// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { busColor, type BusLoadStatus, type BusRide } from "./bus-ride-display";
import { fixtureLeg, fixtureRide, fixtureRoute } from "./bus-ride-fixture";
import type { AccessComparison, TravelRoute } from "./travel-route";
import type { Coordinate } from "./travel-time-data";
import TravelTimeMode from "./travel-time-mode";

type MapSource = { features: { properties: Record<string, string>; geometry: { coordinates: Coordinate | Coordinate[] } }[] };
const sources = new Map<string, MapSource>();
vi.mock("react-map-gl/maplibre", () => ({
  useMap: () => ({}),
  Source: ({ id, data, children }: { id: string; data: MapSource; children: ReactNode }) => {
    sources.set(id, data);
    return children;
  },
  Layer: () => null,
  Marker: ({ children }: { children: ReactNode }) => children,
}));
const features = (id: string) => sources.get(id)!.features;

const walk: TravelRoute = { ...fixtureRoute, legs: [{ ...fixtureLeg, mode: "walk", path: [fixtureLeg.from, fixtureLeg.to] }] };
function view(status: BusLoadStatus, route: TravelRoute | null) {
  const choices: AccessComparison[] = [{ mode: "walk", route: walk }, { mode: "bus", route }];
  return <TravelTimeMode theme="light" settingsOpen={false} onClose={() => {}} busStatus={status} compareModes={() => choices} />;
}

beforeEach(() => {
  history.replaceState(null, "", "?travel=1&access=bus&od=@37.57290_126.96810,@37.57640_126.98470");
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});
afterEach(() => { cleanup(); sources.clear(); vi.unstubAllGlobals(); });

describe("버스 실노선 계약의 패널과 지도", () => {
  it("접힌 패널 요약에도 번호를 남기고 구간에 승하차·배차·추정 근거를 표시한다", () => {
    render(view("ready", fixtureRoute));
    expect(screen.getByText("버스 예시 101")).toBeTruthy();
    const list = within(screen.getByRole("list", { name: "경로 구간" }));
    expect(list.getByText("예시 101").className).toBe("travel-bus-number");
    expect(list.getByText("서울 간선")).toBeTruthy();
    expect(list.getByText("승차").parentElement?.textContent).toBe("승차 예시시장 → 하차 예시공원");
    expect(list.getByText("3개 정류장 · 대기 4분 · 차내 7분 · 배차 8분")).toBeTruthy();
    expect(list.getByText("앱 추정")).toBeTruthy();
    expect(list.getByText("정류장 연결 근사")).toBeTruthy();
  });

  it("승하차 구간의 모든 꼭짓점과 유형 색을 보존하고 앞뒤 보행만 점선용 소스에 넣는다", () => {
    render(view("ready", fixtureRoute));
    const lines = features("travel-route");
    expect(lines.map(f => [f.properties?.kind, f.properties?.mode, f.geometry.coordinates])).toEqual([
      ["access", "walk", [fixtureLeg.from, fixtureRide.board.coordinate]],
      ["bus-ride", "bus", fixtureRide.path],
      ["access", "walk", [fixtureRide.alight.coordinate, fixtureLeg.to]],
    ]);
    expect(lines[1].properties?.color).toBe(busColor(fixtureRide).light);
    expect(features("travel-bus-stops").map(f => [f.properties?.role, f.properties?.name, f.geometry.coordinates])).toEqual([
      ["승차", "예시시장", fixtureRide.board.coordinate], ["하차", "예시공원", fixtureRide.alight.coordinate],
    ]);
    fireEvent.click(screen.getByRole("button", { name: /도보 .*분/ }));
    expect(features("travel-bus-stops")).toEqual([]);
    expect(features("travel-route").map(f => f.properties?.mode)).toEqual(["walk"]);
  });

  it("두 번째 버스와 공유 정류장을 표시하고 미제공 배차는 빈 값으로 구분한다", () => {
    const next: BusRide = { ...fixtureRide, routeId: "sample-red", routeName: "예시 202", region: "gyeonggi", routeType: "직행좌석",
      board: fixtureRide.alight, alight: { id: "sample-c", name: "예시마을", coordinate: fixtureLeg.to },
      path: [fixtureRide.alight.coordinate, fixtureLeg.to], shape: "line", headwayMinutes: null };
    const leg = { ...fixtureLeg, from: fixtureRide.board.coordinate, bus: [fixtureRide, next] };
    render(view("ready", { ...fixtureRoute, legs: [leg] }));
    expect(screen.getByText("경기 직행좌석")).toBeTruthy();
    expect(screen.getByText(/배차 정보 없음/)).toBeTruthy();
    expect(screen.getAllByText("정류장 연결 근사")).toHaveLength(1);
    expect(features("travel-bus-stops").map(f => f.properties?.role)).toEqual(["승차", "승·하차", "하차"]);
    expect(features("travel-route").map(f => f.properties?.color)).toEqual([busColor(fixtureRide).light, busColor(next).light]);
  });

  it("로딩에서 도착한 경로를 표시하고 로드 실패 뒤에도 다른 수단을 선택할 수 있다", () => {
    const { rerender } = render(view("loading", null));
    expect(screen.getByRole("status").textContent).toMatch(/버스 노선 불러오는 중/);
    expect(screen.getByRole("button", { name: "버스 로딩 중" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByText(/다른 수단을 선택하세요/)).toBeNull();
    expect(features("travel-bus-stops")).toEqual([]);
    rerender(view("ready", fixtureRoute));
    expect(screen.queryByText(/불러오는 중/)).toBeNull();
    expect(screen.getByText("예시 101")).toBeTruthy();
    rerender(view("error", null));
    expect(screen.getByRole("status").textContent).toMatch(/버스 노선을 불러오지 못했습니다/);
    expect(features("travel-bus-stops")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /도보 .*분/ }));
    expect(features("travel-route").map(f => f.properties?.mode)).toEqual(["walk"]);
  });

  it("서울·경기 유형별로 간선·좌석, 지선·일반, 광역·직행, 순환·경기 마을을 구분한다", () => {
    const seoul = (routeType: string) => busColor({ region: "seoul", routeType }).light;
    const gyeonggi = (routeType: string) => busColor({ region: "gyeonggi", routeType }).light;
    const colors = ["간선", "지선", "광역", "순환"].map(seoul);
    expect(new Set(colors).size).toBe(4);
    expect(["좌석", "일반", "직행좌석", "마을"].map(gyeonggi)).toEqual(colors);
    expect(seoul("마을")).toBe(seoul("지선"));
  });
});
