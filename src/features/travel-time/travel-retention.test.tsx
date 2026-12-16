// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTrainClock, TrainClock } from "../../app/train-clock";
import { loadTestBuses } from "./bus-test-fixture";
import * as busLoader from "./load-bus-network";
import { REGIONAL_LINES, REGIONAL_TIMINGS } from "./travel-regional";
import { evaluateCandidates, sharedDestination } from "./travel-compare";
import { buildTravelNetwork, TIME_BANDS } from "./travel-network";
import {
  addCandidate,
  clearRecentTrips,
  loadCandidates,
  loadRecentTrips,
  MAX_CANDIDATES,
  removeCandidate,
  replaceCandidates,
  saveRecentTrip,
  tripKey,
} from "./travel-storage";
import { BASE_GRAPH, FUTURE_LINES } from "./travel-time-data";
import TravelTimeMode from "./travel-time-mode";
import { TRAVEL_YEARS } from "./travel-years";

vi.mock("react-map-gl/maplibre", () => ({
  useMap: () => ({}),
  Marker: ({ children }: { children: ReactNode }) => <div data-testid="map-marker">{children}</div>,
  Source: ({ children }: { children: ReactNode }) => children,
  Layer: () => null,
}));

function renderTravelMode(search = "?travel=1") {
  history.replaceState(null, "", search);
  const clock = createTrainClock({ readWall: () => Date.UTC(2026, 11, 4, 0), reduced: true, replaceTime: () => {} });
  return render(
    <TrainClock.Provider value={clock}>
      <TravelTimeMode theme="light" settingsOpen={false} onClose={() => {}} />
    </TrainClock.Provider>,
  );
}

function mockGeolocation(result: { coords: { longitude: number; latitude: number } } | { errorCode: number }) {
  const getCurrentPosition = vi.fn((onSuccess: PositionCallback, onError?: PositionErrorCallback | null) => {
    if ("coords" in result) {
      onSuccess({
        coords: {
          longitude: result.coords.longitude,
          latitude: result.coords.latitude,
          accuracy: 25,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      });
    } else {
      onError?.({
        code: result.errorCode,
        message: "geo error",
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      });
    }
  });
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  });
  return getCurrentPosition;
}

beforeAll(async () => {
  await loadTestBuses();
});

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.spyOn(busLoader, "loadBusShapes").mockResolvedValue(false);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("소요시간 로컬 저장소", () => {
  it("최근 구간은 중복을 제거해 최신순 최대 6건까지 유지하고 지울 수 있다", () => {
    const stations = ["상계", "별내", "고덕", "인덕원", "광명", "수원", "판교"];
    for (const station of stations) {
      saveRecentTrip({
        origin: { kind: "station", complex: station },
        destination: { kind: "station", complex: "삼성" },
        originLabel: station,
        destinationLabel: "삼성",
      });
    }
    const afterSeven = loadRecentTrips();
    expect(afterSeven).toHaveLength(6);
    expect(afterSeven[0].originLabel).toBe("판교");
    expect(afterSeven.some(item => item.originLabel === "상계")).toBe(false);

    saveRecentTrip({
      origin: { kind: "station", complex: "고덕" },
      destination: { kind: "station", complex: "삼성" },
      originLabel: "고덕",
      destinationLabel: "삼성",
    });
    const reordered = loadRecentTrips();
    expect(reordered).toHaveLength(6);
    expect(reordered[0].originLabel).toBe("고덕");

    expect(clearRecentTrips()).toEqual([]);
    expect(loadRecentTrips()).toEqual([]);
  });

  it("후보 비교는 추가 순서를 유지하며 최대 4건 제한·삭제·교체·손상 JSON 복구를 처리한다", () => {
    const origins = ["상계", "인덕원", "고덕", "별내", "광명"];
    for (const origin of origins) {
      addCandidate({
        origin: { kind: "station", complex: origin },
        destination: { kind: "station", complex: "삼성" },
        originLabel: origin,
        destinationLabel: "삼성",
      });
    }
    expect(loadCandidates()).toHaveLength(MAX_CANDIDATES);
    expect(loadCandidates().map(item => item.originLabel)).toEqual(["상계", "인덕원", "고덕", "별내"]);

    const idToRemove = tripKey({ kind: "station", complex: "인덕원" }, { kind: "station", complex: "삼성" });
    expect(removeCandidate(idToRemove).map(item => item.originLabel)).toEqual(["상계", "고덕", "별내"]);

    localStorage.setItem("3d-mapx:travel-candidates:v1", "{broken");
    expect(loadCandidates()).toEqual([]);

    const replaced = replaceCandidates([
      {
        origin: { kind: "station", complex: "광명" },
        destination: { kind: "station", complex: "여의도" },
        originLabel: "광명",
        destinationLabel: "여의도",
      },
    ]);
    expect(replaced).toHaveLength(1);
    expect(loadCandidates()[0].originLabel).toBe("광명");
  });
});

describe("후보 비교 계산", () => {
  it("삼성 출근 후보 3곳을 2026~2040 연도별로 평가하고 최단·최대 단축을 판정한다", () => {
    const networks = TRAVEL_YEARS.map(year =>
      buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, year, TIME_BANDS[0], REGIONAL_LINES, REGIONAL_TIMINGS),
    );
    const candidates = replaceCandidates(
      ["상계", "인덕원", "고덕"].map(name => ({
        origin: { kind: "station" as const, complex: name },
        destination: { kind: "station" as const, complex: "삼성" },
        originLabel: name,
        destinationLabel: "삼성",
      })),
    );
    expect(sharedDestination(candidates)?.label).toBe("삼성");

    const rows = evaluateCandidates(candidates, networks, 2035, busLoader.getBusNetwork(), {});
    expect(rows).toHaveLength(3);
    expect(rows.some(row => row.isFastestSelected)).toBe(true);
    expect(rows.some(row => row.isLargestGain)).toBe(true);

    const sanggye = rows.find(row => row.trip.originLabel === "상계")!;
    expect(sanggye.years.map(item => item.year)).toEqual([2026, 2030, 2035, 2040]);
    expect(sanggye.futureLines2040).toContain("GTX-C");
    expect(sanggye.deltaSeconds).toBeLessThan(-1000);
  });
});

describe("2클릭 진단 · 최근 기록 · 후보 비교 UI", () => {
  it("현재 위치로 출발하고 주요 업무지구 1클릭으로 경로를 계산하며 최근 기록에 저장·복원한다", () => {
    mockGeolocation({ coords: { longitude: 127.0612, latitude: 37.6545 } });
    renderTravelMode();

    fireEvent.click(screen.getByRole("button", { name: "현재 위치로 출발" }));
    const hubs = screen.getByRole("group", { name: "주요 업무지구" });
    fireEvent.click(within(hubs).getByRole("button", { name: "강남" }));

    expect(screen.getByText("현재 위치")).toBeTruthy();
    expect(screen.getByText("강남")).toBeTruthy();
    expect(screen.getByText(/2026년 예상 · 자동 최적/)).toBeTruthy();
    expect(loadRecentTrips()[0]).toMatchObject({ originLabel: "현재 위치", destinationLabel: "강남" });

    fireEvent.click(screen.getByRole("button", { name: "다시 선택" }));
    const recentList = screen.getByRole("list", { name: "최근 확인한 구간" });
    fireEvent.click(within(recentList).getByRole("button", { name: /현재 위치 → 강남/ }));
    expect(screen.getByText(/2026년 예상 · 자동 최적/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "다시 선택" }));
    fireEvent.click(screen.getByRole("button", { name: "기록 지우기" }));
    expect(screen.queryByRole("list", { name: "최근 확인한 구간" })).toBeNull();
  });

  it("수도권 밖 좌표면 안내 문구를 보여 주고 출발지를 설정하지 않는다", () => {
    mockGeolocation({ coords: { longitude: 129.0756, latitude: 35.1796 } });
    renderTravelMode();

    fireEvent.click(screen.getByRole("button", { name: "현재 위치로 출발" }));
    expect(screen.getByRole("status").textContent).toContain("수도권 범위 밖");
    expect(screen.queryByRole("group", { name: "주요 업무지구" })).toBeNull();
  });

  it("후보 비교 탭에서 예시 세트를 불러오고 연도 전환·후보 선택·삭제 후에도 저장 상태를 유지한다", () => {
    const view = renderTravelMode();

    fireEvent.click(screen.getByRole("tab", { name: /^후보 비교/ }));
    fireEvent.click(screen.getByRole("button", { name: /삼성 출근/ }));

    const list = screen.getByRole("list", { name: "후보지 비교 목록" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getByText("최단")).toBeTruthy();
    expect(within(list).getByText("최대 단축")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: /2035/ }));
    expect(screen.getByText("비교 3/4 · 대표 수단 기준")).toBeTruthy();
    // 활성 출발지(상계)를 제외한 2개 후보 핀 + 출발/도착 핀이 지도에 올라간다.
    expect(screen.getAllByRole("button", { name: /^(인덕원|고덕)/ }).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(within(list).getByRole("button", { name: /^인덕원.*역 간 철도/ }));
    expect(document.querySelector(".travel-journey h3")?.textContent).toContain("인덕원→삼성");

    fireEvent.click(screen.getByRole("button", { name: "고덕 → 삼성 비교에서 삭제" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("tab", { name: /후보 비교/ }).textContent).toContain("2");

    view.unmount();
    renderTravelMode();
    fireEvent.click(screen.getByRole("tab", { name: /^후보 비교/ }));
    expect(within(screen.getByRole("list", { name: "후보지 비교 목록" })).getAllByRole("listitem")).toHaveLength(2);
  });
});
