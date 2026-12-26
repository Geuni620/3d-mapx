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
      bounds: {west,east,north,south}, patternIndex:type.patternIndex, shaped:type.shaped, body:busBodyForRoute(type.routeType),
      routeName:type.routeName, destination:type.destination,
      region:type.region, routeType:type.routeType }];
  });
  return { vertices, width, height, routes, roads: Float32Array.from(roads), shapeSource: network.shapeSource };
}

export type BusPaths = ReturnType<typeof prepareBusPaths>;
export type MotionRoute = BusPaths["routes"][number];
export interface BusPose { x:number; y:number; dx:number; dy:number }

const MAX_CORNER_RADIUS_METERS = 16;
const MAX_CORNER_RATIO = 0.45;
const MIN_SEGMENT_METERS = 0.5;
const STRAIGHT_DOT_THRESHOLD = 0.998;
const UTURN_DOT_THRESHOLD = -0.95;

function cornerFilletRadius(vertices: Float32Array, route: MotionRoute, index: number): number {
  if (index <= route.first || index >= route.last) return 0;
  const p = (index - 1) * 4, c = index * 4, n = (index + 1) * 4;
  const prevLen = vertices[c + 2] - vertices[p + 2];
  const nextLen = vertices[n + 2] - vertices[c + 2];
  if (prevLen < MIN_SEGMENT_METERS || nextLen < MIN_SEGMENT_METERS) return 0;
  const ax = vertices[c] - vertices[p], ay = vertices[c + 1] - vertices[p + 1];
  const bx = vertices[n] - vertices[c], by = vertices[n + 1] - vertices[c + 1];
  const aLen = Math.hypot(ax, ay), bLen = Math.hypot(bx, by);
  if (aLen < 1e-4 || bLen < 1e-4) return 0;
  const dot = (ax * bx + ay * by) / (aLen * bLen);
  if (dot > STRAIGHT_DOT_THRESHOLD || dot < UTURN_DOT_THRESHOLD) return 0;
  return Math.min(MAX_CORNER_RADIUS_METERS, prevLen * MAX_CORNER_RATIO, nextLen * MAX_CORNER_RATIO);
}

function sampleCornerBezier(vertices: Float32Array, cornerIndex: number, radius: number, u: number): BusPose {
  const p = (cornerIndex - 1) * 4, c = cornerIndex * 4, n = (cornerIndex + 1) * 4;
  const prevLen = Math.max(0.001, vertices[c + 2] - vertices[p + 2]);
  const nextLen = Math.max(0.001, vertices[n + 2] - vertices[c + 2]);
  const px = vertices[c], py = vertices[c + 1];
  const ax = px - ((px - vertices[p]) / prevLen) * radius;
  const ay = py - ((py - vertices[p + 1]) / prevLen) * radius;
  const bx = px + ((vertices[n] - px) / nextLen) * radius;
  const by = py + ((vertices[n + 1] - py) / nextLen) * radius;
  const inv = 1 - u;
  const x = inv * inv * ax + 2 * inv * u * px + u * u * bx;
  const y = inv * inv * ay + 2 * inv * u * py + u * u * by;
  const dx = 2 * inv * (px - ax) + 2 * u * (bx - px);
  const dy = 2 * inv * (py - ay) + 2 * u * (by - py);
  return { x, y, dx, dy };
}

/** x는 동쪽, y는 남쪽이다. 코너 꼭짓점은 2차 베지에 필렛으로 둥글려 도로 이탈 없이 부드럽게 조향한다. */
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
  const startDist = vertices[a + 2], endDist = vertices[b + 2];
  const clamped = Math.max(startDist, Math.min(endDist, distance));
  const rStart = cornerFilletRadius(vertices, route, low);
  if (rStart > 0 && clamped < startDist + rStart) {
    const u = 0.5 + 0.5 * (clamped - startDist) / rStart;
    return sampleCornerBezier(vertices, low, rStart, u);
  }
  const rEnd = cornerFilletRadius(vertices, route, high);
  if (rEnd > 0 && clamped > endDist - rEnd) {
    const u = 0.5 * (clamped - (endDist - rEnd)) / rEnd;
    return sampleCornerBezier(vertices, high, rEnd, u);
  }
  const t = Math.max(0,Math.min(1,(clamped-startDist)/Math.max(.001,endDist-startDist)));
  const dx = vertices[b]-vertices[a], dy = vertices[b+1]-vertices[a+1];
  return {x:vertices[a]+t*dx, y:vertices[a+1]+t*dy, dx, dy};
}

/** 선택 노선 GeoJSON에도 차량 궤적과 같은 코너 필렛을 적용해 선과 버스 움직임을 일치시킨다. */
export function smoothBusRouteCoordinates(coordinates: readonly Coordinate[]): Coordinate[] {
  if (coordinates.length < 3) return [...coordinates];
  const out: Coordinate[] = [coordinates[0]];
  const segments = 6;
  for (let i = 1; i < coordinates.length - 1; i++) {
    const prev = coordinates[i - 1], curr = coordinates[i], next = coordinates[i + 1];
    const prevLen = haversineMeters(prev, curr);
    const nextLen = haversineMeters(curr, next);
    if (prevLen < MIN_SEGMENT_METERS || nextLen < MIN_SEGMENT_METERS) {
      out.push(curr);
      continue;
    }
    const pPrev = MercatorCoordinate.fromLngLat(prev);
    const pCurr = MercatorCoordinate.fromLngLat(curr);
    const pNext = MercatorCoordinate.fromLngLat(next);
    const ax = pCurr.x - pPrev.x, ay = pCurr.y - pPrev.y;
    const bx = pNext.x - pCurr.x, by = pNext.y - pCurr.y;
    const aLen = Math.hypot(ax, ay), bLen = Math.hypot(bx, by);
    const dot = aLen > 1e-12 && bLen > 1e-12 ? (ax * bx + ay * by) / (aLen * bLen) : 1;
    if (dot > STRAIGHT_DOT_THRESHOLD || dot < UTURN_DOT_THRESHOLD) {
      out.push(curr);
      continue;
    }
    const radius = Math.min(MAX_CORNER_RADIUS_METERS, prevLen * MAX_CORNER_RATIO, nextLen * MAX_CORNER_RATIO);
    const tPrev = radius / prevLen;
    const tNext = radius / nextLen;
    const startPt: Coordinate = [
      curr[0] - (curr[0] - prev[0]) * tPrev,
      curr[1] - (curr[1] - prev[1]) * tPrev,
    ];
    const endPt: Coordinate = [
      curr[0] + (next[0] - curr[0]) * tNext,
      curr[1] + (next[1] - curr[1]) * tNext,
    ];
    for (let step = 0; step <= segments; step++) {
      const u = step / segments;
      const inv = 1 - u;
      out.push([
        inv * inv * startPt[0] + 2 * inv * u * curr[0] + u * u * endPt[0],
        inv * inv * startPt[1] + 2 * inv * u * curr[1] + u * u * endPt[1],
      ]);
    }
  }
  out.push(coordinates[coordinates.length - 1]);
  return out;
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
  schedules: ReturnType<typeof scheduledRoutesInBounds>, visit: (route: MotionRoute, pose: BusPose, trip:number, distance:number)=>void) {
  for (const {route,runs} of schedules) {
    const lastTrip = Math.min(Math.floor((seconds-runs.start-route.from/route.speed)/runs.interval),
      Math.floor((runs.end-runs.start)/runs.interval));
    const firstTrip = Math.max(0,Math.ceil((seconds-runs.start-route.to/route.speed)/runs.interval));
    for (let trip=firstTrip; trip<=lastTrip; trip++) {
      const distance=(seconds-runs.start-trip*runs.interval)*route.speed, pose=sampleBusPose(data.vertices,route,distance);
      if (pose.x>=bounds.west && pose.x<=bounds.east && pose.y>=bounds.north && pose.y<=bounds.south) visit(route,pose,trip,distance);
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
