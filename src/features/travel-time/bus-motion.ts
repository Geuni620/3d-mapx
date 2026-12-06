import { MercatorCoordinate } from "maplibre-gl";
import type { BusNetwork, BusRide } from "./bus-network";
import { busColor } from "./bus-ride-display";
import { busBodyForRoute } from "./bus-body-types";
import { haversineMeters } from "./travel-distance";
import type { Coordinate, ServiceDay } from "./travel-time-data";
import { BUS_HEADWAYS } from "./travel-time-parameters";

export const motionOrigin = MercatorCoordinate.fromLngLat([127, 37.5]);
export const motionMeter = motionOrigin.meterInMercatorCoordinateUnits();
const dayIndex = { DAY: 0, SAT: 1, END: 2 };

export function prepareBusPaths(network: BusNetwork, rides?: readonly BusRide[]) {
  const paths = [...network.vehiclePaths(rides)];
  const count = paths.reduce((sum, path) => sum + path.coordinates.length / 2, 0);
  const width = Math.min(1024, Math.max(1, count));
  const height = Math.max(1, Math.ceil(count / width));
  const vertices = new Float32Array(width * height * 4);
  const roads: number[] = [];
  let offset = 0;
  const routes = paths.flatMap(({ coordinates, animate, origin, start, end, days, regional, speed, ...type }) => {
    let distance = 0;
    let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
    let previous: Coordinate | undefined;
    let lastRoad = -1;
    const first = offset;
    for (let i = 0; i < coordinates.length; i += 2) {
      const point: Coordinate = [coordinates[i] / 1e5, coordinates[i + 1] / 1e5];
      if (previous) distance += haversineMeters(previous, point);
      const position = MercatorCoordinate.fromLngLat(point);
      const x = (position.x - motionOrigin.x) / motionMeter, y = (position.y - motionOrigin.y) / motionMeter;
      vertices.set([x, y, distance, 0], offset * 4);
      if (i / 2 >= start && i / 2 <= end) {
        west = Math.min(west,x); east = Math.max(east,x);
        north = Math.min(north,y); south = Math.max(south,y);
      }
      // 광역 배경선만 단순화한다. 차량 보간에는 원래 도로 꼭짓점을 모두 유지한다.
      if (!rides && i / 2 >= start && i / 2 <= end &&
          (lastRoad < 0 || distance - vertices[lastRoad + 2] >= 110 || i / 2 === end)) {
        if (lastRoad >= 0) roads.push(vertices[lastRoad], vertices[lastRoad + 1], 0, x, y, 0);
        lastRoad = offset * 4;
      }
      offset++;
      previous = point;
    }
    const originMeters = vertices[(first + origin) * 4 + 2];
    if (originMeters) for (let i = first; i < offset; i++) vertices[i * 4 + 2] -= originMeters;
    const from = vertices[(first + start) * 4 + 2], to = vertices[(first + end) * 4 + 2];
    if (!animate || !(to > from)) return [];
    return [{ first, last: offset - 1, from, to, days, regional, speed: speed / 3.6, color: busColor(type),
      bounds: {west,east,north,south}, patternIndex:type.patternIndex, body:busBodyForRoute(type.routeType),
      routeName:type.routeName, destination:type.destination,
      region:type.region, routeType:type.routeType }];
  });
  return { vertices, width, height, routes, roads: Float32Array.from(roads) };
}

export type BusPaths = ReturnType<typeof prepareBusPaths>;
export type MotionRoute = BusPaths["routes"][number];
export interface BusPose { x:number; y:number; dx:number; dy:number }

/** x는 동쪽, y는 남쪽이다. 진행 방향은 도로의 정류장 순서에서 구한다. */
export function sampleBusPose(vertices: Float32Array, route: MotionRoute, distance: number): BusPose {
  let low = route.first, high = route.last;
  while (high-low > 1) {
    const mid = (low+high) >>> 1;
    if (vertices[mid*4+2] <= distance) low = mid;
    else high = mid;
  }
  // 같은 좌표가 이어지는 종점에서도 마지막 실제 진행 방향을 보존한다.
  while (low > route.first && vertices[high*4+2] === vertices[low*4+2]) low--;
  const a = low*4, b = high*4;
  const t = Math.max(0,Math.min(1,(distance-vertices[a+2])/Math.max(.001,vertices[b+2]-vertices[a+2])));
  const dx = vertices[b]-vertices[a], dy = vertices[b+1]-vertices[a+1];
  return {x:vertices[a]+t*dx, y:vertices[a+1]+t*dy, dx, dy};
}

export function scheduledRoutesInBounds(data: BusPaths, day: ServiceDay, bounds: MotionRoute["bounds"]) {
  return data.routes.flatMap(route => {
    const b = route.bounds;
    if (b.east < bounds.west || b.west > bounds.east || b.south < bounds.north || b.north > bounds.south) return [];
    const runs = departures(route,day);
    return runs ? [{route,runs}] : [];
  });
}

export function visitScheduledBuses(data: BusPaths, seconds: number, bounds: MotionRoute["bounds"],
  schedules: ReturnType<typeof scheduledRoutesInBounds>, visit: (route: MotionRoute, pose: BusPose, trip:number)=>void) {
  for (const {route,runs} of schedules) {
    const lastTrip = Math.min(Math.floor((seconds-runs.start-route.from/route.speed)/runs.interval),
      Math.floor((runs.end-runs.start)/runs.interval));
    const firstTrip = Math.max(0,Math.ceil((seconds-runs.start-route.to/route.speed)/runs.interval));
    for (let trip=firstTrip; trip<=lastTrip; trip++) {
      const pose=sampleBusPose(data.vertices,route,(seconds-runs.start-trip*runs.interval)*route.speed);
      if (pose.x>=bounds.west && pose.x<=bounds.east && pose.y>=bounds.north && pose.y<=bounds.south) visit(route,pose,trip);
    }
  }
}

export function visitActiveBuses(data: BusPaths, seconds: number, day: ServiceDay, bounds: MotionRoute["bounds"],
  visit: (route: MotionRoute, pose: BusPose, trip:number)=>void) {
  visitScheduledBuses(data,seconds,bounds,scheduledRoutesInBounds(data,day,bounds),visit);
}

export function departures(route: BusPaths["routes"][number], day: ServiceDay) {
  const service = route.days[dayIndex[day]];
  if (!service) return;
  const [headway, first, last] = service;
  const interval = (headway ?? BUS_HEADWAYS[day][route.regional ? 1 : 0].value) * 60;
  if (!(interval > 0)) return;
  const start = (first ?? 0) * 60;
  let end = (last ?? 24 * 60) * 60;
  if (end < start) end += 86400;
  return { start, end, interval, slots: Math.ceil((route.to - route.from) / (route.speed * interval)) + 1 };
}
