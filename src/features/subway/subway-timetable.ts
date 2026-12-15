import timetableJson from "./data/subway-timetable.json?raw";
import { getLine2ServiceDay, getSubwayServiceMidnight } from "./line-2-timetable";
import { createScheduledLeg } from "./line-2-train-simulation";
import type { SubwayCoordinate } from "./osm-subway-network";
import type { SubwayLineNumber } from "./subway-constants";
import { calculateCoordinateDistanceMeters, createSubwayRouteSampler, type SubwayRouteSampler } from "./subway-route-sampler";
import { createElevatedSubwayRoute } from "./subway-elevation";
import { trackRanges } from "./track-position";
import { getPlatformBerth, getTimetablePathJoin, getTimetablePredecessor, type PlatformBerth } from "./platform-berths";

type ServiceDay = ReturnType<typeof getLine2ServiceDay>;
export type TimetableTrip = [
  line: SubwayLineNumber, start: number, end: number, pattern: number, carCount: 4 | 6 | 8 | 10,
  journey: number,
];
type TimetableLeg = [leg: number, travel: number, dwell: number, passesStation: 0 | 1];

interface Timetable {
  paths: SubwayCoordinate[][];
  legs: [path: number, fromMeters: number, toMeters: number][];
  patterns: TimetableLeg[][];
  journeys: [origin: string, destination: string][];
  days: Record<ServiceDay, TimetableTrip[]>;
}

const timetable: Timetable = JSON.parse(timetableJson);
const samplers = new Map<number, SubwayRouteSampler>();
const scheduledLegs = new Map<string, ReturnType<typeof createScheduledLeg>>();
interface MotionLeg {
  sampler?: SubwayRouteSampler;
  from: number;
  to: number;
  average: number;
  originBerth?: PlatformBerth;
  destinationBerth?: PlatformBerth;
}

function joinedSampler(before: SubwayRouteSampler, after: SubwayRouteSampler,
  [beforeJoin, afterJoin]: [number, number], incoming: boolean): SubwayRouteSampler {
  const shift = afterJoin - beforeJoin;
  const join = incoming ? beforeJoin : afterJoin;
  const at = (distance: number): [SubwayRouteSampler, number] =>
    distance <= join
      ? [before, incoming ? distance : distance - shift]
      : [after, incoming ? distance + shift : distance];
  return {
    ...(incoming ? before : after),
    sample(distance) {
      const [route, d] = at(distance);
      return route.sample(d);
    },
    project(coordinate) {
      const a = before.project(coordinate), b = after.project(coordinate);
      if (a.distanceMeters <= beforeJoin && (b.distanceMeters < afterJoin || a.offsetMeters <= b.offsetMeters)) {
        return { ...a, distanceMeters: incoming ? a.distanceMeters : a.distanceMeters + shift };
      }
      if (b.distanceMeters >= afterJoin) {
        return { ...b, distanceMeters: incoming ? b.distanceMeters - shift : b.distanceMeters };
      }
      const pose = before.sample(beforeJoin);
      return { ...pose, distanceMeters: join, offsetMeters: calculateCoordinateDistanceMeters(pose.coordinate, coordinate) };
    },
    elevationAt(distance) {
      const [route, d] = at(distance);
      return route.elevationAt?.(d) ?? 0;
    },
    trackPositionAt(distance) {
      const [route, d] = at(distance);
      return route.trackPositionAt?.(d) ?? "unknown";
    },
  };
}

const motionPatterns = new Map<number, MotionLeg[]>();
function motionLegs(pattern: number, line: SubwayLineNumber, cars: number) {
  const key = pattern * 16 + cars;
  let prepared = motionPatterns.get(key);
  if (!prepared) {
    const legs = timetable.patterns[pattern];
    const routes = legs.map(([id]) => getPathSampler(line, timetable.legs[id][0]));
    const shifts = new Map<number, number>();
    for (let i = 1; i < legs.length; i++) {
      const before = routes[i - 1], after = routes[i];
      if (!before || !after || before === after) continue;
      const join = getTimetablePathJoin(legs[i - 1][0], legs[i][0]);
      if (!join) continue;
      routes[i - 1] = joinedSampler(before, after, join, true);
      routes[i] = joinedSampler(before, after, join, false);
      shifts.set(i, join[1] - join[0]);
    }
    prepared = [];
    for (const [i, [id, travel, , passes]] of legs.entries()) {
      const [path, start, end] = timetable.legs[id];
      const sampler = routes[i];
      const stopAt = (nominal: number) => sampler && getPlatformBerth("t" + path, nominal, cars, line, sampler);
      const shift = shifts.get(i);
      const previous = prepared[i - 1];
      let originBerth = shift === undefined && !legs[i - 1]?.[3] ? stopAt(start) : undefined;
      if (shift !== undefined && previous.destinationBerth) {
        const berth = previous.destinationBerth;
        originBerth = { ...berth, start: berth.start + shift, end: berth.end + shift, leadCenter: berth.leadCenter + shift };
      }
      const destinationBerth = passes ? undefined : stopAt(end);
      const from = shift === undefined ? originBerth?.leadCenter ?? start : previous.to + shift;
      const to = destinationBerth?.leadCenter ?? end;
      prepared.push({ sampler, from, to, average: (to - from) / travel, originBerth, destinationBerth });
    }
    motionPatterns.set(key, prepared);
  }
  return prepared;
}

export function getSubwayServiceSecond(timestampMs: number): number {
  return (timestampMs - getSubwayServiceMidnight(timestampMs)) / 1000;
}

export function getSubwayTripJourney(trip: TimetableTrip) {
  const [origin, destination] = timetable.journeys[trip[5]];
  return { origin, destination };
}

export function getSubwayTripLegs(trip: TimetableTrip): readonly TimetableLeg[] {
  return timetable.patterns[trip[3]];
}

export function getScheduledSubwayTrips(timestampMs: number): readonly TimetableTrip[] {
  return timetable.days[getLine2ServiceDay(timestampMs)];
}

export function getActiveSubwayTrips(
  timestampMs: number,
  selectedLines: readonly SubwayLineNumber[],
): TimetableTrip[] {
  const seconds = getSubwayServiceSecond(timestampMs);
  return getScheduledSubwayTrips(timestampMs).filter(
    ([line, start, end]) => selectedLines.includes(line) && start <= seconds && seconds < end,
  );
}

function getPathSampler(line: SubwayLineNumber, path: number): SubwayRouteSampler | undefined {
  let sampler = samplers.get(path);
  if (!sampler) {
    // 운행 관계는 종종 플랫폼 중간에서 끝난다. 편성의 나머지 칸도 끝 선분 접선을 따라 배치한다.
    sampler = createElevatedSubwayRoute(line, timetable.paths[path], false, trackRanges.timetable[path], 650);
    const ref = getTimetablePredecessor(path);
    if (sampler && ref) {
      const base = sampler;
      const prefix = createElevatedSubwayRoute(line, timetable.paths[ref.path].slice(ref.first, ref.origin + 1), false);
      const through = getPathSampler(line, ref.path);
      if (prefix && through) {
        const length = prefix.totalDistanceMeters;
        const onThrough = (d: number) => ref.measure + Math.max(-length, d);
        // 0m에서 원래 정차점에 붙도록 공통 선로의 끝을 고정한다. 영업 구간은 원래 샘플러를 쓴다.
        sampler = { ...base,
          sample: d => d < 0 ? prefix.sample(length + d) : base.sample(d),
          elevationAt: d => (d < 0 ? through.elevationAt?.(onThrough(d)) : base.elevationAt?.(d)) ?? 0,
          trackPositionAt: d => (d < 0 ? through.trackPositionAt?.(onThrough(d)) : base.trackPositionAt?.(d)) ?? "unknown",
          project(coordinate) {
            const before = prefix.project(coordinate), after = base.project(coordinate);
            return before.offsetMeters < after.offsetMeters
              ? { ...before, distanceMeters: before.distanceMeters - length } : after;
          },
        };
      }
    }
    if (sampler) samplers.set(path, sampler);
  }
  return sampler;
}

export function getSubwayLegEnd(line: SubwayLineNumber, leg: number) {
  const [path, , end] = timetable.legs[leg];
  return getPathSampler(line, path)?.sample(end).coordinate;
}

export interface SubwayTripLegRoute {
  legId: number;
  travel: number;
  dwell: number;
  passesStation: boolean;
  from: number;
  to: number;
  sampler?: SubwayRouteSampler;
}

export function getSubwayTripLegRoutes(trip: TimetableTrip): SubwayTripLegRoute[] {
  const legs = timetable.patterns[trip[3]];
  const prepared = regionalMotionLegs(trip[3]);
  return legs.map(([legId, travel, dwell, passes], index) => ({
    legId,
    travel,
    dwell,
    passesStation: passes === 1,
    from: prepared[index].from,
    to: prepared[index].to,
    sampler: prepared[index].sampler,
  }));
}

// 광역 점은 시간표의 원래 역간 거리를 쓴다. 픽셀보다 작은 승강장 끝·차체 정렬은 확대할 때 계산한다.
const regionalPatterns = new Map<number, MotionLeg[]>();
const regionalSamplers = new Map<number, SubwayRouteSampler>();
function regionalMotionLegs(pattern: number) {
  let prepared = regionalPatterns.get(pattern);
  if (!prepared) {
    prepared = timetable.patterns[pattern].map(([leg,travel]) => {
      const [path,from,to] = timetable.legs[leg];
      let sampler = regionalSamplers.get(path);
      if (!sampler) {
        sampler = createSubwayRouteSampler(timetable.paths[path],{closed:false});
        if (sampler) regionalSamplers.set(path,sampler);
      }
      return {sampler,from,to,average:(to-from)/travel};
    });
    regionalPatterns.set(pattern,prepared);
  }
  return prepared;
}

export function sampleSubwayTrip(
  [line, start, end, pattern, carCount]: TimetableTrip,
  seconds: number,
  regional = false,
) {
  if (seconds < start || seconds > end) return undefined;
  let elapsed = seconds - start;
  const legs = timetable.patterns[pattern];
  for (let index = 0; index < legs.length; index++) {
    const [leg, travel, dwell] = legs[index];
    if (elapsed < travel + dwell || (seconds === end && index === legs.length - 1)) {
      const [path] = timetable.legs[leg];
      const prepared = regional ? regionalMotionLegs(pattern) : motionLegs(pattern, line, carCount);
      const sampler = prepared[index].sampler;
      if (!sampler) return undefined;
      const motion = sampleLegMotion(legs, prepared, index, elapsed);
      const distance = prepared[index].from + motion.distanceMeters;
      return {
        line,
        carCount,
        sampler,
        path: timetable.paths[path],
        frontDistanceMeters: distance,
        platformBerth: elapsed >= travel ? prepared[index].destinationBerth :
          elapsed === 0 ? prepared[index].originBerth : undefined,
        front: sampler.sample(distance).coordinate,
        speedMetersPerSecond: motion.speedMetersPerSecond,
        dwelling: elapsed >= travel,
        dwellElapsedSeconds: Math.max(0, elapsed - travel),
        dwellSeconds: elapsed >= travel ? dwell : 0,
      };
    }
    elapsed -= travel + dwell;
  }
}

function sampleLegMotion(legs: TimetableLeg[], prepared: MotionLeg[], index: number, elapsed: number) {
  const [leg, travel, , passesStation] = legs[index];
  const distance = prepared[index].to - prepared[index].from;
  if (elapsed >= travel) return { distanceMeters: distance, speedMetersPerSecond: 0 };

  const previous = legs[index - 1];
  const passesPreviousStation = Boolean(previous?.[3]);
  if (!passesStation && !passesPreviousStation) {
    const key = `${leg}:${travel}:${distance}`;
    let sample = scheduledLegs.get(key);
    if (!sample) {
      sample = createScheduledLeg(distance, travel);
      scheduledLegs.set(key, sample);
    }
    return sample(elapsed);
  }

  // 통과 지점 양쪽에 같은 속도를 적용한다. 각 구간의 평균 속도 이하인 기울기는 역주행을 막는다.
  const average = distance / travel;
  const startSpeed = passesPreviousStation ? Math.min(average, prepared[index - 1].average) : 0;
  const endSpeed = passesStation ? Math.min(average, prepared[index + 1].average) : 0;
  const t = elapsed / travel;
  const a = travel * (startSpeed + endSpeed) - 2 * distance;
  const b = 3 * distance - travel * (2 * startSpeed + endSpeed);
  return {
    distanceMeters: ((a * t + b) * t + travel * startSpeed) * t,
    speedMetersPerSecond: (3 * a * t * t + 2 * b * t) / travel + startSpeed,
  };
}
