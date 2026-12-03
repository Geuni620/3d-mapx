import timetableJson from "./data/line-2-timetable.json?raw";
import { SEOUL_SUBWAY_OSM_NETWORK } from "./osm-subway-network";
import { createElevatedSubwayRoute } from "./subway-elevation";
import { trackRanges } from "./track-position";
import {
  createScheduledLeg,
  type SubwayTrainCarPose,
  type SubwayTrainMotion,
  type SubwayTrainSimulation,
} from "./line-2-train-simulation";
import {
  sampleSubwayRouteChordPose,
  type SubwayRouteSampler,
} from "./subway-route-sampler";
import {
  SUBWAY_TRAIN_BOGIE_OFFSET_METERS,
  SUBWAY_TRAIN_CAR_SPACING_METERS,
} from "./subway-train-dimensions";
import { LINE_2_MAIN_CAR_COUNT } from "./subway-train-model";
import { getPlatformBerth } from "./platform-berths";

type ServiceDay = "DAY" | "SAT" | "END";
export type Direction = "inner-loop" | "outer-loop";

interface TimetableData {
  edition: string;
  source: string;
  sha256: string;
  stations: Record<Direction, string[]>;
  // 방향, 첫 역 인덱스, 다음 역까지 주행 초·그 역에서 정차 초의 반복
  patterns: [Direction, number, ...number[]][];
  days: Record<ServiceDay, [number: string, departureSecond: number, pattern: number][]>;
}

const data: TimetableData = JSON.parse(timetableJson);
export const LINE_2_TIMETABLE_EDITION = data.edition;
export const LINE_2_TIMETABLE_SOURCE = data.source;
const HOUR = 3_600_000,
  DAY = 24 * HOUR;

// 한국천문연구원 월력자료와 공휴일에 관한 법률(2026-05-11 시행). 임시 운영시간표는 별도다.
// https://astro.kasi.re.kr/kor/life/post/calendarData?year=2026
// https://astro.kasi.re.kr/kor/life/post/calendarData?year=2027
const holidays = new Set([
  "2026-01-01",
  "2026-02-16",
  "2026-02-17",
  "2026-02-18",
  "2026-03-01",
  "2026-03-02",
  "2026-05-01",
  "2026-05-05",
  "2026-05-24",
  "2026-05-25",
  "2026-06-03",
  "2026-06-06",
  "2026-07-17",
  "2026-08-15",
  "2026-08-17",
  "2026-09-24",
  "2026-09-25",
  "2026-09-26",
  "2026-10-03",
  "2026-10-05",
  "2026-10-09",
  "2026-12-25",
  "2027-01-01",
  "2027-02-06",
  "2027-02-07",
  "2027-02-08",
  "2027-02-09",
  "2027-03-01",
  "2027-05-01",
  "2027-05-03",
  "2027-05-05",
  "2027-05-13",
  "2027-06-06",
  "2027-07-17",
  "2027-07-19",
  "2027-08-15",
  "2027-08-16",
  "2027-09-14",
  "2027-09-15",
  "2027-09-16",
  "2027-10-03",
  "2027-10-04",
  "2027-10-09",
  "2027-10-11",
  "2027-12-25",
  "2027-12-27",
]);

export function getSubwayServiceMidnight(timestampMs: number) {
  return Math.floor((timestampMs + 9 * HOUR - 3 * HOUR) / DAY) * DAY - 9 * HOUR;
}

export function getLine2ServiceDay(timestampMs: number): ServiceDay {
  const localDate = new Date(getSubwayServiceMidnight(timestampMs) + 9 * HOUR);
  if (localDate.getUTCDay() === 0 || holidays.has(localDate.toISOString().slice(0, 10)))
    return "END";
  return localDate.getUTCDay() === 6 ? "SAT" : "DAY";
}

export interface ScheduledStop {
  station: string;
  arrivalMs: number | null;
  departureMs: number | null;
}

export interface ScheduledTrain extends SubwayTrainSimulation {
  id: string;
  number: string;
  direction: Direction;
  sampler: SubwayRouteSampler;
  departureMs: number;
  arrivalMs: number;
  origin: string;
  destination: string;
  scheduledStops: readonly ScheduledStop[];
  inferredNumber?(time: number): string | undefined;
  serviceClock?: {
    toSchedule(time: number): number;
    toWallTime(scheduled: number): number;
  };
  getStopEvent(
    timestampMs: number,
  ): { station: string; arrivalMs: number | null; departureMs: number } | null;
}

function prepareRoute(direction: Direction) {
  const route = SEOUL_SUBWAY_OSM_NETWORK.serviceRoutes.find((r) => r.direction === direction);
  const sampler = route && createElevatedSubwayRoute(2, route.path, true, trackRanges.service[route.id]);
  const names = data.stations[direction];
  if (
    !route ||
    !sampler ||
    route.stops.length !== names.length ||
    route.stops.some((s, i) => s.name.split("(")[0].replaceAll(" ", "") !== names[i])
  ) {
    throw new Error(`시간표 정차 순서와 ${direction} 선형이 다릅니다. 시간표를 재생성해 주세요.`);
  }
  return {
    sampler,
    stops: route.stops.map(stop => {
      const berth = getPlatformBerth(route.id, stop.distanceMeters, LINE_2_MAIN_CAR_COUNT, "line-2-main", sampler);
      const distance = berth?.leadCenter ?? stop.distanceMeters;
      const length = sampler.totalDistanceMeters;
      return { ...stop, berth, distanceMeters: distance >= 0 && distance < length ? distance : ((distance % length) + length) % length };
    }),
  };
}

const routes = {
  "inner-loop": prepareRoute("inner-loop"),
  "outer-loop": prepareRoute("outer-loop"),
};
const legCache = new Map<string, ReturnType<typeof createScheduledLeg>>();

function preparePattern([direction, first, ...durations]: TimetableData["patterns"][number]) {
  const route = routes[direction];
  const { totalDistanceMeters } = route.sampler;
  let departure = 0;
  const legs = [];
  for (let i = 0; i < durations.length; i += 2) {
    const station = (first + i / 2) % route.stops.length;
    const origin = route.stops[station];
    const destination = route.stops[(station + 1) % route.stops.length];
    const from = origin.distanceMeters;
    const to = destination.distanceMeters;
    const distance = to > from ? to - from : totalDistanceMeters - from + to;
    const travel = durations[i];
    const key = `${direction}:${station}:${travel}`;
    let sample = legCache.get(key);
    if (!sample) {
      sample = createScheduledLeg(distance, travel);
      legCache.set(key, sample);
    }
    const arrival = departure + travel;
    legs.push({ departure, arrival, from, to, originBerth: origin.berth, destinationBerth: destination.berth, sample });
    departure = arrival + durations[i + 1];
  }
  return { direction, first, route, legs, duration: departure };
}

const patterns = new Map<number, ReturnType<typeof preparePattern>>();
function getPattern(index: number) {
  let pattern = patterns.get(index);
  if (!pattern) {
    pattern = preparePattern(data.patterns[index]);
    patterns.set(index, pattern);
  }
  return pattern;
}

function createTrain(
  dayStart: number,
  row: TimetableData["days"][ServiceDay][number],
): ScheduledTrain {
  const [number, departure, patternIndex] = row;
  const { direction, first, route, legs, duration } = getPattern(patternIndex);
  const departureMs = dayStart + departure * 1_000;
  const arrivalMs = departureMs + duration * 1_000;
  const id = `${dayStart}/${direction}/${number}`;
  const names = data.stations[direction];
  const stationAt = (index: number) => names[(first + index) % names.length];
  const scheduledStops: ScheduledStop[] = [
    { station: stationAt(0), arrivalMs: null, departureMs },
    ...legs.map((leg, i) => ({
      station: stationAt(i + 1),
      arrivalMs: departureMs + leg.arrival * 1_000,
      departureMs: i + 1 < legs.length ? departureMs + legs[i + 1].departure * 1_000 : null,
    })),
  ];

  function findLegIndex(elapsed: number) {
    let low = 0,
      high = legs.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (legs[mid].departure <= elapsed) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  function getMotion(time: number): SubwayTrainMotion {
    const elapsed = (time - departureMs) / 1_000;
    const leg = legs[findLegIndex(elapsed)];
    if (elapsed < 0 || elapsed >= leg.arrival) {
      return {
        id,
        phase: "dwelling",
        motion: "dwelling",
        platformBerth: elapsed < 0 ? leg.originBerth : leg.destinationBerth,
        frontDistanceMeters: elapsed < 0 ? leg.from : leg.to,
        speedMetersPerSecond: 0,
        accelerationMetersPerSecondSquared: 0,
      };
    }
    const state = leg.sample(elapsed - leg.departure);
    return {
      id,
      phase: "moving",
      motion: state.motion,
      platformBerth: elapsed === leg.departure ? leg.originBerth : undefined,
      frontDistanceMeters: (leg.from + state.distanceMeters) % route.sampler.totalDistanceMeters,
      speedMetersPerSecond: state.speedMetersPerSecond,
      accelerationMetersPerSecondSquared: state.accelerationMetersPerSecondSquared,
    };
  }

  function getStopEvent(time: number) {
    if (time < departureMs || time >= arrivalMs) return null;
    const elapsed = (time - departureMs) / 1_000;
    const legIndex = findLegIndex(elapsed);
    const leg = legs[legIndex];
    // 역 사이에서는 현재 구간의 출발역, 정차 중에는 다음 구간의 출발역을 가리킨다.
    const stopIndex = elapsed >= leg.arrival ? legIndex + 1 : legIndex;
    const stop = scheduledStops[stopIndex];
    const leaving = stop.departureMs ?? arrivalMs;
    if (time > leaving + 4_000) return null;
    return { ...stop, departureMs: leaving };
  }

  return {
    id,
    number,
    departureMs,
    arrivalMs,
    direction,
    sampler: route.sampler,
    origin: data.stations[direction][first],
    destination: stationAt(legs.length),
    scheduledStops,
    getMotion,
    getStopEvent,
    getLeadPose(time) {
      const state = getMotion(time);
      return { ...state, lead: getLine2CarPose(route.sampler, state.frontDistanceMeters, 0) };
    },
    getState(time) {
      const state = getMotion(time);
      return {
        ...state,
        carPoses: Array.from({ length: LINE_2_MAIN_CAR_COUNT }, (_, i) =>
          getLine2CarPose(route.sampler, state.frontDistanceMeters, i),
        ),
      };
    },
  };
}

export function getLine2CarPose(sampler: SubwayRouteSampler, front: number, carIndex: number): SubwayTrainCarPose {
  const length = sampler.totalDistanceMeters;
  const distanceMeters = (front - SUBWAY_TRAIN_CAR_SPACING_METERS * carIndex + length) % length;
  return {
    carIndex,
    distanceMeters,
    ...sampleSubwayRouteChordPose(sampler, distanceMeters, SUBWAY_TRAIN_BOGIE_OFFSET_METERS),
  };
}

export function getLine2StationDirections(station: string) {
  const inner = data.stations["inner-loop"];
  const outer = data.stations["outer-loop"];
  const i = inner.indexOf(station);
  const j = outer.indexOf(station);
  if (i < 0 || j < 0) return null;
  return {
    "inner-loop": inner[(i + 1) % inner.length],
    "outer-loop": outer[(j + 1) % outer.length],
  };
}

export function getUpcomingStops(train: ScheduledTrain, time: number, count: number) {
  const stops = train.scheduledStops;
  const scheduledTime = train.serviceClock?.toSchedule(time) ?? time;
  let low = 1;
  let high = stops.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (stops[mid].arrivalMs! <= scheduledTime) low = mid + 1;
    else high = mid;
  }
  return stops.slice(low, low + count) as (ScheduledStop & { arrivalMs: number })[];
}

let cachedMidnight = NaN,
  fleet: ScheduledTrain[] = [],
  active: ScheduledTrain[] = [];
let activeSince = Infinity,
  activeUntil = -Infinity;

// 영업일 안에서 동일한 차량 객체를 유지하고, 실제 시·종착 시각을 지날 때만 목록을 변경한다.
export function getScheduledServiceFleet(timestampMs: number): readonly ScheduledTrain[] {
  const midnight = getSubwayServiceMidnight(timestampMs);
  if (midnight !== cachedMidnight) {
    cachedMidnight = midnight;
    fleet = data.days[getLine2ServiceDay(timestampMs)].map((row) => createTrain(midnight, row));
    activeSince = Infinity;
  }
  return fleet;
}

export function getScheduledFleet(timestampMs: number): ScheduledTrain[] {
  getScheduledServiceFleet(timestampMs);
  const midnight = cachedMidnight;
  if (timestampMs >= activeSince && timestampMs < activeUntil) return active;
  active = [];
  activeSince = midnight + 3 * HOUR;
  activeUntil = activeSince + DAY;
  for (const train of fleet) {
    if (train.departureMs <= timestampMs && timestampMs < train.arrivalMs) active.push(train);
    for (const boundary of [train.departureMs, train.arrivalMs]) {
      if (boundary > timestampMs) activeUntil = Math.min(activeUntil, boundary);
      else activeSince = Math.max(activeSince, boundary);
    }
  }
  return active;
}
