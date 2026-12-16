import { capitalStations, stationById, type CapitalStation } from "../capital-network";
import { getSubwayMapPaths } from "../subway-paths";
import { calculateCoordinateDistanceMeters } from "../subway-route-sampler";
import { SUBWAY_LINES } from "../subway-constants";
import type { SubwayCoordinate } from "../osm-subway-network";

export const overviewStations = ["osm-node-5935738069","osm-node-3833430103","osm-node-5935738291","osm-node-6033544282"]
  .map(id => stationById.get(id)!);
const baseName = (s: CapitalStation) => s.name.split("(")[0];
const coord = (s: CapitalStation): SubwayCoordinate => [s.longitude,s.latitude];

export function overviewStation(station: CapitalStation) {
  const nearby = capitalStations.filter(other => baseName(other) === baseName(station) &&
    calculateCoordinateDistanceMeters(coord(station),coord(other)) < 650);
  const paths = getSubwayMapPaths();
  const lines = SUBWAY_LINES.flatMap(line => {
    const platform = nearby.find(other => other.line === String(line));
    if (!platform) return [];
    const center = coord(platform);
    let closest = 180;
    let anchor: { point: SubwayCoordinate; elevation: number } | undefined;
    for (const span of paths) {
      if (span.lineNumber !== line || span.position !== "underground") continue;
      for (const [x,y,z] of span.elevatedPath) {
        const distance = calculateCoordinateDistanceMeters(center,[x,y]);
        if (distance >= closest) continue;
        closest = distance;
        anchor = {point:[x,y],elevation:z};
      }
    }
    return anchor ? [{line, ...anchor}] : [];
  });
  const center: SubwayCoordinate = lines.length ? [
    lines.reduce((sum,l)=>sum+l.point[0],0)/lines.length,
    lines.reduce((sum,l)=>sum+l.point[1],0)/lines.length,
  ] : coord(station);
  const elevation = lines.reduce((sum,l)=>sum+l.elevation,0) / Math.max(lines.length,1);
  return {center,elevation,lines};
}

let cachedUndergroundBounds: [[number, number], [number, number]] | undefined;
const SEOUL_CORE_FALLBACK: [[number, number], [number, number]] = [[126.82, 37.47], [127.16, 37.66]];

/** 서울 도심권 1~8호선 지하 구간의 전체 경계를 계산해 '전체 보기' 카메라 맞춤에 쓴다. */
export function undergroundNetworkBounds(): [[number, number], [number, number]] {
  if (cachedUndergroundBounds) return cachedUndergroundBounds;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const span of getSubwayMapPaths()) {
    if (span.position !== "underground") continue;
    for (const [lng, lat] of span.path) {
      // 1호선 천안·동두천 등 시외 지하 구간까지 포함하면 전체 보기가 지나치게 멀어진다.
      if (lng < 126.79 || lng > 127.19 || lat < 37.45 || lat > 37.69) continue;
      if (lng < west) west = lng;
      if (lng > east) east = lng;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
  }
  cachedUndergroundBounds = west === Infinity ? SEOUL_CORE_FALLBACK : [[west, south], [east, north]];
  return cachedUndergroundBounds;
}
