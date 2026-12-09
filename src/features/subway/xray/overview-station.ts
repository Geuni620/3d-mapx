import { capitalStations, stationById, type CapitalStation } from "../capital-network";
import { getSubwayMapPaths } from "../subway-paths";
import { calculateCoordinateDistanceMeters } from "../subway-route-sampler";
import { SUBWAY_LINES } from "../subway-constants";
import type { SubwayCoordinate } from "../osm-subway-network";
import { stationDepth } from "./station-depth";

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
    return anchor ? [{line, stationId: platform.id, depth: stationDepth(platform.id), ...anchor}] : [];
  });
  const center: SubwayCoordinate = lines.length ? [
    lines.reduce((sum,l)=>sum+l.point[0],0)/lines.length,
    lines.reduce((sum,l)=>sum+l.point[1],0)/lines.length,
  ] : coord(station);
  const elevation = lines.reduce((sum,l)=>sum+l.elevation,0) / Math.max(lines.length,1);
  return {center,elevation,lines};
}
