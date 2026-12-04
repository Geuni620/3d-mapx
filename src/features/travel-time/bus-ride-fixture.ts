import type { BusRide } from "./bus-ride-display";
import type { AccessLeg } from "./travel-access";
import type { Coordinate } from "./travel-time-data";
import type { TravelRoute } from "./travel-route";

// Storybook과 렌더링 테스트에서만 쓰는 합성 여정이다.
export const fixtureRide: BusRide = {
  routeId: "sample-blue", routeName: "예시 101", routeType: "간선", region: "seoul",
  board: { id: "sample-a", name: "예시시장", coordinate: [126.9712, 37.5724] },
  alight: { id: "sample-b", name: "예시공원", coordinate: [126.9831, 37.5747] },
  stopCount: 3, shape: "stops",
  path: [[126.9712, 37.5724], [126.9758, 37.5724], [126.9758, 37.5747], [126.9831, 37.5747]],
  waitSeconds: 240, rideSeconds: 420, headwayMinutes: 8,
};

export const fixtureOrigin: Coordinate = [126.9681, 37.5729];
export const fixtureDestination: Coordinate = [126.9847, 37.5764];
export const fixtureLeg: AccessLeg & { bus: BusRide[] } = {
  kind: "access", role: "direct", mode: "bus", name: "목적지", estimated: true,
  from: fixtureOrigin, to: fixtureDestination, path: [fixtureOrigin, ...fixtureRide.path, fixtureDestination],
  meters: 1900, seconds: 960, bus: [fixtureRide],
  parts: [{ label: "승차 전 보행", seconds: 180 }, { label: "버스 대기", seconds: 240 },
    { label: "버스 차내", seconds: 420 }, { label: "하차 후 보행", seconds: 120 }],
};
export const fixtureRoute: TravelRoute = {
  totalSeconds: fixtureLeg.seconds, legs: [fixtureLeg],
  breakdown: { walkAccess: fixtureLeg.seconds, entry: 0, wait: 0, ride: 0, transferWalk: 0, transferWait: 0, exit: 0, walkEgress: 0 },
};
