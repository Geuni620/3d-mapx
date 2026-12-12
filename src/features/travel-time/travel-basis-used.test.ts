import { describe, expect, it } from "vitest";
import { BASE_GRAPH, FUTURE_LINES } from "./travel-time-data";
import { REGIONAL_LINES, REGIONAL_TIMINGS } from "./travel-regional";
import { buildTravelNetwork, TIME_BANDS } from "./travel-network";
import { findTravelRoute, type TravelEndpoint } from "./travel-route";
import { TRAVEL_PARAMETERS } from "./travel-time-parameters";
import { futureServicesUsed } from "./travel-time-format";
import { usedBasis, type UsedBasisItem } from "./travel-basis-used";

// 엔진 수치가 바뀌어도 깨지지 않도록 분·속도 값 대신 어떤 행이 고르는지만 본다.
const station = (complex: string): TravelEndpoint => ({ kind: "station", complex });
const network = (year: 2026 | 2040) =>
  buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, year, TIME_BANDS[0], REGIONAL_LINES, REGIONAL_TIMINGS);
const labels = (items: UsedBasisItem[]) => items.flatMap(item => item.kind === "parameter" ? [item.parameter.label] : []);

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
    for (const id of used) expect(labels(items)).toContain(net.futureSpeeds.get(id)!.label);
    const unused = [...net.futureSpeeds].filter(([id, speed]) => !used.includes(id)
      && !used.some(other => net.futureSpeeds.get(other)!.label === speed.label));
    expect(unused.length).toBeGreaterThan(0);
    for (const [, speed] of unused) expect(labels(items)).not.toContain(speed.label);
    // 경로에 탑승이 있으면 진입·대기·진출이 들어가고, 접근 수단 가정은 들어가지 않는다.
    expect(labels(items)).toEqual(expect.arrayContaining([TRAVEL_PARAMETERS.entry.label, TRAVEL_PARAMETERS.waitRatio.label, TRAVEL_PARAMETERS.exit.label]));
    expect(labels(items)).not.toContain(TRAVEL_PARAMETERS.walkSpeed.label);
    expect(labels(items).at(0)).toBe(TRAVEL_PARAMETERS.entry.label);
    expect(labels(items).at(-1)).toBe(TRAVEL_PARAMETERS.exit.label);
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
