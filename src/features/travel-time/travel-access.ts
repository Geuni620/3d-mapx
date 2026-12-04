import dockData from "./data/ddareungi-docks.json";
import type { Coordinate, ServiceDay } from "./travel-time-data";
import type { StationComplex, TravelNetwork } from "./travel-network";
import { BUS_HEADWAYS, TRAVEL_PARAMETERS as P } from "./travel-time-parameters";

export const ACCESS_MODES = ["walk", "bike", "ddareungi", "bus", "car"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];
export const ACCESS_MODE_LABELS: Record<AccessMode, string> = {
  walk: "도보", bike: "개인 자전거", ddareungi: "따릉이", bus: "버스", car: "승용차",
};

export interface AccessLeg {
  kind: "access";
  role: "access" | "egress" | "direct";
  mode: AccessMode;
  seconds: number;
  /** 보행·주행 우회계수를 적용한 추정 이동거리. path는 실제 도로 선형이 아니다. */
  meters: number;
  from: Coordinate;
  to: Coordinate;
  name: string;
  estimated: true;
  parts: { label: string; seconds: number }[];
  path: Coordinate[];
}

const radians = Math.PI / 180;
const earthRadius = 6_371_008.8;
const docks = dockData as Coordinate[];

export function haversineMeters(a: Coordinate, b: Coordinate) {
  const dLat = (b[1] - a[1]) * radians;
  const dLon = (b[0] - a[0]) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * radians) * Math.cos(b[1] * radians) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function walkSeconds(straightMeters: number) {
  return straightMeters * P.walkDetour.value / P.walkSpeed.value;
}

// 생성 스크립트가 위도순으로 정렬한 좌표 중 보행 가능 위도대만 확인한다.
function nearbyDocks(point: Coordinate) {
  const latitudeRadius = P.dockWalkRadius.value / earthRadius / radians;
  let lo = 0;
  let hi = docks.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (docks[mid][1] < point[1] - latitudeRadius) lo = mid + 1;
    else hi = mid;
  }
  const nearby: { coordinate: Coordinate; meters: number }[] = [];
  for (let i = lo; i < docks.length && docks[i][1] <= point[1] + latitudeRadius; i++) {
    const meters = haversineMeters(point, docks[i]);
    if (meters <= P.dockWalkRadius.value) nearby.push({ coordinate: docks[i], meters });
  }
  return nearby;
}

function driveSeconds(meters: number, kmh: number) {
  return meters * 3.6 / kmh;
}

// 우회와 정류장 보행을 반영한 차내 거리만 나눈다. 같은 차량으로 이동하며 시간은 구간별로 합산한다.
function roadDistances(meters: number) {
  const local = Math.min(meters, P.localRoadMeters.value);
  return { local, trunk: meters - local };
}

function rentalTrip(from: Coordinate, to: Coordinate) {
  const starts = nearbyDocks(from);
  if (!starts.length) return;
  const returns = nearbyDocks(to);
  let best: { start: Coordinate; end: Coordinate; firstWalk: number; lastWalk: number; ride: number } | undefined;
  let bestSeconds = Infinity;
  for (const start of starts) {
    for (const end of returns) {
      if (start.coordinate === end.coordinate) continue;
      const ride = haversineMeters(start.coordinate, end.coordinate) * P.bikeDetour.value;
      const seconds = walkSeconds(start.meters + end.meters) + driveSeconds(ride, P.bikeSpeed.value);
      if (seconds < bestSeconds) {
        bestSeconds = seconds;
        best = { start: start.coordinate, end: end.coordinate, firstWalk: start.meters, lastWalk: end.meters, ride };
      }
    }
  }
  return best;
}

export function estimateAccessLeg(
  mode: AccessMode, role: AccessLeg["role"], from: Coordinate, to: Coordinate, name: string, day: ServiceDay = "DAY",
): AccessLeg | null {
  const straight = haversineMeters(from, to);
  const parts: AccessLeg["parts"] = [];
  let path = [from, to];
  let meters: number;
  switch (mode) {
    case "walk":
      meters = straight * P.walkDetour.value;
      parts.push({ label: "보행", seconds: walkSeconds(straight) });
      break;
    case "bike":
      meters = straight * P.bikeDetour.value;
      parts.push({ label: "준비·정리", seconds: P.bikeHandle.value },
        { label: "자전거 주행", seconds: driveSeconds(meters, P.bikeSpeed.value) });
      break;
    case "ddareungi": {
      const trip = rentalTrip(from, to);
      if (!trip) return null;
      meters = (trip.firstWalk + trip.lastWalk) * P.walkDetour.value + trip.ride;
      path = [from, trip.start, trip.end, to];
      parts.push({ label: "대여소까지 보행", seconds: walkSeconds(trip.firstWalk) },
        { label: "따릉이 대여", seconds: P.dockRental.value },
        { label: "따릉이 주행", seconds: driveSeconds(trip.ride, P.bikeSpeed.value) },
        { label: "따릉이 반납", seconds: P.dockReturn.value },
        { label: "반납 후 보행", seconds: walkSeconds(trip.lastWalk) });
      break;
    }
    case "bus": {
      const stopWalk = P.busStopWalk.value;
      const ride = (straight - 2 * stopWalk / P.walkDetour.value) * P.roadDetour.value;
      if (ride <= 0) return null;
      const { local, trunk } = roadDistances(ride);
      const [feeder, regional] = BUS_HEADWAYS[day];
      const headway = feeder.value + (regional.value - feeder.value) * (trunk / ride);
      meters = 2 * stopWalk + ride;
      parts.push({ label: "정류장까지 보행", seconds: stopWalk / P.walkSpeed.value },
        { label: "버스 대기", seconds: headway * 60 * P.busWaitRatio.value },
        { label: "버스 차내 · 시내", seconds: driveSeconds(local, P.busSpeed.value) });
      if (trunk > 0) parts.push({ label: "버스 차내 · 광역 추정", seconds: driveSeconds(trunk, P.regionalBusSpeed.value) });
      parts.push({ label: "하차 후 보행", seconds: stopWalk / P.walkSpeed.value });
      break;
    }
    case "car": {
      if (role === "egress" || straight === 0) return null;
      meters = straight * P.roadDetour.value;
      const { local, trunk } = roadDistances(meters);
      parts.push({ label: "출차", seconds: P.carDeparture.value },
        { label: "승용차 주행 · 시내", seconds: driveSeconds(local, P.carSpeed.value) });
      if (trunk > 0) parts.push({ label: "승용차 주행 · 도시고속 추정", seconds: driveSeconds(trunk, P.expresswaySpeed.value) });
      parts.push(role === "access" ? { label: "환승주차·역까지 보행", seconds: P.parkRideParking.value }
        : { label: "목적지 주차·보행", seconds: P.destinationParking.value });
      break;
    }
  }
  return { kind: "access", role, mode, seconds: parts.reduce((sum, part) => sum + part.seconds, 0),
    meters, from, to, name, estimated: true, parts, path };
}

const radii: Record<AccessMode, number> = {
  walk: P.accessRadius.value, bike: P.bikeRadius.value, ddareungi: P.bikeRadius.value,
  bus: P.busRadius.value, car: P.parkRideRadius.value,
};

function sortedStations(network: TravelNetwork, point: Coordinate, radius: number) {
  return [...network.complexes.values()]
    .map(complex => ({ complex, meters: haversineMeters(point, complex.coordinate) }))
    .filter(candidate => candidate.meters <= radius)
    .sort((a, b) => a.meters - b.meters);
}

export function nearbyComplexes(network: TravelNetwork, point: Coordinate) {
  return sortedStations(network, point, radii.walk).slice(0, P.accessCandidates.value);
}

export interface StationConnection {
  complex: StationComplex;
  leg?: AccessLeg;
}

export function stationConnections(
  network: TravelNetwork, point: Coordinate, role: "access" | "egress", modes: readonly AccessMode[],
) {
  const connections: StationConnection[] = [];
  const stations = sortedStations(network, point, Math.max(...modes.map(mode => radii[mode])));
  for (const mode of modes) {
    if (mode === "car" && role === "egress") continue;
    const limit = mode === "walk" ? P.accessCandidates.value : P.rideCandidates.value;
    let count = 0;
    for (const { complex, meters } of stations) {
      if (meters > radii[mode] || count >= limit) break;
      const from = role === "access" ? point : complex.coordinate;
      const to = role === "egress" ? point : complex.coordinate;
      const leg = estimateAccessLeg(mode, role, from, to, complex.name, network.band.day);
      if (leg) {
        connections.push({ complex, leg });
        count++;
      }
    }
  }
  return connections;
}
