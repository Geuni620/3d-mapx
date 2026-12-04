import type { Coordinate } from "./travel-time-data";
import { TRAVEL_PARAMETERS as P } from "./travel-time-parameters";

export const radians = Math.PI / 180;
export const earthRadius = 6_371_008.8;

export function haversineMeters(a: Coordinate, b: Coordinate) {
  const dLat = (b[1] - a[1]) * radians;
  const dLon = (b[0] - a[0]) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * radians) * Math.cos(b[1] * radians) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function walkSeconds(straightMeters: number) {
  return straightMeters * P.walkDetour.value / P.walkSpeed.value;
}
