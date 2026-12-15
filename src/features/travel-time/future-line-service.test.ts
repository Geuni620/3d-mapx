import { describe, expect, it } from "vitest";
import { BASE_GRAPH, FUTURE_LINES, type FutureLine } from "./travel-time-data";
import { REGIONAL_LINES, REGIONAL_TIMINGS } from "./travel-regional";
import { buildTravelNetwork, futureSegmentTimes, TIME_BANDS, type TravelNetwork } from "./travel-network";
import { findTravelRoute } from "./travel-route";
import { FUTURE_SERVICE_OVERRIDES, type TravelParameter } from "./travel-time-parameters";
import { isLineOpen, type TravelYear } from "./travel-years";

const band = TIME_BANDS[0];
const build = (year: number) =>
  buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, year as TravelYear, band, REGIONAL_LINES, REGIONAL_TIMINGS);
const network2035 = build(2035);
const line = (id: string) => FUTURE_LINES.lines.find(item => item.id === id)!;

/** 장래선 한 방향으로 두 역 사이 차내시간 합(초) */
function rideSeconds(network: TravelNetwork, service: string, from: string, to: string) {
  const routing = line(service).routing;
  if (!routing.enabled) throw new Error(service);
  const order = routing.order.map(id => id.split(":").at(-1));
  const [start, end] = [order.indexOf(from), order.indexOf(to)];
  const step = start < end ? 1 : -1;
  let seconds = 0;
  for (let i = start; i !== end; i += step) {
    const run = network.runs.find(item => item.service === service
      && item.from === routing.order[i] && item.to === routing.order[i + step])!;
    seconds += run.seconds;
  }
  return seconds;
}

function runsOf(network: TravelNetwork, service: string) {
  return network.runs.filter(run => run.service === service);
}

describe("장래선 구간 소요시간은 1차 출처값과 같다", () => {
  it.each([
    ["GTXB", "인천대입구", "서울역", 30],
    ["GTXB", "마석", "청량리", 23],
    ["GTXB", "용산", "상봉", 15],
    ["GTXC", "덕정", "삼성", 29],
    ["GTXC", "수원", "삼성", 27],
    ["SINAN", "한양대에리카", "여의도", 25],
    ["INDONG", "동탄", "인덕원", 45],
  ] as const)("%s %s–%s %i분", (service, from, to, minutes) => {
    expect(rideSeconds(network2035, service, from, to)).toBeCloseTo(minutes * 60, 3);
    expect(rideSeconds(network2035, service, to, from)).toBeCloseTo(minutes * 60, 3);
  });

  it("출처 구간 근거를 쓴 노선은 차내시간을 가정값으로 표시하지 않는다", () => {
    for (const service of ["GTXB", "GTXC", "SINAN", "INDONG", "DONGBUK"]) {
      expect(runsOf(network2035, service).every(run => !run.assumedSpeed), service).toBe(true);
    }
    expect(network2035.futureSpeeds.get("DONGBUK")).toMatchObject({ value: 30.9, status: "출처" });
  });

  it("출처를 찾지 못한 월곶판교선은 1~8호선 표정속도·배차 가정값을 유지한다", () => {
    const runs = runsOf(network2035, "WOLPAN");
    const { metroSpeed, metroHeadway } = network2035.assumptions;
    expect(runs.every(run => run.assumedSpeed && run.assumedHeadway)).toBe(true);
    for (const run of runs) {
      expect(run.seconds).toBeCloseTo(run.meters / (metroSpeed.value / 3.6), 6);
      expect(run.headwaySeconds).toBeCloseTo(metroHeadway.value * 60, 6);
    }
    expect(network2035.futureSpeeds.get("WOLPAN")).toBe(metroSpeed);
  });

  it("GTX-B·C 배차는 계획 배차를 찾지 못해 10분 가정값이다", () => {
    for (const service of ["GTXB", "GTXC"]) {
      expect(network2035.futureHeadways.get(service)).toMatchObject({ value: 10, status: "가정값" });
      expect(runsOf(network2035, service).every(run => run.assumedHeadway && run.headwaySeconds === 600)).toBe(true);
    }
  });
});

describe("직결 장래선은 이어지는 노선의 공표 값을 물려받는다", () => {
  /** 같은 시간대 접속역을 드나드는 기존 노선 구간의 가장 짧은 배차(분) */
  const junctionHeadway = (network: TravelNetwork, service: string, junction: string) => Math.min(
    ...runsOf(network, service).filter(run => run.from === junction || run.to === junction).map(run => run.headwaySeconds),
  ) / 60;

  it.each([
    ["L9EXT", "L9", "L9:중앙보훈병원"],
    ["SBD_HOMAESIL", "SBD", "SBD:광교중앙"],
    ["DOBONG_OKJEONG", "7", "7:장암"],
  ] as const)("%s의 배차는 %s %s 구간 배차와 같다", (service, base, junction) => {
    for (const network of [build(2030), network2035]) {
      const headway = network.futureHeadways.get(service)!;
      // 값은 공표 시간표에서 오지만 연장 구간에 적용한 것은 앱의 판단이라 화면에는 앱 추정으로 보인다.
      expect(headway).toMatchObject({ status: "가정값" });
      expect(headway.value).toBeCloseTo(junctionHeadway(network, base, junction), 1);
      expect(runsOf(network, service).every(run => run.assumedSpeed && run.assumedHeadway)).toBe(true);
    }
  });

  it("7호선 연장의 표정속도는 7호선 시간표의 정차 포함 표정속도다", () => {
    let meters = 0;
    let seconds = 0;
    for (const [lineNumber, , , run, dwell, samples, segment] of BASE_GRAPH.runs) {
      if (lineNumber !== 7) continue;
      meters += BASE_GRAPH.segmentMeters[segment] * samples;
      seconds += (run + dwell) * samples;
    }
    expect(network2035.futureSpeeds.get("DOBONG_OKJEONG")!.value).toBeCloseTo((meters / seconds) * 3.6, 1);
  });

  it("GTX-A 삼성 연결은 접속역 계통 중 느린 속도와 긴 배차를 쓴다", () => {
    const groups = network2035.regionalParameters.get("GTXA");
    if (groups?.kind !== "parameters") throw new Error("GTX-A 근거가 없습니다.");
    const speeds = groups.groups.map(group => group.speed.value);
    const headways = groups.groups.map(group => group.headway.value);
    expect(network2035.futureSpeeds.get("GTXA_LINK")!.value).toBe(Math.min(...speeds));
    expect(network2035.futureHeadways.get("GTXA_LINK")!.value).toBe(Math.max(...headways));
  });
});

describe("구간 근거 조합", () => {
  const coordinate = (x: number): [number, number] => [127 + x / 100, 37.5];
  // 가–나–다–라, 각 구간 1km
  const toy = {
    id: "TOY", shortName: "장난감선",
    routing: {
      enabled: true,
      order: ["TOY:가", "TOY:나", "TOY:다", "TOY:라"],
      snapOffsets: {},
      excluded: [],
      segments: ["가", "나", "다"].map((name, i) => ({
        from: `TOY:${name}`, to: `TOY:${["나", "다", "라"][i]}`, meters: 1000, approxMeters: 0, path: [coordinate(i), coordinate(i + 1)],
      })),
    },
  } as unknown as FutureLine;
  const minutes = (value: number): TravelParameter => ({ label: "구간 소요시간", value, unit: "분", status: "출처" });
  const fallback: TravelParameter = { label: "기본", value: 36, unit: "km/h", status: "가정값" };

  it("앞 근거가 정한 구간 시간을 빼고 나머지 구간에 남은 시간을 나눈다", () => {
    const result = futureSegmentTimes(toy, [
      { from: "가", to: "나", parameter: minutes(1) },
      { from: "가", to: "라", parameter: minutes(5) },
    ], fallback);
    result.seconds.forEach((value, i) => expect(value).toBeCloseTo([60, 120, 120][i], 6));
    expect(result.used.map(item => item.speed.value)).toEqual([60, 30]);
    expect(result.speeds.every(speed => speed.status === "출처")).toBe(true);
  });

  it("근거가 없는 구간은 기본값을 쓰고, 남은 시간이 없는 근거는 버린다", () => {
    const result = futureSegmentTimes(toy, [
      { from: "가", to: "다", parameter: minutes(4) },
      { from: "가", to: "다", parameter: minutes(1) },
    ], fallback);
    result.seconds.forEach((value, i) => expect(value).toBeCloseTo([120, 120, 100][i], 6));
    expect(result.used).toHaveLength(1);
    expect(result.speeds[2]).toBe(fallback);
  });

  it("GTX-B의 세 근거는 서로 겹치지만 각 근거의 두 역 사이 합을 그대로 지킨다", () => {
    const timings = FUTURE_SERVICE_OVERRIDES.GTXB.timings!;
    const gtxb = line("GTXB");
    const result = futureSegmentTimes(gtxb, timings, fallback);
    expect(result.used).toHaveLength(3);
    expect(result.speeds.every(speed => speed.status === "출처")).toBe(true);
  });
});

describe("임의 연도 계산", () => {
  // 비교 연도 목록(TRAVEL_YEARS) 밖의 해도 목표연도 규칙대로 계산망을 만든다. 연도 목록 개편 검토용.
  const expected = (year: number) => FUTURE_LINES.lines
    .filter(item => item.routing.enabled && item.included)
    .filter(item => {
      const target = item.opening.year ?? item.opening.reportedYear ?? null;
      return target !== null && target <= year;
    })
    .map(item => item.id);

  it.each([2027, 2028, 2029, 2031, 2033])("%i년 계산망에는 목표연도가 그 해 이하인 장래선만 들어간다", year => {
    const network = build(year);
    expect(network.openFutureLines.map(item => item.id)).toEqual(expected(year));
    for (const id of expected(year)) expect(network.services.has(id), id).toBe(true);
  });

  it("2028·2029·2031년에 계산망이 달라지고 그 사이 해는 앞 해와 같다", () => {
    const ids = (year: number) => build(year).openFutureLines.map(item => item.id);
    expect(ids(2027)).toEqual([]);
    expect(ids(2028)).toEqual(["GTXA_LINK", "SINAN", "DONGBUK", "L9EXT"]);
    expect(ids(2029)).toEqual([...ids(2028), "WOLPAN", "INDONG", "SBD_HOMAESIL", "DOBONG_OKJEONG"]);
    expect(ids(2030)).toEqual(ids(2029));
    expect(ids(2031)).toEqual([...ids(2029), "GTXB", "GTXC"]);
    expect(ids(2035)).toEqual(ids(2031));
  });

  it("isLineOpen은 개통연도 미정 사업을 2040이라는 값에서만 넣는다", () => {
    // 연도 목록의 마지막 해를 바꾸면 이 규칙도 함께 바꿔야 한다.
    const undated = { included: true, opening: { year: null, kind: "", confidence: "미정" as const } };
    expect([2035, 2040, 2045].map(year => isLineOpen(undated, year as TravelYear))).toEqual([false, true, false]);
  });

  it("경로 탐색은 목록 밖 연도에서도 노선이 더해질수록 짧아지거나 같다", () => {
    const station = (complex: string) => ({ kind: "station" as const, complex });
    for (const [origin, destination] of [["동탄", "인덕원"], ["부평", "서울역"], ["월곶", "판교"]]) {
      const totals = [2026, 2027, 2028, 2029, 2031, 2033].map(year =>
        findTravelRoute(build(year), station(origin), station(destination))!.totalSeconds);
      totals.slice(1).forEach((total, i) => expect(total, `${origin}→${destination}`).toBeLessThanOrEqual(totals[i] + 1e-6));
    }
  });
});
