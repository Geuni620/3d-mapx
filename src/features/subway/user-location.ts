import { capitalBounds, capitalStations, type CapitalStation } from "./capital-network";
import { calculateCoordinateDistanceMeters } from "./subway-route-sampler";

const CAPITAL_MARGIN_DEGREES = 0.08;

export function isInCapitalArea(longitude: number, latitude: number): boolean {
  const [west, south, east, north] = capitalBounds;
  return (
    longitude >= west - CAPITAL_MARGIN_DEGREES &&
    longitude <= east + CAPITAL_MARGIN_DEGREES &&
    latitude >= south - CAPITAL_MARGIN_DEGREES &&
    latitude <= north + CAPITAL_MARGIN_DEGREES
  );
}

export function findNearestStation(
  longitude: number,
  latitude: number,
): { station: CapitalStation; distanceMeters: number } | null {
  let best: CapitalStation | null = null;
  let bestDistance = Infinity;
  for (const station of capitalStations) {
    const distance = calculateCoordinateDistanceMeters([longitude, latitude], [station.longitude, station.latitude]);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = station;
    }
  }
  return best ? { station: best, distanceMeters: Math.round(bestDistance) } : null;
}

export function formatWalkSummary(distanceMeters: number): string {
  const distText = distanceMeters >= 1000
    ? `${(distanceMeters / 1000).toFixed(1)}km`
    : `${Math.max(10, Math.round(distanceMeters / 10) * 10)}m`;
  const walkMinutes = Math.max(1, Math.round(distanceMeters / 75));
  return `${distText} · 도보 약 ${walkMinutes}분`;
}
