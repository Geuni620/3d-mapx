import type { SubwayPosition } from "../../../shared/subway-position";
import { line2StationName } from "./line-2-station-board";
import { getLine2CarPose, getScheduledFleet, getScheduledServiceFleet, getSubwayServiceMidnight, type ScheduledTrain } from "./line-2-timetable";
import type { SubwayTrainMotion } from "./line-2-train-simulation";
import { LINE_2_MAIN_CAR_COUNT } from "./subway-train-model";
import { clockTransition, sampleClock, scheduledClock } from "./line-2-service-clock";

export const LINE_2_POSITION_MAX_AGE_MS = 10 * 60_000;

const MAX_CLOCK_SKEW_MS = 5_000;
const MAX_INFERRED_OFFSET_MS = 12 * 60_000;

function stationName(value: string) {
  return line2StationName(value).replace(/(?:종착|행)$/, "");
}

export function matchLine2Position(train: ScheduledTrain, row: SubwayPosition, now: number) {
  const inferred = row.trainNo !== train.number;
  if (inferred && (!/^[3678]\d{3}$/.test(row.trainNo) || train.number !== "2" + row.trainNo.slice(1))) return;
  if ((row.updnLine === "0" ? "inner-loop" : "outer-loop") !== train.direction) return;
  const terminal = stationName(row.statnTnm);
  if ((inferred && !terminal) || (terminal && terminal !== train.destination)) return;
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
  if (scheduledAt === undefined) return;
  const scheduleOffset = scheduledAt - observedAt;
  if (inferred && Math.abs(scheduleOffset) > MAX_INFERRED_OFFSET_MS) return;
  return { reportedAt, observedAt, scheduleOffset, sourceNumber: row.trainNo, inferred };
}

type Match = NonNullable<ReturnType<typeof matchLine2Position>>;
type Correction = Match & {
  appliedAt: number;
  adjust: ReturnType<typeof clockTransition>;
  fallback: ReturnType<typeof clockTransition>;
};

function liveRun(base: ScheduledTrain) {
  const history: Correction[] = [];
  let initial = scheduledClock;
  const correctionAt = (time: number) => history.findLast(item => item.appliedAt <= time);
  function clockAt(time: number) {
    const item = correctionAt(time);
    if (!item) return initial;
    return sampleClock(time < item.fallback.start ? item.adjust : item.fallback, time);
  }
  const toSchedule = (time: number) => time + clockAt(time).offset;
  function toWallTime(scheduled: number) {
    if (!history.length || toSchedule(scheduled) === scheduled) return scheduled;
    // 역 시각과 현재 위치 모두 같은 단조 증가 시계를 쓴다. 서비스일 안의 해를 1ms 이내로 찾는다.
    let low = scheduled - 86_400_000;
    let high = scheduled + 86_400_000;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (toSchedule(mid) >= scheduled) high = mid;
      else low = mid;
    }
    return high;
  }
  function getMotion(time: number): SubwayTrainMotion {
    const { offset, drift, driftPerSecond } = clockAt(time);
    const motion = base.getMotion(time + offset);
    if (!drift && !driftPerSecond) return motion;
    const rate = 1 + drift;
    const acceleration = motion.accelerationMetersPerSecondSquared * rate * rate
      + motion.speedMetersPerSecond * driftPerSecond;
    return { ...motion, speedMetersPerSecond: motion.speedMetersPerSecond * rate,
      accelerationMetersPerSecondSquared: acceleration,
      motion: motion.phase === "dwelling" ? "dwelling" : acceleration > 0.01 ? "accelerating"
        : acceleration < -0.01 ? "braking" : "cruising" };
  }
  const train: ScheduledTrain = {
    ...base, getMotion,
    inferredNumber(time) {
      const item = correctionAt(time);
      return item?.inferred && time < item.fallback.start ? item.sourceNumber : undefined;
    },
    realtimeDelaySeconds(time) {
      const item = correctionAt(time);
      if (!item || time >= item.fallback.start) return null;
      return Math.round(-item.scheduleOffset / 1_000);
    },
    serviceClock: { toSchedule, toWallTime },
    getLeadPose(time) {
      const motion = getMotion(time);
      return { ...motion, lead: getLine2CarPose(base.sampler, motion.frontDistanceMeters, 0) };
    },
    getState(time) {
      const motion = getMotion(time);
      return { ...motion, carPoses: Array.from({ length: LINE_2_MAIN_CAR_COUNT }, (_, car) =>
        getLine2CarPose(base.sampler, motion.frontDistanceMeters, car)) };
    },
    getStopEvent(time) {
      const event = base.getStopEvent(toSchedule(time));
      return event && { ...event, arrivalMs: event.arrivalMs === null ? null : toWallTime(event.arrivalMs),
        departureMs: toWallTime(event.departureMs) };
    },
  };
  function accept(match: Match, now: number) {
    const last = history.at(-1);
    if (last && (last.reportedAt > match.reportedAt ||
      (last.reportedAt === match.reportedAt && (!last.inferred || match.inferred)))) return false;
    const outside = now < train.departureMs || now >= train.arrivalMs;
    if (outside) {
      // 이미 지도에서 빠진 지연 열차의 첫 관측은 보고된 구간에서 시작한다.
      history.length = 0;
      initial = { ...scheduledClock, offset: match.scheduleOffset };
    }
    const adjust = !outside && last && now < last.fallback.start && last.scheduleOffset === match.scheduleOffset
      ? last.adjust : clockTransition(now, clockAt(now), match.scheduleOffset);
    const expiry = match.observedAt + LINE_2_POSITION_MAX_AGE_MS;
    const fallback = clockTransition(expiry, sampleClock(adjust, expiry), 0);
    history.push({ ...match, appliedAt: now, adjust, fallback });
    train.departureMs = toWallTime(base.departureMs);
    train.arrivalMs = toWallTime(base.arrivalMs);
    return true;
  }
  return { base, train, accept, correctionAt };
}

interface Line2PositionStatus {
  newest: number | null;
  matched: number;
  inferred: number;
  total: number;
  returning: boolean;
}

export function createLine2Realtime(isLive: () => boolean) {
  // 날짜별 통계가 시간표의 내부 캐시를 교체해도 현재 영업일의 보정과 추적 대상은 유지한다.
  type Run = ReturnType<typeof liveRun>;
  const runs = new Map<ScheduledTrain, Run>();
  const byNumber = new Map<string, Run[]>();
  let day = NaN;
  let since = Infinity, until = -Infinity;
  let fleet: ScheduledTrain[] = [];

  function loadDay(now: number) {
    const midnight = getSubwayServiceMidnight(now);
    if (midnight === day) return;
    day = midnight;
    runs.clear();
    byNumber.clear();
    for (const base of getScheduledServiceFleet(now)) {
      const run = liveRun(base);
      runs.set(run.train, run);
      const group = byNumber.get(base.number) ?? [];
      group.push(run);
      byNumber.set(base.number, group);
    }
    since = Infinity;
  }
  function getFleet(time: number) {
    if (!isLive()) return getScheduledFleet(time);
    loadDay(time);
    if (time >= since && time < until) return fleet;
    fleet = [];
    since = -Infinity;
    until = Infinity;
    for (const { train } of runs.values()) {
      if (time >= train.departureMs && time < train.arrivalMs) fleet.push(train);
      for (const boundary of [train.departureMs, train.arrivalMs]) {
        if (boundary <= time) since = Math.max(since, boundary);
        else until = Math.min(until, boundary);
      }
    }
    return fleet;
  }
  return {
    getFleet,
    update(rows: SubwayPosition[], now: number) {
      loadDay(now);
      const candidates = new Map<Run, Map<string, Match>>();
      for (const row of rows) {
        const group = byNumber.get(row.trainNo) ?? byNumber.get("2" + row.trainNo.slice(1));
        if (!group) continue;
        const matching = group.flatMap(run => {
          const match = matchLine2Position(run.base, row, now);
          return match ? [{ run, match }] : [];
        });
        if (matching.length !== 1) continue;
        const { run, match } = matching[0];
        const sources = candidates.get(run) ?? new Map<string, Match>();
        if (match.reportedAt > (sources.get(row.trainNo)?.reportedAt ?? -Infinity)) sources.set(row.trainNo, match);
        candidates.set(run, sources);
      }
      let accepted = 0;
      for (const [run, sources] of candidates) {
        const number = run.base.number;
        const match = sources.get(number) ?? (sources.size === 1 ? sources.values().next().value : undefined);
        if (!match) continue;
        const prior = run.correctionAt(now);
        if (match.inferred && prior && now < prior.fallback.start && prior.sourceNumber !== match.sourceNumber) continue;
        if (run.accept(match, now)) since = Infinity;
        accepted++;
      }
      return accepted;
    },
    status(time: number): Line2PositionStatus {
      let newest = -Infinity, matched = 0, inferred = 0, returning = false;
      const active = getFleet(time);
      if (isLive()) for (const train of active) {
        const c = runs.get(train)?.correctionAt(time);
        if (!c) continue;
        if (time < c.fallback.start) {
          newest = Math.max(newest, c.observedAt);
          matched++;
          if (c.inferred) inferred++;
        } else if (time < c.fallback.start + c.fallback.duration && (c.fallback.from.offset || c.fallback.from.drift)) {
          returning = true;
        }
      }
      return { newest: Number.isFinite(newest) ? newest : null, matched, inferred, total: active.length, returning };
    },
  };
}

export function line2Freshness(status: Line2PositionStatus, time: number, available: boolean) {
  if (status.newest === null) return status.returning ? "시간표 복귀 중" : "시간표";
  const age = Math.max(0, Math.floor((time - status.newest) / 1_000));
  const elapsed = age < 60 ? `${age}초` : `${Math.floor(age / 60)}분`;
  return `${available ? "실시간" : "최근 관측"} ${status.matched}/${status.total}${status.inferred ? ` (추정 ${status.inferred})` : ""} · ${elapsed} 전`;
}
