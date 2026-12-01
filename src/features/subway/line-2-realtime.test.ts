import { describe, expect, it } from "vitest";
import type { SubwayPosition } from "../../../shared/subway-position";
import { createLine2Realtime, LINE_2_POSITION_MAX_AGE_MS, matchLine2Position } from "./line-2-realtime";
import { getScheduledFleet } from "./line-2-timetable";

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
    const settledAt = at(281);
    expect(live.getMotion(settledAt)).toEqual(train.getMotion(settledAt - 60_000));
    expect(live.getLeadPose(settledAt).lead).toEqual(live.getState(settledAt).carPoses[0]);

    const beforeRefresh = position(at(310));
    model.update([{ ...row, statnNm: "이대", trainSttus: "2", recptnDt: "2026-11-20 05:34:58" }], at(310));
    expect(position(at(310))).toBeCloseTo(beforeRefresh, 6);
    model.update([row], at(311));
    expect(model.newestObservation(at(311))).toBe(at(298));
  });

  it("관측 후 10분에서 시간표로 연속 전환하며 시간표 리플레이에는 보정을 적용하지 않는다", () => {
    let liveMode = true;
    const model = createLine2Realtime(() => liveMode);
    const train = scheduled();
    const live = byNumber(model.getFleet(at(220)));
    model.update([row], at(220));
    const expiry = at(180) + LINE_2_POSITION_MAX_AGE_MS;
    expect(model.newestObservation(expiry - 1)).toBe(at(180));
    expect(model.newestObservation(expiry)).toBeNull();
    expect(live.getMotion(expiry).frontDistanceMeters).toBeCloseTo(
      train.getMotion(expiry - 60_000).frontDistanceMeters, 6,
    );
    expect(live.getMotion(expiry + 61_000)).toEqual(train.getMotion(expiry + 61_000));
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
    expect(model.newestObservation(time)).toBeNull();
  });
});
