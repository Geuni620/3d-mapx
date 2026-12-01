import { getReplayProfile } from "../night-pulse/day-profile";
import { selectTrainShot } from "../cinema/cinema-sequence";
import { describe, expect, it } from "vitest";
import type { SubwayPosition } from "../../../shared/subway-position";
import { createLine2Realtime, LINE_2_POSITION_MAX_AGE_MS, matchLine2Position, line2Freshness } from "./line-2-realtime";
import { getScheduledFleet, getUpcomingStops } from "./line-2-timetable";

const start = Date.parse("2026-11-20T05:30:00+09:00");
const at = (seconds: number) => start + seconds * 1000;
const row: SubwayPosition = {
  trainNo: "2004", statnId: "1002000240", statnNm: "신촌", statnTnm: "성수종착",
  updnLine: "0", trainSttus: "1", recptnDt: "2026-11-20 05:33:00",
};
const scheduled = () => getScheduledFleet(start).find(train => train.number === row.trainNo)!;
const byNumber = (fleet: ReturnType<typeof getScheduledFleet>) => fleet.find(train => train.number === row.trainNo)!;

describe("2호선 본선 실시간 보정", () => {
  it("KST 수신 시각과 역·상태를 맞춰 시간표 구간을 고른다", () => {
    const train = scheduled();
    const now = at(220);
    expect(matchLine2Position(train, row, now)).toMatchObject({ observedAt: at(180), scheduleOffset: -60_000 });
    expect(matchLine2Position(train, { ...row, trainSttus: "2" }, now)?.scheduleOffset).toBe(-30_000);
    expect(matchLine2Position(train, { ...row, trainSttus: "0" }, now)?.scheduleOffset).toBe(-72_000);
    expect(matchLine2Position(train, { ...row, trainSttus: "3" }, now)?.scheduleOffset).toBe(-180_000);
    expect(matchLine2Position(train, { ...row, updnLine: "1" }, now)).toBeUndefined();
    expect(matchLine2Position(train, { ...row, statnTnm: "까치산" }, now)).toBeUndefined();
    expect(matchLine2Position(train, { ...row, statnNm: "도림천" }, now)).toBeUndefined();
    expect(matchLine2Position(train, row, at(180) + LINE_2_POSITION_MAX_AGE_MS)).toBeUndefined();
  });

  it("지연을 보정해 시간표 역간 궤적을 따르고 새 관측을 받아도 위치가 이어진다", () => {
    const model = createLine2Realtime(() => true);
    const train = scheduled();
    const live = byNumber(model.getFleet(at(220)));
    const position = (t: number) => live.getMotion(t).frontDistanceMeters;
    const before = position(at(220));
    model.update([row], at(220));
    expect(position(at(220))).toBeCloseTo(before, 6);
    const settledAt = at(305);
    expect(live.getMotion(settledAt)).toEqual(train.getMotion(settledAt - 60_000));
    expect(live.getLeadPose(settledAt).lead).toEqual(live.getState(settledAt).carPoses[0]);

    const beforeRefresh = position(at(310));
    model.update([{ ...row, statnNm: "이대", trainSttus: "2", recptnDt: "2026-11-20 05:34:58" }], at(310));
    expect(position(at(310))).toBeCloseTo(beforeRefresh, 6);
    model.update([row], at(311));
    expect(model.status(at(311)).newest).toBe(at(298));
  });

  it("관측 후 10분에서 시간표로 연속 전환하며 시간표 리플레이에는 보정을 적용하지 않는다", () => {
    let liveMode = true;
    const model = createLine2Realtime(() => liveMode);
    const train = scheduled();
    const live = byNumber(model.getFleet(at(220)));
    model.update([row], at(220));
    const expiry = at(180) + LINE_2_POSITION_MAX_AGE_MS;
    expect(model.status(expiry - 1).newest).toBe(at(180));
    expect(model.status(expiry).newest).toBeNull();
    expect(live.getMotion(expiry).frontDistanceMeters).toBeCloseTo(
      train.getMotion(expiry - 60_000).frontDistanceMeters, 6,
    );
    expect(live.getMotion(expiry + 81_000)).toEqual(train.getMotion(expiry + 81_000));
    liveMode = false;
    expect(byNumber(model.getFleet(at(281)))).toBe(train);
  });

  it("실시간 데이터가 없으면 지도 위치와 정차 정보를 시간표에서 읽는다", () => {
    const model = createLine2Realtime(() => true);
    const train = scheduled();
    const time = at(131);
    const displayed = byNumber(model.getFleet(time));
    expect(displayed.getState(time)).toEqual(train.getState(time));
    expect(displayed.getStopEvent(time)).toEqual(train.getStopEvent(time));
    expect(model.status(time).newest).toBeNull();
  });
});

const kstField = (time: number) => new Date(time + 9 * 3_600_000).toISOString().slice(0, 19).replace("T", " ");

it("리플레이 메뉴의 날짜별 통계 조회 후에도 같은 객체와 보정 궤적을 따른다", () => {
  const model = createLine2Realtime(() => true);
  model.update([row], at(220));
  const time = at(305);
  const live = byNumber(model.getFleet(time));
  const location = live.getMotion(time);
  getReplayProfile(Date.parse("2026-11-23T00:00:00+09:00"));
  expect(byNumber(model.getFleet(time))).toBe(live);
  expect(live.getMotion(time)).toEqual(location);
  expect(model.status(time).newest).toBe(at(180));
});

it("지연·재보정·만료 구간 모두 역주행을 막고 순간 속도와 위치가 일치한다", () => {
  const model = createLine2Realtime(() => true);
  const t = at(240);
  const live = byNumber(model.getFleet(t));
  model.update([{ ...row, recptnDt: kstField(t) }], t);
  for (let time = t + 100; time < t + 840_000; time += 493) {
    if (time === t + 100 + 493 * 60) {
      const before = live.getMotion(time);
      model.update([{ ...row, recptnDt: kstField(time) }], time);
      const after = live.getMotion(time);
      expect(after.frontDistanceMeters).toBeCloseTo(before.frontDistanceMeters, 5);
      expect(after.speedMetersPerSecond).toBeCloseTo(before.speedMetersPerSecond, 5);
    }
    const motion = live.getMotion(time);
    const next = live.getMotion(time + 5);
    const length = live.sampler.totalDistanceMeters;
    let meters = next.frontDistanceMeters - motion.frontDistanceMeters;
    if (meters < -length / 2) meters += length;
    expect(meters).toBeGreaterThanOrEqual(-0.000001);
    expect(Math.abs(meters / 0.005 - motion.speedMetersPerSecond)).toBeLessThan(0.08);
  }
});

it("뚝섬에서 지연을 보고한 열차를 보정된 성수 도착까지 표시한다", () => {
  const scheduledTrain = scheduled();
  for (const observed of [scheduledTrain.arrivalMs - 65_000, scheduledTrain.arrivalMs + 5_000]) {
    const model = createLine2Realtime(() => true);
    model.update([{ ...row, statnNm: "뚝섬", recptnDt: kstField(observed) }], observed);
    const time = Math.max(scheduledTrain.arrivalMs, observed);
    const live = byNumber(model.getFleet(time));
    expect(live).toBeDefined();
    expect(live.arrivalMs).toBeGreaterThan(time);
    expect(getUpcomingStops(live, time, 1)[0]?.station).toBe("성수");
    expect(getUpcomingStops(live, live.arrivalMs, 1)).toHaveLength(0);
    expect(model.getFleet(live.arrivalMs)).not.toContain(live);
  }
});

it("다음 역과 도착 예상 시각은 보정 시계로, 공표 시각은 원본에서 읽는다", () => {
  const model = createLine2Realtime(() => true);
  model.update([row], at(220));
  const time = at(305);
  const live = byNumber(model.getFleet(time));
  const stops = getUpcomingStops(live, time, 3);
  expect(stops).toEqual(getUpcomingStops(scheduled(), time - 60_000, 3));
  const arrival = live.serviceClock!.toWallTime(stops[0].arrivalMs);
  expect(arrival).toBe(stops[0].arrivalMs + 60_000);
  expect(getUpcomingStops(live, arrival, 1)[0]).toBe(stops[1]);
});

it("감상 모드가 선택과 이후 카메라 프레임에 같은 보정 편성을 사용한다", () => {
  const time = Date.parse("2026-12-01T21:02:00+09:00");
  const model = createLine2Realtime(() => true);
  const observed = time - 220_000;
  model.update([{ ...row, trainNo: "2455", updnLine: "1", statnNm: "합정", recptnDt: kstField(observed) }], observed);
  const live = model.getFleet(time).find(t => t.number === "2455")!;
  const shot = selectTrainShot(time, () => [live]);
  expect(shot.kind).toBe("side");
  if (shot.kind !== "side") throw new Error("측면 추적 대상 없음");
  expect(shot.train.sample(time)?.frontDistanceMeters).toBe(live.getMotion(time).frontDistanceMeters);
  expect(shot.train.arrival).toBe(live.serviceClock!.toWallTime(getUpcomingStops(live, time, 1)[0].arrivalMs));
});

it("중계 실패·관측 만료·시간표 합류를 실제 열차 상태에 맞춰 표시한다", () => {
  const model = createLine2Realtime(() => true);
  model.update([row], at(220));
  expect(line2Freshness(model.status(at(230)), at(230), false)).toContain("최근 관측");
  const expiry = at(180) + LINE_2_POSITION_MAX_AGE_MS;
  expect(line2Freshness(model.status(expiry), expiry, false)).toBe("시간표 복귀 중");
  expect(line2Freshness(model.status(expiry + 81_000), expiry + 81_000, false)).toBe("시간표");
});

it("번호 추정은 관측된 계열·본선 방향·종착·역 시각·유일한 후보에 한해 허용한다", () => {
  const model = createLine2Realtime(() => true);
  const t = at(220);
  const alias = { ...row, trainNo: "8004" };
  for (const value of [{ ...alias, trainNo: "5004" }, { ...alias, statnTnm: "" }, { ...alias, statnNm: "강남" },
    { ...alias, updnLine: "1" as const }, { ...alias, statnTnm: "신설동" }]) {
    expect(model.update([value], t)).toBe(0);
  }
  expect(model.update([alias, { ...alias, trainNo: "3004" }], t)).toBe(0);
  expect(model.update([alias, alias], t)).toBe(1);
  expect(model.status(t).inferred).toBe(1);
  expect(byNumber(model.getFleet(t)).inferredNumber?.(t)).toBe("8004");
  const exact = { ...row, recptnDt: kstField(t + 1000) };
  expect(model.update([alias, exact], t + 1000)).toBe(1);
  expect(model.status(t + 1000).inferred).toBe(0);
  expect(model.update([{ ...alias, recptnDt: kstField(t + 2000) }], t + 2000)).toBe(0);
});

it("같은 시각의 정확한 관측이 이전 추정 번호를 대체한다", () => {
  const model = createLine2Realtime(() => true);
  model.update([{ ...row, trainNo: "8004" }], at(220));
  model.update([row], at(221));
  expect(model.status(at(221)).inferred).toBe(0);
});
