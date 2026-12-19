import dockData from "./data/ddareungi-docks.json";
import type { Coordinate, ServiceDay } from "./travel-time-data";
import type { StationComplex, TravelNetwork } from "./travel-network";
import { TRAVEL_PARAMETERS as P } from "./travel-time-parameters";
import type { BusTrip, BusRide } from "./bus-network";
import { getBusNetwork } from "./load-bus-network";
import { radians, earthRadius, haversineMeters, walkSeconds } from "./travel-distance";
import { streetKey, type StreetPaths } from "./street-data";
export { haversineMeters, walkSeconds } from "./travel-distance";
export type { BusStop, BusRide } from "./bus-network";

export const ACCESS_MODES = ["walk", "bike", "ddareungi", "bus", "car"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];
export const ACCESS_MODE_LABELS: Record<AccessMode, string> = {
  walk: "도보", bike: "개인 자전거", ddareungi: "따릉이", bus: "버스", car: "승용차",
};

interface AccessDetails {
  kind: "access";
  role: "access" | "egress" | "direct" | "transfer";
  seconds: number;
  /** 보행과 차내 구간을 합한 추정 거리. */
  meters: number;
  from: Coordinate;
  to: Coordinate;
  fromName?: string;
  name: string;
  estimated: true;
  parts: { label: string; seconds: number }[];
  path: Coordinate[];
  streetMeters?: number;
}

export type AccessLeg = AccessDetails & (
  { mode: "bus"; bus: BusRide[] } | { mode: Exclude<AccessMode, "bus">; bus?: undefined }
);
const docks = dockData as Coordinate[];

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

// 승용차의 전체 주행거리를 시내와 도시고속 구간으로 나눈다.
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

function busLeg(trip: BusTrip | null, role: AccessLeg["role"],
  from: Coordinate, to: Coordinate, name: string): AccessLeg | null {
  if (!trip) return null;
  const { ride, rideMeters, firstWalk, lastWalk } = trip;
  const parts = [
    { label: "정류장까지 보행", seconds: walkSeconds(firstWalk) },
    { label: "버스 대기", seconds: ride.waitSeconds },
    { label: ride.routeName + "번 탑승", seconds: ride.rideSeconds },
    { label: "하차 후 보행", seconds: walkSeconds(lastWalk) },
  ];
  return { kind: "access", role, mode: "bus", bus: [ride], from, to, name, estimated: true, parts,
    meters: (firstWalk + lastWalk) * P.walkDetour.value + rideMeters,
    seconds: parts.reduce((sum, part) => sum + part.seconds, 0), path: [from, ...ride.path, to] };
}

export function estimateAccessLeg(
  mode: AccessMode, role: AccessLeg["role"], from: Coordinate, to: Coordinate, name: string, day: ServiceDay = "DAY",
  buses = getBusNetwork(), hour = 8, streets?: StreetPaths,
): AccessLeg | null {
  if (mode === "bus") return busLeg(buses?.search(from, false, day, hour)(to) ?? null, role, from, to, name);
  const straight = haversineMeters(from, to);
  const street = (mode === "walk" || mode === "car") && streets?.[streetKey(mode,from,to)];
  const streetMeters = street && street.length ? [from,...street,to].reduce((sum, point, i, all) =>
    i ? sum + haversineMeters(all[i-1], point) : sum, 0) : undefined;
  const parts: AccessLeg["parts"] = [];
  let path = [from, to];
  let meters: number;
  switch (mode) {
    case "walk":
      meters = streetMeters ?? straight * P.walkDetour.value;
      parts.push({ label: "보행", seconds: meters / P.walkSpeed.value });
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
    case "car": {
      if (role === "egress" || straight === 0) return null;
      meters = streetMeters ?? straight * P.roadDetour.value;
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
    meters, from, to, name, estimated: true, parts, path, streetMeters };
}

const radii: Record<AccessMode, number> = {
  walk: P.accessRadius.value, bike: P.bikeRadius.value, ddareungi: P.bikeRadius.value,
  bus: Infinity, car: P.parkRideRadius.value,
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
  buses = getBusNetwork(), streets?: StreetPaths,
) {
  const connections: StationConnection[] = [];
  const stations = sortedStations(network, point, Math.max(...modes.map(mode => radii[mode])));
  for (const mode of modes) {
    if (mode === "bus") {
      if (!buses) continue;
      const connect = buses.search(point, role === "egress", network.band.day, network.band.hour);
      for (const { complex } of stations) {
        const from = role === "access" ? point : complex.coordinate;
        const to = role === "egress" ? point : complex.coordinate;
        const leg = busLeg(connect(complex.coordinate), role, from, to, complex.name);
        if (leg) connections.push({ complex, leg });
      }
      continue;
    }
    if (mode === "car" && role === "egress") continue;
    const limit = mode === "walk" ? P.accessCandidates.value : P.rideCandidates.value;
    let count = 0;
    for (const { complex, meters } of stations) {
      if (meters > radii[mode] || count >= limit) break;
      const from = role === "access" ? point : complex.coordinate;
      const to = role === "egress" ? point : complex.coordinate;
      const leg = estimateAccessLeg(mode, role, from, to, complex.name, network.band.day, buses, network.band.hour, streets);
      if (leg) {
        connections.push({ complex, leg });
        count++;
      }
    }
  }
  return connections;
}
