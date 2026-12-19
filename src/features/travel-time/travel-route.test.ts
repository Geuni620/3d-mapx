import { beforeAll, describe, expect, it } from "vitest";
import { loadTestBuses } from "./bus-test-fixture";
import { BASE_GRAPH, FUTURE_LINES, type BaseGraph } from "./travel-time-data";
import { REGIONAL_LINES, REGIONAL_TIMINGS } from "./travel-regional";
import { buildTravelNetwork, TIME_BANDS } from "./travel-network";
import { BREAKDOWN_KEYS, compareAccessModes, findTravelRoute, nearbyComplexes, waitSeconds, type TravelEndpoint, type TravelRoute } from "./travel-route";
import { TRAVEL_PARAMETERS } from "./travel-time-parameters";
import { TRAVEL_PRESETS } from "./travel-time-format";
import { TRAVEL_YEARS } from "./travel-years";
import { streetKey } from "./street-data";

const band = TIME_BANDS[0];
const hourIndex = band.hour - 4;
const station = (complex: string): TravelEndpoint => ({ kind: "station", complex });

// 시간당 trainsPerHour대가 출발하는 배차 프로필(04~25시)
function profile(trainsPerHour: number) {
  return Array.from({ length: 22 }, (_, i) => (i === hourIndex ? trainsPerHour : 0));
}

/** 가–나–다(1호선), 나–라(2호선) 장난감 그래프. 나는 두 호선 환승역이다. */
function toyGraph({ continuation = true, transferMeters = 120 as number | null } = {}): BaseGraph {
  const coordinate = (lon: number): [number, number] => [127 + lon / 100, 37.5];
  return {
    edition: "toy",
    source: "toy",
    transferSource: null,
    hours: [4, 26],
    days: ["DAY", "SAT", "END"],
    stations: [
      { id: "1:가", name: "가", complex: "가", line: 1, coordinate: coordinate(0) },
      { id: "1:나", name: "나", complex: "나", line: 1, coordinate: coordinate(1) },
      { id: "1:다", name: "다", complex: "다", line: 1, coordinate: coordinate(2) },
      { id: "2:나", name: "나", complex: "나", line: 2, coordinate: coordinate(1) },
      { id: "2:라", name: "라", complex: "라", line: 2, coordinate: [127.01, 37.49] },
    ],
    // [line, from, to, seconds, dwell, samples, segment, reversed, profiles]
    runs: [
      [1, 0, 1, 120, 30, 1, 0, 0, [0, 0, 0]],
      [1, 1, 2, 300, 30, 1, 1, 0, [0, 0, 0]],
      [2, 3, 4, 90, 30, 1, 2, 0, [1, 1, 1]],
    ],
    profiles: [profile(12), profile(6)],
    continuations: continuation ? [[0, 1, 2]] : [],
    transfers: [[1, 3, transferMeters, transferMeters === null ? null : "csv"], [3, 1, transferMeters, transferMeters === null ? null : "csv"]],
    sameLineTransfers: [],
    externalTransfers: [],
    segments: [[coordinate(0), coordinate(1)], [coordinate(1), coordinate(2)], [coordinate(1), [127.01, 37.49]]],
    segmentMeters: [880, 880, 1110],
  };
}

describe("다익스트라 경로 탐색", () => {
  it("대기시간은 배차간격의 절반이다", () => {
    expect(TRAVEL_PARAMETERS.waitRatio.value).toBe(0.5);
    expect(waitSeconds(300)).toBe(150);
    expect(waitSeconds(600)).toBe(300);
  });

  it("환승을 포함한 경로를 찾고 시간 분해 합이 총시간과 같다", () => {
    const network = buildTravelNetwork(toyGraph(), [], 2026, band);
    const route = findTravelRoute(network, station("가"), station("라"))!;
    expect(route.legs.map(leg => leg.kind)).toEqual(["ride", "transfer", "ride"]);
    expect(route.breakdown).toEqual({
      walkAccess: 0,
      entry: TRAVEL_PARAMETERS.entry.value,
      wait: waitSeconds(3600 / 12),
      ride: 120 + 90,
      transferWalk: 120 / TRAVEL_PARAMETERS.walkSpeed.value,
      transferWait: waitSeconds(3600 / 6),
      exit: TRAVEL_PARAMETERS.exit.value,
      walkEgress: 0,
    });
    const sum = BREAKDOWN_KEYS.reduce((total, key) => total + route.breakdown[key], 0);
    expect(route.totalSeconds).toBeCloseTo(sum, 6);
    expect(route.totalSeconds).toBeCloseTo(180 + 150 + 120 + 100 + 300 + 90 + 60, 6);
  });

  it("환승거리를 모르면 환승 가정값을 쓴다", () => {
    const network = buildTravelNetwork(toyGraph({ transferMeters: null }), [], 2026, band);
    const route = findTravelRoute(network, station("가"), station("라"))!;
    expect(route.breakdown.transferWalk).toBe(TRAVEL_PARAMETERS.transferFallback.value);
  });

  it("목적지 역에 바로 주차하는 후보를 제외해도 다른 역에 주차하고 철도를 탈 수 있다", () => {
    const network = buildTravelNetwork(toyGraph(), [], 2026, band);
    const from: TravelEndpoint = { kind: "point", coordinate: [127.0101, 37.5] };
    const row = compareAccessModes(network, from, station("나")).find(choice => choice.mode === "car")!;
    expect(row.route).toMatchObject({ originComplex: "가", destinationComplex: "나" });
    expect(row.route!.legs).toEqual([expect.objectContaining({ mode: "car", name: "가" }),
      expect.objectContaining({ kind: "ride", fromPlatform: "1:가", toPlatform: "1:나" })]);
  });

  it("같은 열차로 이어지는 구간은 정차시간만, 이어지지 않으면 다시 기다린다", () => {
    const through = findTravelRoute(buildTravelNetwork(toyGraph(), [], 2026, band), station("가"), station("다"))!;
    expect(through.breakdown.ride).toBe(120 + 30 + 300);
    expect(through.breakdown.transferWait).toBe(0);

    const broken = findTravelRoute(buildTravelNetwork(toyGraph({ continuation: false }), [], 2026, band), station("가"), station("다"))!;
    expect(broken.breakdown.ride).toBe(120 + 300);
    expect(broken.breakdown.transferWait).toBe(waitSeconds(300));
  });

  it("도보만 허용하면 1.5km 반경을 지키고 기본 모드는 먼 지점에도 경로를 제공한다", () => {
    const network = buildTravelNetwork(toyGraph(), [], 2026, band);
    const far: TravelEndpoint = { kind: "point", coordinate: [127.2, 37.5] };
    expect(findTravelRoute(network, far, station("라"), { modes: ["walk"] })).toBeNull();
    expect(findTravelRoute(network, far, station("라"))).not.toBeNull();
    const near: TravelEndpoint = { kind: "point", coordinate: [127.0, 37.505] };
    const route = findTravelRoute(network, near, station("라"), { modes: ["walk"] })!;
    expect(route.breakdown.walkAccess).toBeGreaterThan(0);
    expect(route.legs[0]).toMatchObject({ kind: "access", mode: "walk", estimated: true });
  });

  it("서로 다른 비환승역 사이 800m 이내면 역 밖 도보 환승을 허용하고 연쇄 도보는 막는다", () => {
    const coordinate = (meters: number): [number, number] => [127 + meters / 88_000, 37.5];
    const graph: BaseGraph = {
      edition: "toy",
      source: "toy",
      transferSource: null,
      hours: [4, 26],
      days: ["DAY", "SAT", "END"],
      stations: [
        { id: "1:갑", name: "갑", complex: "갑", line: 1, coordinate: coordinate(0) },
        { id: "1:을", name: "을", complex: "을", line: 1, coordinate: coordinate(1000) },
        { id: "2:병", name: "병", complex: "병", line: 2, coordinate: coordinate(1300) },
        { id: "3:정", name: "정", complex: "정", line: 3, coordinate: coordinate(1900) },
        { id: "2:무", name: "무", complex: "무", line: 2, coordinate: coordinate(3000) },
      ],
      runs: [
        [1, 0, 1, 120, 30, 1, 0, 0, [0, 0, 0]],
        [2, 2, 4, 120, 30, 1, 1, 0, [0, 0, 0]],
      ],
      profiles: [profile(12)],
      continuations: [],
      transfers: [],
      sameLineTransfers: [],
      externalTransfers: [],
      segments: [[coordinate(0), coordinate(1000)], [coordinate(1300), coordinate(3000)]],
      segmentMeters: [1000, 1700],
    };
    const network = buildTravelNetwork(graph, [], 2026, band);
    const route = findTravelRoute(network, station("갑"), station("무"))!;
    expect(route.legs.map(leg => leg.kind)).toEqual(["ride", "access", "ride"]);
    const walkLeg = route.legs[1];
    expect(walkLeg).toMatchObject({ kind: "access", mode: "walk", role: "transfer", fromName: "을", name: "병" });
    expect(route.breakdown.transferWalk).toBeCloseTo(walkLeg.seconds, 6);
    expect(route.breakdown.exit).toBe(TRAVEL_PARAMETERS.exit.value * 2);
    expect(route.breakdown.entry).toBe(TRAVEL_PARAMETERS.entry.value * 2);
    const sum = BREAKDOWN_KEYS.reduce((total, key) => total + route.breakdown[key], 0);
    expect(route.totalSeconds).toBeCloseTo(sum, 6);
    // 을(1000) → 병(1300) → 정(1900) 연쇄 도보 환승은 허용하지 않는다.
    expect(findTravelRoute(network, station("갑"), station("정"))).toBeNull();
  });
});

describe("실데이터 연도별 경로", () => {
  beforeAll(async () => { await loadTestBuses(); });
  const networks = TRAVEL_YEARS.map(year => buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, year, band, REGIONAL_LINES, REGIONAL_TIMINGS));
  const paju: TravelEndpoint = { kind: "point", coordinate: [126.70, 37.75] };
  const nearSeoul: TravelEndpoint = { kind: "point", coordinate: [126.9727, 37.557] };

  it("월곶판교선의 공식 정차 순서와 기존 네 역의 양방향 환승을 보존한다", () => {
    const routing = FUTURE_LINES.lines.find(line => line.id === "WOLPAN")!.routing;
    if (!routing.enabled) throw new Error("월곶판교선 계산망이 비활성 상태입니다.");
    const stops = ["월곶", "장곡", "시흥시청", "매화", "학온", "광명", "만안", "안양", "안양운동장", "인덕원", "청계", "서판교", "판교"];
    expect(routing.order).toEqual(stops.map(name => "WOLPAN:" + name));

    for (const network of networks.filter(item => item.year >= 2030)) {
      for (const base of ["SH:시흥시청", "1:광명", "1:안양", "4:인덕원"]) {
        const future = "WOLPAN:" + base.split(":")[1];
        expect(network.transfers.get(base)?.map(link => link.to)).toContain(future);
        expect(network.transfers.get(future)?.map(link => link.to)).toContain(base);
      }
    }
  });

  it.each(networks.map(network => [network.year, network] as const))("%i년 성남→안양은 개통 시나리오에 맞는 경로를 고른다", (year, network) => {
    const route = findTravelRoute(network, station("성남"), station("안양"))!;
    if (year === 2026) {
      expect(network.services.has("WOLPAN")).toBe(false);
      expect(route.legs.some(leg => leg.kind === "ride" && leg.service === "WOLPAN")).toBe(false);
      return;
    }
    expect(route.legs).toMatchObject([
      { kind: "ride", service: "GG", fromPlatform: "GG:성남", toPlatform: "GG:판교" },
      { kind: "transfer", at: "판교", fromPlatform: "GG:판교", toPlatform: "WOLPAN:판교" },
      { kind: "ride", service: "WOLPAN", fromPlatform: "WOLPAN:판교", toPlatform: "WOLPAN:안양" },
    ]);
  });

  it.each(networks.map(network => [network.year, network] as const))("%i년 외곽 출발점에서 자전거·버스·환승주차와 단독 주행을 비교한다", (_year, network) => {
    expect(nearbyComplexes(network, paju.coordinate)).toHaveLength(0);
    const rows = compareAccessModes(network, paju, nearSeoul);
    expect(rows.map(row => row.mode)).toEqual(["auto", "transit", "walk", "bike", "ddareungi", "bus", "car", "car-only"]);
    const byMode = new Map(rows.map(row => [row.mode, row.route]));
    expect(byMode.get("walk")).toBeNull();
    expect(byMode.get("ddareungi")).toBeNull();
    expect(byMode.get("bus")).toBeNull();
    for (const mode of ["bike", "car"] as const) {
      const route = byMode.get(mode)!;
      expect(route.legs).toEqual([
        expect.objectContaining({ kind: "access", role: "access", mode, from: paju.coordinate }),
        expect.objectContaining({ kind: "ride", service: "GTXA" }),
        expect.objectContaining({ kind: "access", role: "egress", mode: "walk", to: nearSeoul.coordinate }),
      ]);
      expect(route.totalSeconds).toBeCloseTo(Object.values(route.breakdown).reduce((a, b) => a + b, 0));
    }
    const direct = byMode.get("car-only")!;
    expect(direct.legs).toEqual([expect.objectContaining({ kind: "access", mode: "car", role: "direct", path: [paju.coordinate, nearSeoul.coordinate] })]);
    expect(direct.totalSeconds).toBe(direct.legs[0].seconds);
    expect(byMode.get("auto")).toEqual(findTravelRoute(network, paju, nearSeoul));
    expect(byMode.get("auto")!.totalSeconds).toBeLessThan(direct.totalSeconds);
    expect(byMode.get("auto")!.totalSeconds).toBe(byMode.get("car")!.totalSeconds);
  });

  it("파주→서울역 공유 화면의 세 연도 비교는 같은 도로 모델과 정수 분을 사용한다", () => {
    const origin: TravelEndpoint = { kind: "point", coordinate: [126.69, 37.75] };
    for (const network of networks) {
      const rows = compareAccessModes(network, origin, nearSeoul);
      expect(Object.fromEntries(rows.map(({ mode, route }) => [mode, route && Math.round(route.totalSeconds / 60)])))
        .toEqual({ auto: 60, transit: 173, walk: null, bike: null, ddareungi: null, bus: 173, car: 60, "car-only": 69 });
      const trip = rows.find(row => row.mode === "bus")!.route!;
      expect(nearbyComplexes(network, origin.coordinate)).toHaveLength(0);
      expect(trip.legs[0]).toMatchObject({ role: "access", bus: [{
        region: "gyeonggi", routeName: "77-2", board: { name: "송촌리종점" }, alight: { name: "순달교" },
      }] });
      expect(trip.legs).toContainEqual(expect.objectContaining({ service: "GJ" }));
    }
  });

  it("도착지가 외곽이면 하차 후 버스를 쓰고, 하차역에서 승용차를 새로 꺼내지 않는다", () => {
    const far: TravelEndpoint = { kind: "point", coordinate: [126.69, 37.75] };
    const rows = compareAccessModes(networks[0], nearSeoul, far);
    expect(rows.find(row => row.mode === "bus")!.route!.legs.at(-1)).toMatchObject({
      kind: "access", role: "egress", mode: "bus", to: far.coordinate,
      bus: [{ routeName: "77-2", board: { name: "금촌역" }, alight: { name: "송촌리종점" } }],
    });
    expect(rows.flatMap(row => row.route?.legs ?? [])).not.toContainEqual(expect.objectContaining({ role: "egress", mode: "car" }));
  });

  it("망원→합정에서 버스 단독과 자동 최적이 같은 271번을 선택한다", () => {
    for (const network of networks) {
      const rows = compareAccessModes(network, { kind: "point", coordinate: [126.91065, 37.55566] },
        { kind: "point", coordinate: [126.915, 37.55062] });
      const route = rows.find(row => row.mode === "bus")!.route!;
      expect(route.legs).toHaveLength(1);
      expect(route.legs[0]).toMatchObject({ role: "direct", bus: [{ routeName: "271" }] });
      expect(rows[0].route).toEqual(route);
    }
  });

  it("서로 다른 연도망의 연결을 써서 같은 지점 간 버스 연계 경로도 달라진다", () => {
    const east: TravelEndpoint = { kind: "point", coordinate: [127.30, 37.64] };
    const totals = networks.map(network => compareAccessModes(network, east, nearSeoul).find(row => row.mode === "bus")!.route!);
    expect(totals[0].legs[0]).toMatchObject({ role: "access", bus: [{ region: "gyeonggi", routeName: "M2316",
      board: { name: "이안.청구아파트" }, alight: { name: "마석가구공단.천마산스키장입구" } }] });
    expect(totals[2].legs[0]).toMatchObject({ role: "access", bus: [{ region: "gyeonggi", routeName: "1-4",
      board: { name: "이안.청구아파트" }, alight: { name: "마석역" } }] });
    expect(totals[0].legs).toContainEqual(expect.objectContaining({ service: "GC" }));
    expect(totals[1].totalSeconds).toBeCloseTo(totals[0].totalSeconds);
    expect(totals[2].legs).toContainEqual(expect.objectContaining({ service: "GTXB" }));
    expect(totals[2].totalSeconds).toBeLessThan(totals[0].totalSeconds);
  });

  it("양 끝이 멀면 출발역에 주차하고 다른 수단으로 목적지까지 이어간다", () => {
    const far: TravelEndpoint = { kind: "point", coordinate: [127.22, 37.38] };
    const rows = compareAccessModes(networks[0], paju, far);
    const route = rows.find(row => row.mode === "car")!.route!;
    expect(route.legs[0]).toMatchObject({ kind: "access", mode: "car", role: "access" });
    expect(route.legs.some(leg => leg.kind === "ride")).toBe(true);
    expect(route.legs.at(-1)).toMatchObject({ kind: "access", role: "egress", to: far.coordinate });
    expect(route.legs.at(-1)).not.toMatchObject({ mode: "car" });
    expect(rows[0].route!.totalSeconds).toBeLessThanOrEqual(route.totalSeconds);
  });

  it("두 끝에 후보 역이 없어도 단독 주행이 최단이며 존재하지 않는 지정역에는 연결하지 않는다", () => {
    const from: TravelEndpoint = { kind: "point", coordinate: [127.38, 38.16] };
    const to: TravelEndpoint = { kind: "point", coordinate: [127.4, 38.19] };
    const rows = compareAccessModes(networks[0], from, to);
    expect(rows.find(row => row.mode === "auto")!.route).toEqual(rows.find(row => row.mode === "car-only")!.route);
    expect(rows[0].route?.legs).toEqual([expect.objectContaining({ mode: "car", role: "direct" })]);
    expect(findTravelRoute(networks[0], from, to, { modes: ["walk", "bus", "bike"] })).toBeNull();
    expect(compareAccessModes(networks[0], from, station("없는 역")).every(row => row.route === null)).toBe(true);
  });

  it("역↔역 기본값은 기준 커밋의 시간·노선을 보존하고 단독 운전은 별도로 비교한다", () => {
    // d6d0900에서 같은 평일 08시 입력으로 계산한 값. 2035부터는 GTX-B 마석–청량리 23분을 반올림한 표정속도(69.9km/h) 대신
    // 반올림 전 속도로 차내시간을 구해 0.2초 줄었다.
    const totals = [1230, 1230, 879.6083696990041, 879.6083696990041];
    for (const [index, network] of networks.entries()) {
      const from = station("별내"), to = station("상봉");
      const route = findTravelRoute(network, from, to)!;
      expect(route.totalSeconds).toBeCloseTo(totals[index], 6);
      expect(route.legs.map(leg => leg.kind)).toEqual(["ride"]);
      const rows = compareAccessModes(network, from, to);
      const car = rows.find(row => row.mode === "car-only")!.route!;
      expect(rows[0].route!.totalSeconds).toBe(Math.min(route.totalSeconds, car.totalSeconds));
    }
  });

  it("프리셋 구간은 모든 연도에서 계산되고 분해 합이 총시간과 같다", () => {
    for (const network of networks) {
      for (const preset of TRAVEL_PRESETS) {
        const route = findTravelRoute(network, station(preset.origin), station(preset.destination));
        expect(route, `${network.year} ${preset.label}`).not.toBeNull();
        const sum = BREAKDOWN_KEYS.reduce((total, key) => total + route!.breakdown[key], 0);
        expect(route!.totalSeconds).toBeCloseTo(sum, 6);
      }
    }
  });

  it("진접→청량리는 2035부터 창동에서 GTX-C로 갈아타 짧아지고, 진접→서울역은 4호선 직행을 유지한다", () => {
    const rides = (route: TravelRoute) => route.legs.flatMap(leg => leg.kind === "ride" ? [leg.service] : []);
    const toCheongnyangni = networks.map(network => findTravelRoute(network, station("진접"), station("청량리"))!);
    expect(rides(toCheongnyangni[0])).toEqual(["4", "1"]);
    expect(rides(toCheongnyangni[2])).toEqual(["4", "GTXC"]);
    expect(toCheongnyangni[2].totalSeconds).toBeLessThan(toCheongnyangni[0].totalSeconds);
    // GTX-B 서울역–청량리는 용산–상봉 15분 근거에서 남은 시간이라 길어져, 두 번 갈아타는 GTX 경로가 4호선보다 늦다.
    const toSeoul = networks.map(network => findTravelRoute(network, station("진접"), station("서울역"))!);
    for (const route of toSeoul) expect(rides(route)).toEqual(["4"]);
  });

  it("환승은 서울교통공사 환승거리 ÷ 1.2m/s, 자료가 없는 장래 환승은 150초 가정값이다", () => {
    const onam = findTravelRoute(networks[0], station("오남"), station("광화문"))!;
    const ddp = onam.legs.find(leg => leg.kind === "transfer" && leg.at === "동대문역사문화공원");
    expect(ddp).toMatchObject({ rule: "csv", seconds: 107 / TRAVEL_PARAMETERS.walkSpeed.value });
    // 4호선 → GTX-A(이미 운행 중인 서울역)는 CSV 실측 264m, 반대 방향은 같은 값을 쓴다.
    expect(networks[0].transfers.get("4:서울역")!.find(transfer => transfer.to === "GTXA:서울역"))
      .toMatchObject({ rule: "csv", seconds: 264 / TRAVEL_PARAMETERS.walkSpeed.value });
    expect(networks[0].transfers.get("GTXA:서울역")!.find(transfer => transfer.to === "4:서울역"))
      .toMatchObject({ rule: "csv-reverse" });
    const gtxc = networks[2].transfers.get("2:삼성")!.find(transfer => transfer.to === "GTXC:삼성");
    expect(gtxc).toMatchObject({ rule: "future", seconds: TRAVEL_PARAMETERS.futureTransfer.value });
  });

  it("경의중앙선 신촌은 2호선 신촌과 같은 역으로 묶지 않는다", () => {
    expect(networks[0].platforms.get("GJ:신촌")!.complex).not.toBe("신촌");
    expect(networks[0].platforms.get("GJ:서울역")!.complex).toBe("서울역");
  });

  it("2030년 신안산선 신독산은 1호선 독산과 별개 역이며 금천구청→언주 경로는 독산에서 환승하지 않는다", () => {
    const network2030 = networks[1];
    const doksan = network2030.platforms.get("1:독산")!;
    const sindoksan = network2030.platforms.get("SINAN:신독산")!;
    expect(sindoksan.complex).not.toBe(doksan.complex);
    expect(network2030.transfers.get("1:독산")?.some(link => link.to === "SINAN:신독산")).not.toBe(true);
    const route = findTravelRoute(network2030, station("금천구청"), station("언주"))!;
    expect(route.legs.some(leg => leg.kind === "transfer" && leg.at === "독산")).toBe(false);
    const l9Rides = route.legs.filter(leg => leg.kind === "ride" && leg.service === "L9");
    expect(l9Rides).toMatchObject([
      { kind: "ride", fromPlatform: "L9:노량진", toPlatform: "L9:신논현", express: true },
      { kind: "ride", fromPlatform: "L9:신논현", toPlatform: "L9:언주", express: false },
    ]);
    // 역↔역에서도 버스+철도 연계를 탐색해 150번→신독산→신안산선→여의도→9호선 경로를 찾는다.
    const busChoice = compareAccessModes(network2030, station("금천구청"), station("언주")).find(row => row.mode === "bus")!.route!;
    expect(busChoice.legs[0]).toMatchObject({ kind: "access", mode: "bus", role: "access", bus: [{ routeName: "150" }] });
    expect(busChoice.legs.some(leg => leg.kind === "ride" && leg.service === "SINAN" && leg.fromPlatform === "SINAN:신독산")).toBe(true);
    expect(busChoice.legs.some(leg => leg.kind === "ride" && leg.service === "L9")).toBe(true);
  });

  it("독산→신독산과 신촌→경의중앙선 신촌은 먼 우회 철도 대신 최단 도보 경로를 고르고 도로망 거리를 1.2m/s로 나눈다", () => {
    const pairs = [
      [networks[1], "독산", "SINAN:신독산"],
      [networks[0], "신촌", "GJ:신촌"],
    ] as const;
    for (const [network, fromId, toId] of pairs) {
      const route = findTravelRoute(network, station(fromId), station(toId))!;
      expect(route.legs).toHaveLength(1);
      expect(route.legs[0]).toMatchObject({ kind: "access", mode: "walk", role: "direct" });
      const sum = BREAKDOWN_KEYS.reduce((total, key) => total + route.breakdown[key], 0);
      expect(route.totalSeconds).toBeCloseTo(sum, 6);
    }
    const network2030 = networks[1];
    const from = network2030.complexes.get("독산")!.coordinate;
    const to = network2030.complexes.get("SINAN:신독산")!.coordinate;
    const mid: [number, number] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    const streets = { [streetKey("walk", from, to)]: [from, mid, to] };
    const roadRoute = compareAccessModes(network2030, station("독산"), station("SINAN:신독산"), undefined, streets)
      .find(row => row.mode === "walk")!.route!;
    const roadLeg = roadRoute.legs[0];
    expect(roadLeg.kind === "access" && roadLeg.streetMeters).toBeDefined();
    expect(roadLeg.seconds).toBeCloseTo((roadLeg.kind === "access" ? roadLeg.streetMeters! : 0) / TRAVEL_PARAMETERS.walkSpeed.value, 6);
  });

  it("GTX-A 삼성 연결은 기존 GTX-A 운행 구간과 갈아타지 않고 이어진다", () => {
    const route = findTravelRoute(networks[1], station("운정중앙"), station("동탄"))!;
    const rides = route.legs.filter(leg => leg.kind === "ride");
    expect(rides).toHaveLength(1);
    expect(rides[0].kind === "ride" && rides[0].services).toEqual(["GTXA", "GTXA_LINK"]);
    expect(findTravelRoute(networks[0], station("운정중앙"), station("동탄"))!.totalSeconds).toBeGreaterThan(route.totalSeconds);
  });

  it("창릉은 표시만 하고, 대곡–연신내 기존 운행 구간은 유지한다", () => {
    for (const network of networks) {
      expect(network.platforms.has("GTXA:창릉")).toBe(false);
      expect(network.runs.some(run => run.from === "GTXA:대곡" && run.to === "GTXA:연신내")).toBe(true);
    }
  });

  it("2030·2040에 9호선 942에서 명일로 가면 고덕에서 5호선으로 환승한다", () => {
    expect(networks[0].platforms.has("L9EXT:941")).toBe(false);
    for (const network of networks.slice(1)) {
      const route = findTravelRoute(network, station("L9EXT:942"), station("명일"));
      expect(route?.legs).toContainEqual(expect.objectContaining({
        kind: "transfer", at: "고덕", fromPlatform: "L9EXT:941", toPlatform: "5:고덕",
      }));
    }
  });

  it("2035년 청량리→삼성은 GTX-C 한 번, 부평→서울역은 GTX-B 한 번으로 간다", () => {
    const rides = (route: TravelRoute) => route.legs.flatMap(leg => leg.kind === "ride" ? [[leg.service, leg.fromPlatform, leg.toPlatform]] : []);
    expect(rides(findTravelRoute(networks[2], station("청량리"), station("삼성"))!)).toEqual([["GTXC", "GTXC:청량리", "GTXC:삼성"]]);
    expect(rides(findTravelRoute(networks[2], station("부평"), station("서울역"))!)).toEqual([["GTXB", "GTXB:부평", "GTXB:서울역"]]);
    for (const [from, to] of [["청량리", "삼성"], ["부평", "서울역"]]) {
      expect(findTravelRoute(networks[2], station(from), station(to))!.totalSeconds)
        .toBeLessThan(findTravelRoute(networks[0], station(from), station(to))!.totalSeconds);
    }
  });

  it("별내→상봉은 2026 경춘선, 2040 GTX-B로 더 짧아진다", () => {
    const [now, , later] = networks.map(network => findTravelRoute(network, station("별내"), station("상봉"))!);
    expect(now.legs.filter(leg => leg.kind === "ride").map(leg => leg.kind === "ride" && leg.service)).toEqual(["GC"]);
    expect(later.legs.some(leg => leg.kind === "ride" && leg.service === "GTXB")).toBe(true);
    expect(now.legs.find(leg => leg.kind === "ride")).toMatchObject({ assumedWait: false, assumedRide: false });
    expect(later.legs.find(leg => leg.kind === "ride")).toMatchObject({ assumedWait: true, assumedRide: false });
    expect(later.totalSeconds).toBeLessThan(now.totalSeconds);
  });
});
