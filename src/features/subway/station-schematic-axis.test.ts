import { describe, expect, it } from "vitest";
import timetableRaw from "./data/subway-timetable.json?raw";
import berthRaw from "./data/platform-berths.json?raw";
import { SEOUL_SUBWAY_OSM_NETWORK, type SubwayCoordinate } from "./osm-subway-network";
import { stationById } from "./capital-network";
import { solidsForStation, stationBearing } from "./station-map-geometry";
import { boardingFor } from "./station-map-placements";
import { getPlatformBerth } from "./platform-berths";
import { createElevatedSubwayRoute } from "./subway-elevation";
import { schematicAxisFor, schematicCurveFrame, schematicCurvePoint } from "./station-schematic-axis";
import { trackRanges } from "./track-position";

type Point = number[];
const rad = Math.PI / 180;
function relative(p: Point, origin: Point) {
  return [(p[0] - origin[0]) * 111320 * Math.cos(origin[1] * rad), (p[1] - origin[1]) * 111320];
}
function distanceToCap(point: Point, ring: Point[], positive: boolean) {
  const half = (ring.length - 1) / 2;
  const a = positive ? ring[half - 1] : ring[0];
  const b = positive ? ring[half] : ring[ring.length - 2];
  const [x, y] = relative(point, a), [dx, dy] = relative(b, a);
  return Math.abs(x * dy - y * dx) / Math.hypot(dx, dy);
}

describe("방향별 선로를 공유하는 대표 승강장", () => {
  it("검토한 8개 역의 모든 운행 경로가 지도 도형의 실제 양 끝면에 맞고 편성 전체를 수용한다", () => {
    const rows: Record<string, Record<string, unknown[]>> = JSON.parse(berthRaw).paths;
    const paths: SubwayCoordinate[][] = JSON.parse(timetableRaw).paths;
    const covered = new Set<string>();
    for (const [path, stops] of Object.entries(rows)) {
      const loop = SEOUL_SUBWAY_OSM_NETWORK.serviceRoutes.find(r => r.id === path);
      for (const [nominal, row] of Object.entries(stops)) {
        if (row.length !== 3) continue;
        const [, node, heading] = row as [number, number, number];
        const station = stationById.get("osm-node-" + node)!;
        if (!schematicAxisFor(station.id)) continue;
        const line = SEOUL_SUBWAY_OSM_NETWORK.stations.find(s => s.osmNodeId === node)!.lineNumber;
        const pathIndex = Number(path.slice(1));
        const sampler = createElevatedSubwayRoute(line, loop?.path ?? paths[pathIndex], !!loop,
          loop ? trackRanges.service[path] : trackRanges.timetable[pathIndex], loop ? 0 : 650)!;
        const berth = getPlatformBerth(path, Number(nominal), line === 2 || line === 3 ? 10 : 8, loop ? "line-2-main" : line, sampler);
        expect(berth, station.name + "/" + path).toMatchObject({ source: "representative", fits: true });
        const ring = solidsForStation(station, false).find(f => f.properties.part === "platform")!.geometry.coordinates[0];
        const positive = Math.cos(heading - stationBearing(station) * rad) > 0;
        expect(distanceToCap(sampler.sample(berth!.end).coordinate, ring, positive)).toBeLessThan(.01);
        expect(distanceToCap(sampler.sample(berth!.start).coordinate, ring, !positive)).toBeLessThan(.01);
        covered.add(station.id);
      }
    }
    expect(covered.size).toBe(8);
  });

  it("신촌·합정의 굽은 도형이 역점을 보존하고 승차 장면의 앞끝과 문 위치가 실제 도형에 맞는다", () => {
    for (const id of ["osm-node-5937884722", "osm-node-3429566621"]) {
      const station = stationById.get(id)!, points = schematicAxisFor(id)!.points!;
      expect(schematicCurvePoint(station, schematicCurveFrame(points, 0))).toEqual([station.longitude, station.latitude]);
      const rings = solidsForStation(station, false).filter(f => f.properties.part === "platform")
        .map(f => f.geometry.coordinates[0]);
      const boarding = boardingFor(station);
      const angle = boarding.rotation * rad, east = 111320 * Math.cos(station.latitude * rad);
      const nose = [boarding.anchor[0] + (boarding.noseDistance! * Math.cos(angle) - 1.5 * Math.sin(angle)) / east,
        boarding.anchor[1] + (boarding.noseDistance! * Math.sin(angle) + 1.5 * Math.cos(angle)) / 111320];
      const edgeDistances = rings.flatMap(ring => {
        expect(ring.length).toBeGreaterThan(25);
        expect(distanceToCap(nose, ring, true)).toBeLessThan(.005);
        return ring.slice(1).map((vertex, i) => {
          const [x, y] = relative(boarding.anchor, ring[i]), [dx, dy] = relative(vertex, ring[i]);
          const fraction = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy)));
          return Math.hypot(x - dx * fraction, y - dy * fraction);
        });
      });
      expect(Math.min(...edgeDistances)).toBeLessThan(.03);
    }
    const hapjeong2 = SEOUL_SUBWAY_OSM_NETWORK.stations.find(s => s.lineNumber === 2 && s.name === "합정")!;
    expect(schematicAxisFor(hapjeong2.id)).toBeUndefined();
    expect(schematicAxisFor("osm-node-5933687293")).toBeUndefined();
  });
});
