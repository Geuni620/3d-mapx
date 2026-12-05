import { MercatorCoordinate } from "maplibre-gl";
import type { BusNetwork, BusRide } from "./bus-network";
import { busColor } from "./bus-ride-display";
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
    let previous: Coordinate | undefined;
    let lastRoad = -1;
    const first = offset;
    for (let i = 0; i < coordinates.length; i += 2) {
      const point: Coordinate = [coordinates[i] / 1e5, coordinates[i + 1] / 1e5];
      if (previous) distance += haversineMeters(previous, point);
      const position = MercatorCoordinate.fromLngLat(point);
      const x = (position.x - motionOrigin.x) / motionMeter, y = (position.y - motionOrigin.y) / motionMeter;
      vertices.set([x, y, distance, 0], offset * 4);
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
    return [{ first, last: offset - 1, from, to, days, regional, speed: speed / 3.6, color: busColor(type) }];
  });
  return { vertices, width, height, routes, roads: Float32Array.from(roads) };
}

export type BusPaths = ReturnType<typeof prepareBusPaths>;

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
