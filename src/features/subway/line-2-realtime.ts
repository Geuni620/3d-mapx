import type { SubwayPosition } from "../../../shared/subway-position";
import { line2StationName } from "./line-2-station-board";
import { getLine2CarPose, getScheduledFleet, type ScheduledTrain } from "./line-2-timetable";
import { LINE_2_MAIN_CAR_COUNT } from "./subway-train-model";

export const LINE_2_POSITION_MAX_AGE_MS = 10 * 60_000;
const TRAIL_HISTORY_MS = 155_000;
const MAX_CLOCK_SKEW_MS = 5_000;

function stationName(value: string) {
  return line2StationName(value).replace(/(?:종착|행)$/, "");
}

export function matchLine2Position(train: ScheduledTrain, row: SubwayPosition, now: number) {
  if (row.trainNo !== train.number || (row.updnLine === "0" ? "inner-loop" : "outer-loop") !== train.direction) return;
  const terminal = stationName(row.statnTnm);
  if (terminal && terminal !== train.destination) return;
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row.recptnDt)) return;
  const reportedAt = Date.parse(row.recptnDt.replace(" ", "T") + "+09:00");
  if (!Number.isFinite(reportedAt) || reportedAt > now + MAX_CLOCK_SKEW_MS || now - reportedAt >= LINE_2_POSITION_MAX_AGE_MS) return;
  const observedAt = Math.min(reportedAt, now);

  const station = stationName(row.statnNm);
  let scheduledAt: number | undefined;
  for (const [index, stop] of train.scheduledStops.entries()) {
    if (stop.station !== station) continue;
    const previous = train.scheduledStops[index - 1];
    let candidate = stop.arrivalMs ?? stop.departureMs;
    if (row.trainSttus === "2") candidate = stop.departureMs;
    if (row.trainSttus === "3") candidate = previous?.departureMs ?? null;
    if (row.trainSttus === "0" && candidate !== null && previous?.departureMs != null) {
      // 진입 시점의 정확한 좌표가 없으므로 이전 역에서 출발한 뒤 소요시간의 90% 지점으로 둔다.
      candidate = previous.departureMs + (candidate - previous.departureMs) * 0.9;
    }
    if (candidate !== null && (scheduledAt === undefined || Math.abs(candidate - observedAt) < Math.abs(scheduledAt - observedAt))) {
      scheduledAt = candidate;
    }
  }
  if (scheduledAt !== undefined) return { reportedAt, observedAt, scheduleOffset: scheduledAt - observedAt };
}

type Match = NonNullable<ReturnType<typeof matchLine2Position>>;
type Transition = { start: number; duration: number; offset: number };
type Correction = Match & { adjust: Transition; fallback: Transition };

function wrap(distance: number, length: number) {
  return ((distance % length) + length) % length;
}

function transition(start: number, from: number, to: number, length: number): Transition {
  const offset = wrap(from - to + length / 2, length) - length / 2;
  return { start, offset, duration: Math.min(60_000, Math.max(14_000, Math.abs(offset) / 0.045)) };
}

function remaining(transition: Transition, at: number) {
  const progress = Math.min(1, Math.max(0, (at - transition.start) / transition.duration));
  return 1 - progress * progress * (3 - 2 * progress);
}

export function createLine2Realtime(isLive: () => boolean) {
  const corrections = new WeakMap<ScheduledTrain, Correction[]>();
  const wrapped = new WeakMap<ScheduledTrain, ScheduledTrain>();
  let previousFleet: ScheduledTrain[] | undefined;
  let liveFleet: ScheduledTrain[] = [];

  function correctionAt(train: ScheduledTrain, at: number) {
    return corrections.get(train)?.findLast(item => item.adjust.start <= at);
  }

  function sample(train: ScheduledTrain, time: number, correction = correctionAt(train, time)) {
    const fallback = correction && time >= correction.fallback.start;
    const offset = fallback ? 0 : correction?.scheduleOffset ?? 0;
    const motion = train.getMotion(time + offset);
    if (!correction) return motion;
    const easing = fallback ? correction.fallback : correction.adjust;
    const delta = easing.offset * remaining(easing, time);
    if (Math.abs(delta) < 1e-6) return motion;
    return {
      ...motion,
      frontDistanceMeters: wrap(motion.frontDistanceMeters + delta, train.sampler.totalDistanceMeters),
    };
  }

  function wrapTrain(train: ScheduledTrain): ScheduledTrain {
    const existing = wrapped.get(train);
    if (existing) return existing;
    const getMotion = (time: number) => sample(train, time);
    const result: ScheduledTrain = {
      ...train,
      getMotion,
      getLeadPose(time) {
        const motion = getMotion(time);
        return { ...motion, lead: getLine2CarPose(train.sampler, motion.frontDistanceMeters, 0) };
      },
      getState(time) {
        const motion = getMotion(time);
        return {
          ...motion,
          carPoses: Array.from({ length: LINE_2_MAIN_CAR_COUNT }, (_, car) =>
            getLine2CarPose(train.sampler, motion.frontDistanceMeters, car)),
        };
      },
      getStopEvent(time) {
        const correction = correctionAt(train, time);
        if (!correction) return train.getStopEvent(time);
        const fallback = time >= correction.fallback.start;
        const easing = fallback ? correction.fallback : correction.adjust;
        // 보정 중에는 화면 속 열차가 추정 정차역 승강장에 있지 않을 수 있다.
        if (Math.abs(easing.offset * remaining(easing, time)) >= 1e-6) return null;
        const shift = fallback ? 0 : correction.scheduleOffset;
        const event = train.getStopEvent(time + shift);
        return event && {
          ...event,
          arrivalMs: event.arrivalMs === null ? null : event.arrivalMs - shift,
          departureMs: event.departureMs - shift,
        };
      },
    };
    wrapped.set(train, result);
    return result;
  }

  return {
    getFleet(time: number) {
      const fleet = getScheduledFleet(time);
      if (!isLive()) return fleet;
      if (fleet !== previousFleet) {
        previousFleet = fleet;
        liveFleet = fleet.map(wrapTrain);
      }
      return liveFleet;
    },
    update(rows: SubwayPosition[], now: number) {
      const fleet = new Map(getScheduledFleet(now).map(train => [train.number, train]));
      const matches = new Map<ScheduledTrain, Match>();
      for (const row of rows) {
        const train = fleet.get(row.trainNo);
        if (!train) continue;
        const match = matchLine2Position(train, row, now);
        if (match && match.reportedAt > (matches.get(train)?.reportedAt ?? -Infinity)) matches.set(train, match);
      }
      for (const [train, match] of matches) {
        const history = corrections.get(train) ?? [];
        if (match.reportedAt <= (history.at(-1)?.reportedAt ?? -Infinity)) continue;
        const length = train.sampler.totalDistanceMeters;
        const adjust = transition(now, sample(train, now).frontDistanceMeters,
          train.getMotion(now + match.scheduleOffset).frontDistanceMeters, length);
        const expiry = match.observedAt + LINE_2_POSITION_MAX_AGE_MS;
        const liveAtExpiry = train.getMotion(expiry + match.scheduleOffset).frontDistanceMeters
          + adjust.offset * remaining(adjust, expiry);
        const fallback = transition(expiry, liveAtExpiry, train.getMotion(expiry).frontDistanceMeters, length);
        const keep = Math.max(0, history.findLastIndex(item => item.adjust.start <= now - TRAIL_HISTORY_MS));
        corrections.set(train, [...history.slice(keep), { ...match, adjust, fallback }]);
      }
    },
    newestObservation(time: number) {
      let newest = -Infinity;
      for (const train of getScheduledFleet(time)) {
        const correction = correctionAt(train, time);
        if (correction && time < correction.fallback.start) newest = Math.max(newest, correction.observedAt);
      }
      return Number.isFinite(newest) ? newest : null;
    },
  };
}
