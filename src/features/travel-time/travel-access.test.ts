import { beforeAll, describe, expect, it } from "vitest";
import { loadTestBuses } from "./bus-test-fixture";
import { ACCESS_MODES, estimateAccessLeg, haversineMeters, stationConnections, walkSeconds } from "./travel-access";
import { TRAVEL_PARAMETERS as P } from "./travel-time-parameters";
import { BASE_GRAPH, FUTURE_LINES, type Coordinate } from "./travel-time-data";
import { buildTravelNetwork, TIME_BANDS } from "./travel-network";

// 망원역 1번 출구와 합정역 1번 출구의 공개 대여소 인근.
const from: Coordinate = [126.91065, 37.55566];
const to: Coordinate = [126.915, 37.55062];
const straight = haversineMeters(from, to);
beforeAll(async () => { await loadTestBuses(); });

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

  it("271번 승하차 정류장 사이의 선형과 보행·노선 배차를 합한다", () => {
    const leg = estimateAccessLeg("bus", "access", from, to, "")!;
    const ride = leg.bus![0];
    expect(ride).toMatchObject({ routeName: "271", region: "seoul", routeType: "간선", shape: "stops",
      board: { name: "기업은행서교동지점(최규하대통령가옥)" }, alight: { name: "합정역4번출구" },
      stopCount: 3, headwayMinutes: 6, waitSeconds: 180 });
    expect(leg.path).toEqual([from, ...ride.path, to]);
    const meters = ride.path.slice(1).reduce((sum, p, i) => sum + haversineMeters(ride.path[i], p), 0);
    expect(ride.rideSeconds).toBeCloseTo(meters * 3.6 / P.trunkBusSpeed.value);
    expect(leg.parts.map(part => part.seconds)).toEqual([walkSeconds(haversineMeters(from, ride.board.coordinate)),
      ride.waitSeconds, ride.rideSeconds, walkSeconds(haversineMeters(to, ride.alight.coordinate))]);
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

  it.each(["access", "direct"] as const)("장거리 승용차 %s는 도로별 주행시간을 합하고 해당 주차 시간만 더한다", role => {
    const leg = estimateAccessLeg("car", role, [126.69, 37.75], [126.9727, 37.557], "")!;
    const urbanSeconds = P.localRoadMeters.value * 3.6 / P.carSpeed.value;
    const expressSeconds = (leg.meters - P.localRoadMeters.value) * 3.6 / P.expresswaySpeed.value;
    const parking = role === "access" ? P.parkRideParking : P.destinationParking;
    expect(leg.parts.map(part => part.seconds)).toEqual([P.carDeparture.value, urbanSeconds, expressSeconds, parking.value]);
    expect(leg.seconds).toBeLessThan(P.carDeparture.value + leg.meters * 3.6 / P.carSpeed.value + parking.value);
  });

  it("승용차의 거리가 경계에서 1m씩 늘면 시간도 연속해서 증가한다", () => {
    const latitudeDegree = haversineMeters([127, 37], [127, 38]);
    const seconds = [-1, 0, 1].map(offset => {
      const straightMeters = (P.localRoadMeters.value + offset) / P.roadDetour.value;
      return estimateAccessLeg("car", "access", [127, 37], [127, 37 + straightMeters / latitudeDegree], "")!.seconds;
    });
    expect(seconds[1] - seconds[0]).toBeGreaterThan(0);
    expect(seconds[2] - seconds[1]).toBeGreaterThan(0);
    expect(seconds[2] - seconds[0]).toBeLessThan(1);
  });

  it("역 연결은 선택한 요일의 배차를 양쪽 끝의 버스 대기에 반영한다", () => {
    for (const band of TIME_BANDS.filter(candidate => candidate.hour === 13)) {
      const network = buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, 2026, band);
      for (const role of ["access", "egress"] as const) {
        const [candidate] = stationConnections(network, from, role, ["bus"]);
        const leg = candidate.leg!;
        expect(leg.parts.find(part => part.label === "버스 대기")!.seconds)
          .toBeCloseTo(leg.bus![0].headwayMinutes! * 60 * P.busWaitRatio.value);
      }
    }
  });

  it("각 수단의 후보 수와 반경을 지키고 따릉이는 대여소에 연결되는 역을 찾는다", () => {
    const network = buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, 2026, TIME_BANDS[0]);
    const starts = stationConnections(network, from, "access", ACCESS_MODES);
    const radii = { walk: P.accessRadius, bike: P.bikeRadius, ddareungi: P.bikeRadius, car: P.parkRideRadius };
    for (const mode of ACCESS_MODES) {
      const candidates = starts.filter(start => start.leg?.mode === mode);
      expect(candidates.length).toBeGreaterThan(0);
      if (mode === "bus") {
        expect(candidates.every(c => haversineMeters(c.complex.coordinate, c.leg!.bus![0].alight.coordinate) <= P.busWalkRadius.value)).toBe(true);
        continue;
      }
      expect(candidates.length).toBeLessThanOrEqual(mode === "walk" ? P.accessCandidates.value : P.rideCandidates.value);
      expect(candidates.every(start => haversineMeters(from, start.complex.coordinate) <= radii[mode].value)).toBe(true);
    }
  });
});
