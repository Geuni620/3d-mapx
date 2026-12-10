import { describe, expect, it } from "vitest";
import { getScheduledFleet } from "../line-2-timetable";
import { createLine2Realtime } from "../line-2-realtime";
import { getActiveSubwayTrips } from "../subway-timetable";
import { trainInfo } from "./inspection-train";
import { formatDelayBadge, getTrainTelemetry } from "./train-telemetry";

describe("열차 추적 텔레메트리", () => {
  it("2호선 정차 편성에서 문 개폐 상태, 승강장 방향, 출발 카운트다운, 종단 단면을 산출한다", () => {
    const time = Date.parse("2026-11-23T08:30:00+09:00");
    const train = getScheduledFleet(time).find(t => t.number === "2082")!;
    const info = trainInfo(train, time);
    const telemetry = getTrainTelemetry(train, time, info.line, info.stops, info.coordinateAt);

    expect(telemetry).not.toBeNull();
    expect(telemetry!.motion).toBe("dwelling");
    expect(telemetry!.speedKmh).toBe(0);
    expect(telemetry!.doorSide).toBe("right");
    expect(telemetry!.platformLayout).toBe("상대식");
    expect(telemetry!.departureCountdownSeconds).toBeGreaterThanOrEqual(0);
    expect(telemetry!.delaySeconds).toBeNull();
    expect(telemetry!.elevationProfile.length).toBeGreaterThan(20);
    expect(telemetry!.elevationProfile.some(p => p.altitudeMeters > 5)).toBe(true);
    expect(telemetry!.elevationProfile.some(p => p.altitudeMeters < -10)).toBe(true);
  });

  it("5호선 시간표 편성에서 주행 속도, 다음 역 문 방향, 종단 단면을 계산한다", () => {
    const time = Date.parse("2026-11-23T08:30:00+09:00");
    const trip = getActiveSubwayTrips(time, [5])[0];
    const info = trainInfo(trip, time);
    const telemetry = getTrainTelemetry(trip, time, info.line, info.stops, info.coordinateAt);

    expect(telemetry).not.toBeNull();
    expect(telemetry!.elevationProfile.length).toBeGreaterThan(20);
    expect(telemetry!.delaySeconds).toBeNull();
    expect(["accelerating", "cruising", "braking", "dwelling"]).toContain(telemetry!.motion);
  });

  it("실시간 보정 시계 편성에서 지연·조기·정시 배지를 구분한다", () => {
    const realtime = createLine2Realtime(() => true);
    const scheduled = getScheduledFleet(Date.parse("2026-11-23T08:30:00+09:00")).find(t => t.number === "2082")!;
    const stop = scheduled.scheduledStops.find(s => s.station === "합정" && s.arrivalMs !== null)!;
    const delayedArrival = stop.arrivalMs! + 120_000;
    const kst = new Date(delayedArrival + 9 * 3_600_000).toISOString().replace("T", " ").slice(0, 19);
    realtime.update([{
      trainNo: "2082",
      statnId: "1002000238",
      statnNm: "합정",
      statnTnm: scheduled.destination,
      updnLine: scheduled.direction === "inner-loop" ? "0" : "1",
      trainSttus: "1",
      recptnDt: kst,
    }], delayedArrival);

    const liveTrain = realtime.getFleet(delayedArrival + 20_000).find(t => t.number === "2082")!;
    expect(liveTrain.realtimeDelaySeconds?.(delayedArrival + 20_000)).toBe(120);

    expect(formatDelayBadge(null)).toEqual({ label: "시간표 기준", tone: "schedule" });
    expect(formatDelayBadge(20)).toEqual({ label: "정시", tone: "ontime" });
    expect(formatDelayBadge(130)).toEqual({ label: "+2분 지연", tone: "late" });
    expect(formatDelayBadge(-95)).toEqual({ label: "-2분 조기", tone: "early" });
  });
});
