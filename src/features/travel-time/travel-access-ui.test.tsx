// @vitest-environment jsdom
import type { ReactNode } from "react";
import { createRequire } from "node:module";
import { gunzipSync } from "node:zlib";
import type { LayerSpecification } from "maplibre-gl";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { busFile, busShapeFile, loadTestBuses } from "./bus-test-fixture";
import * as busLoader from "./load-bus-network";
import { BusNetwork } from "./bus-network";
import { createTrainClock, TrainClock } from "../../app/train-clock";
import TravelTimeMode from "./travel-time-mode";
import type { Coordinate } from "./travel-time-data";

// WebGL만 대체하고 엔진 호출부터 패널과 지도 소스 갱신까지 실제 경로로 검증한다.
const layers: (LayerSpecification & { beforeId?: string })[] = [];
type RouteFeature = {
  properties: { mode?: string; color?: string; role?: string; name?: string };
  geometry: { coordinates: Coordinate[] | Coordinate };
};
let features: RouteFeature[] = [];
let busStops: RouteFeature[] = [];
vi.mock("react-map-gl/maplibre", () => ({
  useMap: () => ({}),
  Marker: ({ children }: { children: ReactNode }) => children,
  Source: ({ id, children, data }: { id: string; children: ReactNode; data: { features: RouteFeature[] } }) => {
    if (id === "travel-route") features = data.features;
    if (id === "travel-bus-stops") busStops = data.features;
    return children;
  },
  Layer: (layer: LayerSpecification & { beforeId?: string }) => { layers.push(layer); return null; },
}));

const paju = "@37.75000_126.69000,@37.55700_126.97270";
function openTrip(od: string, mode?: string, year = "2026") {
  const params = new URLSearchParams({ travel: "1", od, year });
  if (mode) params.set("access", mode);
  history.replaceState(null, "", "?" + params);
  const clock = createTrainClock({readWall:()=>Date.UTC(2026,11,4,0),reduced:true,replaceTime:()=>{}});
  return render(<TrainClock.Provider value={clock}><TravelTimeMode theme="light" settingsOpen={false} onClose={() => {}} /></TrainClock.Provider>);
}
const choices = () => within(screen.getByRole("region", { name: "수단별 총시간" }));
const button = (name: string | RegExp) => choices().getByRole("button", { name });
const legs = () => screen.getByRole("list", { name: "경로 구간" });
const modes = () => features.map(feature => feature.properties.mode);
const delta = () => document.querySelector(".travel-delta")!;
const cards = () => [...document.querySelectorAll<HTMLButtonElement>(".travel-mode-options button")];
const cardModes = () => cards().map(card => card.dataset.mode!);
const pressed = () => cards().filter(card => card.getAttribute("aria-pressed") === "true").map(card => card.dataset.mode);
const cardMinutes = (mode: string) => {
  const value = cards().find(card => card.dataset.mode === mode)?.querySelector("b")?.textContent?.match(/^(\d+)분$/);
  return value ? Number(value[1]) : undefined;
};
const totalMinutes = () => Number(document.querySelector(".travel-total strong > span")!.textContent);

beforeEach(() => {
  layers.length = 0;
  features = [];
  busStops = [];
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.spyOn(busLoader, "loadBusShapes").mockResolvedValue(false);
});
beforeAll(async () => { await loadTestBuses(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("실제 엔진의 다수단 소요시간 패널과 지도", () => {
  it("같은 화면에서 형상이 늦게 도착하면 도로로 바꾸고 정류장·차내 시간은 유지한다", async () => {
    const buses = new BusNetwork(JSON.parse(gunzipSync(busFile()).toString()));
    vi.spyOn(busLoader, "getBusNetwork").mockReturnValue(buses);
    let finish!: (applied: boolean) => void;
    vi.mocked(busLoader.loadBusShapes).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    openTrip("@37.55566_126.91065,@37.55062_126.91500", "bus");
    const before = features.find(f=>f.properties.mode==="bus")!.geometry.coordinates;
    const stops = busStops;
    const time = within(legs()).getByText(/3개 정류장 · 대기/).textContent!;
    expect(within(legs()).getByText("정류장 연결 근사")).toBeTruthy();
    // 공공누리 제1유형 형상의 출처는 그 형상을 그린 경로의 계산 근거에만 남는다.
    const credit = () => {
      fireEvent.click(screen.getByRole("tab", { name: "계산 근거" }));
      const text = screen.getByRole("tabpanel", { name: "계산 근거" }).querySelector(".travel-credit")?.textContent;
      fireEvent.click(screen.getByRole("tab", { name: "경로" }));
      return text;
    };
    expect(credit()).toBeUndefined();
    await act(async () => { finish(buses.attachShapes(JSON.parse(gunzipSync(busShapeFile()).toString()))); });
    expect(within(legs()).getByText("도로 형상")).toBeTruthy();
    expect(within(legs()).getByText(time)).toBeTruthy();
    expect(features.find(f=>f.properties.mode==="bus")!.geometry.coordinates.length).toBeGreaterThan(before.length);
    expect(busStops).toEqual(stops);
    expect(credit()).toContain("공공누리 제1유형");
  });

  it("파주의 일곱 총시간을 표시하고 버스·GTX-A·도보 구간에 아이콘, 시간, 추정 근거를 붙인다", () => {
    openTrip(paju);
    expect(choices().getAllByRole("button").map(item => item.textContent)).toEqual([
      "자동 최적60분", "대중교통 통합173분", "도보·철도이용 불가", "자전거이용 불가", "따릉이이용 불가", "버스173분", "환승주차60분", "승용차 단독69분",
    ]);
    expect(modes()).toEqual(["rail"]);
    fireEvent.click(button("버스 173분"));
    expect(modes()).toEqual(["bus", "rail", "rail"]);
    expect(features[0].geometry.coordinates.length).toBeGreaterThan(20);
    expect(legs().querySelector('svg[data-mode="bus"]')).toBeTruthy();
    expect(legs().textContent).toContain("탑승 13분");
    expect(within(legs()).getAllByText("앱 추정")).toHaveLength(3);
    const summary = within(legs()).getAllByText("세부 시간")[0];
    fireEvent.click(summary);
    const details = summary.closest("details")!;
    expect(details.open).toBe(true);
    expect(details.textContent).toContain("77-2번 탑승");
    expect(details.textContent).toContain("버스 대기70분");
    expect(busStops.map(stop => stop.properties.name)).toEqual(["송촌리종점", "순달교"]);
  });

  it("버스망 로딩을 알리고 실패하면 다른 수단을 유지하며 재시도 뒤 같은 OD를 다시 계산한다", async () => {
    const buses = busLoader.getBusNetwork()!;
    const current = vi.spyOn(busLoader, "getBusNetwork").mockReturnValue(undefined);
    let fail!: (error: Error) => void;
    const pending = new Promise<BusNetwork>((_, reject) => { fail = reject; });
    const load = vi.spyOn(busLoader, "loadBusNetwork").mockReturnValueOnce(pending).mockResolvedValueOnce(buses);
    try {
      openTrip(paju, "bus");
      expect(screen.getByText(/버스 노선을 불러오는 중/)).toBeTruthy();
      expect(busStops).toEqual([]);
      expect(screen.queryByText(/버스 이용 불가/)).toBeNull();
      await act(async () => { fail(new Error("offline")); });
      expect(button("승용차 단독 69분")).toBeTruthy();
      current.mockReturnValue(buses);
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" })); });
      expect(button("버스 173분").getAttribute("aria-pressed")).toBe("true");
      expect(busStops.map(stop => stop.properties.role)).toEqual(["승차", "하차"]);
    } finally { current.mockRestore(); load.mockRestore(); }
  });

  it.each([
    { od: "@37.60684_126.96920,@37.56077_126.98925", number: "1711", type: "서울 지선", color: "#21783d",
      board: "평창동주민센터", alight: "경복궁역2번출구", start: [126.96957, 37.60661], end: [126.9722, 37.57704],
      count: 11, times: "10개 정류장 · 대기 4분 · 탑승 15분 · 배차 7분" },
    { od: "@37.64000_127.30000,@37.55700_126.97270", number: "M2316", type: "경기 광역급행", color: "#b52f3d",
      board: "이안.청구아파트", alight: "마석가구공단.천마산스키장입구", start: [127.30348, 37.64125], end: [127.28343, 37.65717],
      count: 5, times: "4개 정류장 · 대기 9분 · 탑승 7분 · 배차 17.5분" },
    { od: "@37.55566_126.91065,@37.55062_126.91500", number: "271", type: "서울 간선", color: "#2668ab",
      board: "기업은행서교동지점(최규하대통령가옥)", alight: "합정역4번출구", start: [126.9109, 37.55487], end: [126.91531, 37.55022],
      count: 4, times: "3개 정류장 · 대기 3분 · 탑승 2분 · 배차 6분" },
  ])("$number 실제 노선의 배지·시간·승하차 마커와 탑승·보행 좌표를 표시한다", trip => {
    openTrip(trip.od, "bus");
    const list = within(legs());
    expect(list.getByText(trip.number).className).toBe("travel-bus-number");
    expect(list.getByText(trip.type)).toBeTruthy();
    expect(list.getByText(trip.times)).toBeTruthy();
    // 걸리는 시간은 정수 분이고, 세부 시간의 합은 구간 시간과 같다.
    const busLeg = legs().querySelector('.travel-leg[data-mode="bus"]')!;
    const parts = [...busLeg.querySelectorAll(".travel-leg-parts li span:last-child")].map(item => item.textContent!);
    expect(parts.every(text => /^\d+분$/.test(text))).toBe(true);
    expect(parts.reduce((sum, text) => sum + parseInt(text), 0)).toBe(parseInt(busLeg.querySelector(".travel-leg-time")!.textContent!));
    expect(list.getByText("정류장 연결 근사")).toBeTruthy();
    expect(list.getAllByText("앱 추정").length).toBeGreaterThan(0);
    expect(busStops.map(stop => [stop.properties.role, stop.properties.name, stop.geometry.coordinates])).toEqual([
      ["승차", trip.board, trip.start], ["하차", trip.alight, trip.end],
    ]);
    const bus = features.find(feature=>feature.properties.mode==="bus")!;
    expect(modes()).not.toContain("walk");
    expect(bus.properties.color).toBe(trip.color);
    expect(bus.geometry.coordinates.length).toBe(trip.count);
    expect(bus.geometry.coordinates[0]).toEqual(trip.start);
    expect(bus.geometry.coordinates.at(-1)).toEqual(trip.end);
    fireEvent.click(choices().getByRole("button", { name: /승용차 단독/ }));
    expect(busStops).toEqual([]);
  });

  it("승용차 단독 선택 시 철도가 사라지고 연도를 바꿔도 같은 선택을 공유한다", () => {
    openTrip(paju);
    fireEvent.click(button("승용차 단독 69분"));
    expect(modes()).toEqual([]);
    expect(screen.getByText(/일부 구간의 도로 경로를 확인할 수 없습니다/)).toBeTruthy();
    for (const year of [2030, 2035, 2040]) {
      fireEvent.click(screen.getByRole("radio", { name: new RegExp(String(year)) }));
      expect(screen.getByText(`${year}년 예상 · 승용차 단독`)).toBeTruthy();
      expect(delta().textContent).toBe("2026 대비변화 없음· 철도 개통과 무관");
      expect(button("승용차 단독 69분").getAttribute("aria-pressed")).toBe("true");
      const url = new URL(location.href);
      expect(url.searchParams.get("access")).toBe("car-only");
      expect(url.searchParams.get("year")).toBe(String(year));
    }
  });

  it("출발지와 수단을 유지한 채 2040년 GTX-B 경로를 지도와 목록에 반영한다", () => {
    openTrip("@37.64000_127.30000,@37.55700_126.97270", "bus");
    expect(button("버스 102분").getAttribute("aria-pressed")).toBe("true");
    expect(legs().textContent).toContain("경춘선");
    const before = features;
    fireEvent.click(screen.getByRole("radio", { name: /2040/ }));
    expect(button("버스 75분").getAttribute("aria-pressed")).toBe("true");
    expect(legs().textContent).toContain("GTX-B");
    expect(features).not.toEqual(before);
  });

  it("따릉이의 양 끝 보행과 대여·반납 지점을 표시하고 개인 자전거로 바꾸면 지운다", () => {
    openTrip("@37.57040_126.88000,공덕", "ddareungi");
    expect(modes()).toEqual(["rail"]);
    expect(screen.getAllByRole("img", { name: "따릉이 대여소" })).toHaveLength(2);
    expect(legs().querySelector('svg[data-mode="ddareungi"]')).toBeTruthy();
    fireEvent.click(button("자전거 27분"));
    expect(legs().querySelector('svg[data-mode="bike"]')).toBeTruthy();
    expect(modes()).toEqual(["rail"]);
    expect(screen.queryByRole("img", { name: "따릉이 대여소" })).toBeNull();
  });

  it("선택 수단만 불가능할 때 대체 수단을 고를 수 있고 도착지 미선택 시 빈 경로 경고를 숨긴다", () => {
    openTrip(paju, "walk");
    expect(screen.queryByText(/경로 없음/)).toBeNull();
    expect(screen.getByText(/도보·철도 이용 불가 · 다른 수단/)).toBeTruthy();
    fireEvent.click(button("버스 173분"));
    expect(legs().textContent).toContain("GTX-A");
    fireEvent.click(screen.getByRole("button", { name: "다시 선택" }));
    expect(screen.queryByRole("region", { name: "수단별 총시간" })).toBeNull();
    expect(screen.queryByText(/경로 없음/)).toBeNull();
  });

  it("모든 수단이 연결되지 않는 역은 경로 없음으로 안내한다", () => {
    openTrip("@37.75000_126.69000,미등록역");
    expect(screen.getByText(/경로 없음 · 선택한 역/)).toBeTruthy();
    expect(choices().getAllByRole("button").every(item => item.hasAttribute("disabled"))).toBe(true);
    expect(features).toEqual([]);
  });

  it("동작 줄이기에서는 재생을 누르면 중간 애니메이션 없이 실제 2040 결과를 선택한다", () => {
    openTrip("별내,상봉");
    fireEvent.click(screen.getByRole("button", {name:"연도 흐름 재생"}));
    expect(screen.getByRole("radio", {name:/2040/}).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("button", {name:"연도 흐름 재생"}).getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText(/개통 반영 ·/)).toBeNull();
  });

  it("결과 한 줄은 줄어든 시간의 원인 노선과 변화 없음의 이유를 연도에 맞춰 보인다", () => {
    openTrip("상계,삼성");
    expect(delta().textContent).toBe("비교 기준· 현재 운행 노선");
    fireEvent.click(screen.getByRole("radio", { name: /2035/ }));
    expect(delta().textContent).toMatch(/^2026 대비−\d+분· GTX-C 개통$/);
    cleanup();
    openTrip("상계,광화문");
    fireEvent.click(screen.getByRole("radio", { name: /2040/ }));
    expect(delta().textContent).toBe("2026 대비변화 없음· 개통 노선을 타도 빠르지 않음");
  });

  it("상계–삼성 타임라인 눈금은 같은 시간대·수단의 세 경로 결과를 사용한다", () => {
    openTrip("상계,삼성");
    expect(screen.getByRole("radio",{name:/2026.*54분/})).toBeTruthy();
    expect(screen.getByRole("radio",{name:/2030.*51분/})).toBeTruthy();
    expect(screen.getByRole("radio",{name:/2035.*30분/})).toBeTruthy();
    expect(screen.getByRole("radio",{name:/2040.*30분/})).toBeTruthy();
  });

  it("2040년 계산 근거는 이 경로가 쓴 값을 상태별 소제목 아래 이름·값 한 줄로 보이고 내부 분류 가정값은 앱 추정으로 보인다", () => {
    const error = vi.spyOn(console, "error");
    openTrip("상계,삼성");
    fireEvent.click(screen.getByRole("radio", { name: /2040/ }));
    fireEvent.click(screen.getByRole("tab", { name: "계산 근거" }));
    const basis = screen.getByRole("tabpanel", { name: "계산 근거" });
    const used = within(basis).getByRole("region", { name: "이 경로가 쓴 값" });
    expect(used.closest("details")).toBeNull();
    expect(basis.firstElementChild).toBe(used);
    // 상태는 행마다 배지로 반복하지 않고 소제목 한 번으로 알린다. 소제목은 목록의 이름이 된다.
    const titles = ["공표 자료", "논문 가정", "앱 추정"];
    const lists = within(used).getAllByRole("list");
    expect(lists).toEqual(titles.map(name => within(used).getByRole("list", { name })));
    expect(within(used).queryByText("가정값")).toBeNull();
    expect(basis.querySelector(".travel-badge")).toBeNull();
    const rows = lists.flatMap(list => within(list).getAllByRole("listitem"));
    // 한 행은 이름과 값뿐이고 인용 문단과 출처 링크는 없다.
    for (const row of rows) {
      expect([...row.children].map(child => child.tagName)).toEqual(["SPAN", "B"]);
      expect(row.querySelector("p, a")).toBeNull();
    }
    const usedLabels = rows.map(row => row.querySelector("span")!.textContent);
    // 탄 장래선(GTX-C)의 값은 보이고, 타지 않은 장래선(동북선)의 값은 탭 어디에도 없다.
    expect(usedLabels.some(label => label?.startsWith("GTX"))).toBe(true);
    basis.querySelectorAll("details").forEach(details => { details.open = true; });
    expect(within(basis).queryByText("동북선 표정속도")).toBeNull();
    expect(error.mock.calls.some(call => String(call[0]).includes("same key"))).toBe(false);
  });

  it("계산 근거 탭은 저장소 문서 링크 하나와 그해까지 더해진 노선을 개통 연도별로 두고 운행 중인 노선은 한 줄로 줄인다", () => {
    openTrip("상계,삼성");
    fireEvent.click(screen.getByRole("radio", { name: /2040/ }));
    fireEvent.click(screen.getByRole("tab", { name: "계산 근거" }));
    const basis = screen.getByRole("tabpanel", { name: "계산 근거" });
    basis.querySelectorAll("details").forEach(details => { details.open = true; });
    const links = [...basis.querySelectorAll("a")];
    expect(links).toHaveLength(1);
    expect(within(basis).getByRole("link", { name: /^계산 방법과 출처.*새 탭/ })).toBe(links[0]);
    expect(links[0].getAttribute("href")).toMatch(/\/docs\/travel-time-model\.md$/);
    expect(links[0].getAttribute("target")).toBe("_blank");
    expect(basis.lastElementChild).toBe(links[0]);
    expect([...basis.querySelectorAll("summary")].map(summary => summary.textContent)).toEqual(["2040년 반영 노선"]);
    expect(within(basis).getByRole("checkbox", { name: "착공 전 노선도 지도에 표시" })).toBeTruthy();
    const included = basis.querySelector(".travel-included")!;
    expect(included.querySelector("[data-used]")?.textContent).toContain("GTX-C");
    // 더해진 노선이 개통 연도 순으로 먼저 오고, 운행 중인 노선은 개별 이름 없이 한 줄, 계산 제외 노선이 마지막이다.
    const terms = [...included.querySelectorAll("dt")].map(term => term.firstChild!.textContent);
    const years = terms.slice(0, terms.indexOf("운행 중")).map(Number);
    expect(years.length).toBeGreaterThan(0);
    expect(years).toEqual([...years].sort((a, b) => a - b));
    expect(terms.slice(terms.indexOf("운행 중"))).toEqual(["운행 중", "계산 제외"]);
    expect(within(included as HTMLElement).queryByText("1호선")).toBeNull();
    // 같은 해 노선이 모두 지연 위험이면 그 해에 한 번만 적는다.
    const risks = [...included.querySelectorAll(".travel-delay-risk")];
    expect(risks.length).toBeGreaterThan(0);
    for (const risk of risks) expect(risk.closest("dt")).not.toBeNull();
    // 2026년은 더해진 노선이 없어 운행 중인 노선 한 줄만 남는다.
    fireEvent.click(screen.getByRole("radio", { name: /2026/ }));
    basis.querySelectorAll("details").forEach(details => { details.open = true; });
    expect([...basis.querySelectorAll(".travel-included dt")].map(term => term.textContent)).toEqual(["운행 중"]);
  });

  it("역과 역을 지정하면 철도가 기본이고 해당 없는 수단은 그리지 않으며 명시적인 선택은 URL에 보존한다", () => {
    openTrip("별내,상봉");
    expect(button("역 간 철도 21분").getAttribute("aria-pressed")).toBe("true");
    expect(modes()).toEqual(["rail"]);
    expect(cardModes()).toEqual(["walk", "bus", "car-only"]);
    expect(new URL(location.href).searchParams.get("access")).toBeNull();
    fireEvent.click(choices().getByRole("button", { name: /승용차 단독/ }));
    expect(new URL(location.href).searchParams.get("access")).toBe("car-only");
    expect(choices().getByRole("button", { name: /승용차 단독/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("2026년 예상 · 승용차 단독")).toBeTruthy();
  });

  it("역 쌍에서 더 빠른 도로 수단이 있어도 대표는 역 간 철도이고 연도별 값도 철도 경로를 따른다", () => {
    openTrip("청량리,삼성");
    for (const year of [2026, 2035]) {
      fireEvent.click(screen.getByRole("radio", { name: new RegExp(String(year)) }));
      expect(pressed()).toEqual(["walk"]);
      expect(screen.getByText(`${year}년 예상 · 역 간 철도`)).toBeTruthy();
      expect(totalMinutes()).toBe(cardMinutes("walk"));
      expect(screen.getByRole("radio", { checked: true }).textContent).toBe(`${year}${totalMinutes()}분`);
    }
  });

  it("예전 링크의 역 쌍 자동 최적 선택은 역 간 철도로 보이고 URL에서도 뺀다", () => {
    openTrip("별내,상봉", "auto");
    expect(pressed()).toEqual(["walk"]);
    expect(new URL(location.href).searchParams.get("access")).toBeNull();
  });

  it("지점 쌍의 첫 대표 숫자는 고를 수 있는 수단 중 가장 빠른 값이고 경로·연도 값도 같은 수단을 따른다", () => {
    openTrip("@37.64400_127.12500,@37.49900_127.03000");
    expect(cardModes()).toEqual(["auto", "transit", "walk", "bike", "ddareungi", "bus", "car", "car-only"]);
    expect(button(/도보·철도 \d+분/).hasAttribute("disabled")).toBe(false);
    expect(button(/대중교통 통합 \d+분/).hasAttribute("disabled")).toBe(false);
    expect(pressed()).toEqual(["auto"]);
    const fastest = Math.min(...cardModes().flatMap(mode => cardMinutes(mode) ?? []));
    expect(totalMinutes()).toBe(fastest);
    expect(cardMinutes("auto")).toBe(fastest);
    expect(screen.getByText("2026년 예상 · 자동 최적")).toBeTruthy();
    expect(screen.getByRole("radio", { checked: true }).textContent).toBe(`2026${fastest}분`);
    expect(legs().textContent!.length).toBeGreaterThan(0);
    expect(new URL(location.href).searchParams.get("access")).toBeNull();
  });

  it("지점 쌍에서 수단을 직접 고르면 링크로 다시 열어도 그 수단을 대표로 유지한다", () => {
    openTrip("@37.64400_127.12500,@37.49900_127.03000");
    fireEvent.click(button(/도보·철도/));
    const walk = cardMinutes("walk");
    expect(totalMinutes()).toBe(walk);
    expect(new URL(location.href).searchParams.get("access")).toBe("walk");
    cleanup();
    openTrip("@37.64400_127.12500,@37.49900_127.03000", "walk");
    expect(pressed()).toEqual(["walk"]);
    expect(totalMinutes()).toBe(walk);
    expect(screen.getByText("2026년 예상 · 도보·철도")).toBeTruthy();
  });

  it("역에서 출발하면 출발 쪽에만 붙는 환승주차를 그리지 않고 도착 쪽 수단은 남긴다", () => {
    openTrip("공덕,@37.57040_126.88000");
    expect(cardModes()).toEqual(["auto", "transit", "walk", "bike", "ddareungi", "bus", "car-only"]);
    expect(pressed()).toEqual(["auto"]);
  });

  it("선택한 경로의 출발색과 도착색을 MapLibre 선형 진행률로 연결한다", () => {
    openTrip("별내,상봉");
    const line = layers.find(layer=>layer.id==="travel-leg-0-route");
    if (line?.type !== "line") throw new Error("선택 경로 레이어 누락");
    const spec = createRequire(createRequire(import.meta.url).resolve("maplibre-gl"))("@maplibre/maplibre-gl-style-spec");
    const gradient = spec.normalizePropertyExpression(line.paint?.["line-gradient"],spec.latest.paint_line["line-gradient"]);
    expect(gradient.evaluate({zoom:12,lineProgress:0})).not.toEqual(gradient.evaluate({zoom:12,lineProgress:1}));
  });

  it("금천구청→언주 2030년 역 쌍에서 버스+철도 연계 카드가 활성화되고 150번·신독산·신안산선을 보여 준다", () => {
    openTrip("금천구청,언주", undefined, "2030");
    expect(button("역 간 철도 49분").getAttribute("aria-pressed")).toBe("true");
    const busButton = button(/버스 \d+분/);
    expect(busButton.hasAttribute("disabled")).toBe(false);
    fireEvent.click(busButton);
    expect(legs().textContent).toContain("150");
    expect(legs().textContent).toContain("신독산");
    expect(legs().textContent).toContain("신안산선");
  });

  it("9호선 급행·일반 갈아타기를 구분해 표시하고, 경로 표시 중에는 배경 장래선을 감쇠하며 타지 않은 개통 노선은 덮지 않는다", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    openTrip("금천구청,언주", undefined, "2026");
    fireEvent.click(screen.getByRole("radio", { name: /2030/ }));
    expect(legs().textContent).toContain("급행");
    expect(legs().textContent).toContain("일반");
    expect(legs().textContent).toContain("급행→일반 갈아타기");
    const casing = layers.findLast(layer => layer.id === "travel-future-open-casing");
    const open = layers.findLast(layer => layer.id === "travel-future-open");
    if (casing?.type !== "line" || open?.type !== "line") throw new Error("장래선 레이어 누락");
    expect(casing.paint?.["line-opacity"]).toBe(0);
    expect(Number(open.paint?.["line-opacity"])).toBeLessThanOrEqual(0.35);
    expect(layers.some(layer => layer.id === "travel-opening-color")).toBe(false);
  });

  it("단축되는 연도 버튼에 텍스트 추가 없이 data-improved를 붙인다", () => {
    openTrip("상계,삼성");
    expect(screen.getByRole("radio", { name: /2026/ }).hasAttribute("data-improved")).toBe(false);
    expect(screen.getByRole("radio", { name: /2030/ }).hasAttribute("data-improved")).toBe(true);
    expect(screen.getByRole("radio", { name: /2035/ }).hasAttribute("data-improved")).toBe(true);
    expect(screen.getByRole("radio", { name: /2040/ }).hasAttribute("data-improved")).toBe(true);
    expect(screen.getByRole("radio", { name: /2035/ }).textContent).toBe("203530분");
  });

  it("연도 전환 시 일시 배너에 연도별 반영 내용을 구분해 보이고, 미탑승 신설 노선은 배경 펄스 레이어로만 띄운다", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    openTrip("금천구청,언주", undefined, "2026");
    fireEvent.click(screen.getByRole("radio", { name: /2030/ }));
    expect(document.querySelector(".travel-year-feedback")?.textContent).toContain("2030년신설 8개 노선 반영");
    const pulse = layers.findLast(layer => layer.id === "travel-future-pulse");
    expect(pulse?.type).toBe("line");
    expect(pulse?.beforeId).toBeTruthy();
    expect(layers.some(layer => layer.id === "travel-opening-color")).toBe(false);

    fireEvent.click(screen.getByRole("radio", { name: /2035/ }));
    expect(document.querySelector(".travel-year-feedback")?.textContent).toContain("GTX-B·GTX-C 반영");
    fireEvent.click(screen.getByRole("radio", { name: /2040/ }));
    expect(document.querySelector(".travel-year-feedback")?.textContent).toContain("2035년과 동일 계산망");
  });

  it("경로 구간 카드 버튼에 aria-hidden 지도 보기 힌트를 두고 선택 시 지도 표시 중으로 바꾼다", () => {
    openTrip("금천구청,언주", undefined, "2030");
    const triggers = within(legs()).getAllByRole("button");
    const firstHint = triggers[0].querySelector(".travel-leg-hint")!;
    expect(firstHint.getAttribute("aria-hidden")).toBe("true");
    expect(firstHint.textContent).toBe("지도 보기");
    fireEvent.click(triggers[0]);
    expect(triggers[0].querySelector(".travel-leg-hint")?.textContent).toBe("지도 표시 중");
  });
});
