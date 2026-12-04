import { describe, expect, it } from "vitest";
import { ACCESS_MODES, estimateAccessLeg, haversineMeters, stationConnections, walkSeconds } from "./travel-access";
import { TRAVEL_PARAMETERS as P } from "./travel-time-parameters";
import { BASE_GRAPH, FUTURE_LINES, type Coordinate } from "./travel-time-data";
import { buildTravelNetwork, TIME_BANDS } from "./travel-network";

// 망원역 1번 출구와 합정역 1번 출구의 공개 대여소 인근.
const from: Coordinate = [126.91065, 37.55566];
const to: Coordinate = [126.915, 37.55062];
const straight = haversineMeters(from, to);

describe("도로 구간 시간 구성", () => {
  it.each(ACCESS_MODES)("%s의 거리·시간은 양수이고 세부 시간의 합이 구간 시간이다", mode => {
    const leg = estimateAccessLeg(mode, "access", from, to, "합정")!;
    expect(leg).toMatchObject({ kind: "access", mode, estimated: true, role: "access", from, to });
    expect(leg.path[0]).toEqual(from);
    expect(leg.path.at(-1)).toEqual(to);
    expect(leg.meters).toBeGreaterThanOrEqual(straight);
    expect(leg.parts.every(part => part.seconds >= 0)).toBe(true);
    expect(leg.seconds).toBeCloseTo(leg.parts.reduce((sum, part) => sum + part.seconds, 0));
  });

  it("도보와 개인 자전거의 우회·속도·준비 시간을 적용한다", () => {
    expect(estimateAccessLeg("walk", "direct", from, to, "")!.seconds).toBeCloseTo(straight * P.walkDetour.value / P.walkSpeed.value);
    expect(estimateAccessLeg("bike", "egress", from, to, "")!.seconds)
      .toBeCloseTo(P.bikeHandle.value + straight * P.bikeDetour.value * 3.6 / P.bikeSpeed.value);
  });

  it("따릉이는 실제 대여·반납 위치와 양쪽 보행을 포함하며, 대여소 없는 쪽은 제외한다", () => {
    const leg = estimateAccessLeg("ddareungi", "egress", from, to, "")!;
    const [, start, end] = leg.path;
    expect(start).toEqual([126.91063, 37.55565]);
    expect(end).toEqual([126.91499, 37.55063]);
    expect(leg.parts.map(part => part.seconds)).toEqual([
      walkSeconds(haversineMeters(from, start)), P.dockRental.value,
      haversineMeters(start, end) * P.bikeDetour.value * 3.6 / P.bikeSpeed.value,
      P.dockReturn.value, walkSeconds(haversineMeters(end, to)),
    ]);
    for (const [a, b] of [[from, [126.7, 37.75]], [[126.7, 37.75], to]] as [Coordinate, Coordinate][]) {
      expect(estimateAccessLeg("ddareungi", "access", a, b, "")).toBeNull();
    }
  });

  it("버스는 정류장 보행을 차내 거리에서 빼고 배차의 절반을 한 번만 더한다", () => {
    const leg = estimateAccessLeg("bus", "access", from, to, "")!;
    const stopWalk = P.busStopWalk.value / P.walkSpeed.value;
    const rideMeters = (straight - 2 * P.busStopWalk.value / P.walkDetour.value) * P.roadDetour.value;
    expect(leg.parts.map(part => part.seconds)).toEqual([stopWalk, P.busHeadway.value * 60 * P.busWaitRatio.value, rideMeters * 3.6 / P.busSpeed.value, stopWalk]);
    expect(leg.meters).toBeCloseTo(2 * P.busStopWalk.value + rideMeters);
    expect(estimateAccessLeg("bus", "egress", from, from, "")).toBeNull();
  });

  it("승용차는 출차 후 환승주차 또는 목적지 주차를 한 번만 더한다", () => {
    const drive = straight * P.roadDetour.value * 3.6 / P.carSpeed.value;
    const parking = estimateAccessLeg("car", "access", from, to, "")!;
    const direct = estimateAccessLeg("car", "direct", from, to, "")!;
    expect(parking.parts.map(part => part.seconds)).toEqual([P.carDeparture.value, drive, P.parkRideParking.value]);
    expect(direct.parts.map(part => part.seconds)).toEqual([P.carDeparture.value, drive, P.destinationParking.value]);
    expect(estimateAccessLeg("car", "egress", from, to, "")).toBeNull();
  });

  it("각 수단의 후보 수와 반경을 지키고 따릉이는 대여소에 연결되는 역을 찾는다", () => {
    const network = buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, 2026, TIME_BANDS[0]);
    const starts = stationConnections(network, from, "access", ACCESS_MODES);
    const radii = { walk: P.accessRadius, bike: P.bikeRadius, ddareungi: P.bikeRadius, bus: P.busRadius, car: P.parkRideRadius };
    for (const mode of ACCESS_MODES) {
      const candidates = starts.filter(start => start.leg?.mode === mode);
      expect(candidates.length).toBeGreaterThan(0);
      expect(candidates.length).toBeLessThanOrEqual(mode === "walk" ? P.accessCandidates.value : P.rideCandidates.value);
      expect(candidates.every(start => haversineMeters(from, start.complex.coordinate) <= radii[mode].value)).toBe(true);
    }
  });
});
