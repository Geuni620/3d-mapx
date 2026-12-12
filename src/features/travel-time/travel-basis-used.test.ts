import { describe, expect, it } from "vitest";
import { BASE_GRAPH, FUTURE_LINES } from "./travel-time-data";
import { REGIONAL_LINES, REGIONAL_TIMINGS } from "./travel-regional";
import { buildTravelNetwork, TIME_BANDS } from "./travel-network";
import { findTravelRoute, type TravelEndpoint } from "./travel-route";
import { FUTURE_SERVICE_OVERRIDES, TRAVEL_PARAMETERS } from "./travel-time-parameters";
import { futureServicesUsed } from "./travel-time-format";
import { usedBasis, type UsedBasisItem } from "./travel-basis-used";

// 엔진 수치가 바뀌어도 깨지지 않도록 분·속도 값 대신 어떤 행이 고르는지만 본다.
const station = (complex: string): TravelEndpoint => ({ kind: "station", complex });
const network = (year: 2026 | 2040) =>
  buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, year, TIME_BANDS[0], REGIONAL_LINES, REGIONAL_TIMINGS);
const labels = (items: UsedBasisItem[]) => items.flatMap(item => item.kind === "parameter" ? [item.parameter.label] : []);
const sourceTimings = (id: string) => {
  const override = FUTURE_SERVICE_OVERRIDES[id];
  return override?.timings ?? (override?.timing ? [override.timing] : []);
};

describe("계산 근거의 이 경로가 쓴 값", () => {
  it("경로가 없으면 쓴 값도 없다", () => {
    expect(usedBasis(null, network(2040))).toEqual([]);
  });

  it("2040년 상계→삼성은 탄 장래선의 속도를 고르고 타지 않은 장래선 값은 고르지 않는다", () => {
    const net = network(2040);
    const route = findTravelRoute(net, station("상계"), station("삼성"))!;
    const items = usedBasis(route, net);
    const used = futureServicesUsed(route, net);
    expect(used.length).toBeGreaterThan(0);
    // 탄 장래선마다 구간 근거(출처 소요시간 또는 표정속도) 가운데 하나 이상과 그 노선의 배차가 들어간다.
    for (const id of used) {
      const basis = [...sourceTimings(id).map(timing => timing.parameter.label), ...net.futureSegmentSpeeds.get(id)!.map(speed => speed.label)];
      expect(basis.some(label => labels(items).includes(label))).toBe(true);
      expect(labels(items)).toContain(net.futureHeadways.get(id)!.label);
    }
    // 출처 소요시간에서 나눠 구한 표정속도는 출처의 분으로 보인다.
    for (const item of items) if (item.kind === "parameter" && item.parameter.status === "출처") expect(item.parameter.unit).not.toBe("km/h");
    const usedSpeeds = new Set(used.flatMap(id => net.futureSegmentSpeeds.get(id)!.map(speed => speed.label)));
    const unused = [...net.futureSpeeds.values()].filter(speed => !usedSpeeds.has(speed.label));
    expect(unused.length).toBeGreaterThan(0);
    for (const speed of unused) expect(labels(items)).not.toContain(speed.label);
    // 경로에 탑승이 있으면 진입·대기·진출이 들어가고, 접근 수단 가정은 들어가지 않는다.
    expect(labels(items)).toEqual(expect.arrayContaining([TRAVEL_PARAMETERS.entry.label, TRAVEL_PARAMETERS.waitRatio.label, TRAVEL_PARAMETERS.exit.label]));
    expect(labels(items)).not.toContain(TRAVEL_PARAMETERS.walkSpeed.label);
    expect(labels(items).at(0)).toBe(TRAVEL_PARAMETERS.entry.label);
    expect(labels(items).at(-1)).toBe(TRAVEL_PARAMETERS.exit.label);
  });

  it("구간마다 근거가 다른 장래선은 탄 구간의 출처만 고른다", () => {
    const net = network(2040);
    const timings = sourceTimings("GTXC");
    expect(timings.length).toBeGreaterThan(1);
    // 창동–삼성은 덕정–삼성 근거 구간 안이라 수원 쪽 근거는 쓰지 않는다.
    const route = findTravelRoute(net, station("창동"), station("삼성"))!;
    expect(futureServicesUsed(route, net)).toEqual(["GTXC"]);
    const picked = timings.filter(timing => labels(usedBasis(route, net)).includes(timing.parameter.label));
    expect(picked).toEqual([timings.find(timing => timing.from === "덕정")]);
  });

  it("같은 값은 한 번만 고르고 1~8호선 시간표는 탄 노선을 한 행에 모은다", () => {
    const net = network(2026);
    const route = findTravelRoute(net, station("상계"), station("삼성"))!;
    const items = usedBasis(route, net);
    expect(new Set(labels(items)).size).toBe(labels(items).length);
    const timetables = items.filter(item => item.kind === "timetable");
    expect(timetables).toHaveLength(1);
    const rides = route.legs.flatMap(leg => leg.kind === "ride" ? leg.services : []).filter(id => !net.services.get(id)!.regional);
    expect(timetables[0].kind === "timetable" && timetables[0].services).toEqual([...new Set(rides)]);
    // 환승 규칙별 상수 중 이 경로가 쓴 것만 들어간다.
    for (const leg of route.legs) if (leg.kind === "transfer" && leg.rule === "csv") expect(labels(items)).toContain(TRAVEL_PARAMETERS.transfer.label);
    expect(labels(items)).not.toContain(TRAVEL_PARAMETERS.futureTransfer.label);
  });
});
