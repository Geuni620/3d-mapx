import structures from "./data/station-structures.json";
import { getPlatformSide, type PlatformSide } from "./line-2-platform-side";
import type { Direction } from "./line-2-timetable";
import { SEOUL_SUBWAY_OSM_NETWORK, type SubwayCoordinate } from "./osm-subway-network";
import type { SubwayLineNumber } from "./subway-constants";
import { calculateCoordinateDistanceMeters } from "./subway-route-sampler";

export type PlatformLayout = "섬식" | "상대식" | "섬식(복합)" | "단선";

export interface ResolvedPlatformSide {
  side: PlatformSide | null;
  layout: PlatformLayout | null;
  source: "signage" | "layout" | null;
}

interface StationStructureRow {
  floor: string;
  layout?: string;
  depth?: number | null;
  railDepth?: number | null;
}

interface IndexedStation {
  name: string;
  coordinate: SubwayCoordinate;
  layout: PlatformLayout | null;
}

const MAX_STATION_MATCH_METERS = 250;
const surveyed = structures as Record<string, StationStructureRow | undefined>;

function normalizeStationName(name: string) {
  return name.trim().split("(")[0].replaceAll(" ", "").replace(/역$/, "");
}

function parseLayout(layout?: string): PlatformLayout | null {
  if (layout === "섬식" || layout === "상대식" || layout === "섬식(복합)" || layout === "단선") {
    return layout;
  }
  return null;
}

// 서울교통공사 관할 1~8호선 중 1호선(서울역~청량리)은 좌측통행, 2~8호선은 우측통행이다.
// 복합 섬식과 단선은 열차별 진입 선로 정보가 없어 문 방향을 추정하지 않는다.
export function inferDoorSideFromLayout(line: SubwayLineNumber, layout: PlatformLayout | null): PlatformSide | null {
  if (layout !== "섬식" && layout !== "상대식") return null;
  const leftHandRunning = line === 1;
  if (leftHandRunning) return layout === "상대식" ? "left" : "right";
  return layout === "섬식" ? "left" : "right";
}

const byLineAndName = new Map<SubwayLineNumber, Map<string, PlatformLayout | null>>();
const byLineStations = new Map<SubwayLineNumber, IndexedStation[]>();

for (const station of SEOUL_SUBWAY_OSM_NETWORK.stations) {
  const layout = parseLayout(surveyed[station.id]?.layout);
  const name = normalizeStationName(station.name);
  let names = byLineAndName.get(station.lineNumber);
  if (!names) {
    names = new Map();
    byLineAndName.set(station.lineNumber, names);
  }
  if (layout && !names.has(name)) names.set(name, layout);

  let list = byLineStations.get(station.lineNumber);
  if (!list) {
    list = [];
    byLineStations.set(station.lineNumber, list);
  }
  list.push({ name, coordinate: [station.longitude, station.latitude], layout });
}

export function getSubwayPlatformLayout(line: SubwayLineNumber, stationName: string): PlatformLayout | null {
  return byLineAndName.get(line)?.get(normalizeStationName(stationName)) ?? null;
}

export function resolveSubwayPlatformSide(
  line: SubwayLineNumber,
  stationName: string,
  line2Direction?: Direction,
): ResolvedPlatformSide {
  const layout = getSubwayPlatformLayout(line, stationName);
  if (line === 2 && line2Direction) {
    const signageSide = getPlatformSide(stationName, line2Direction);
    if (signageSide) return { side: signageSide, layout, source: "signage" };
    // 성수·신도림 등 2호선 분기역은 열차별 승강장 배정이 가변적이라 구조 추정으로 덮지 않는다.
    return { side: null, layout, source: null };
  }
  const side = inferDoorSideFromLayout(line, layout);
  return { side, layout, source: side ? "layout" : null };
}

export function resolveSubwayPlatformSideAtCoordinate(
  line: SubwayLineNumber,
  coordinate: SubwayCoordinate,
): ResolvedPlatformSide {
  const stations = byLineStations.get(line);
  if (!stations?.length) return { side: null, layout: null, source: null };
  let nearest: IndexedStation | undefined;
  let bestDistance = MAX_STATION_MATCH_METERS;
  for (const station of stations) {
    const distance = calculateCoordinateDistanceMeters(coordinate, station.coordinate);
    if (distance < bestDistance) {
      bestDistance = distance;
      nearest = station;
    }
  }
  if (!nearest) return { side: null, layout: null, source: null };
  const side = inferDoorSideFromLayout(line, nearest.layout);
  return { side, layout: nearest.layout, source: side ? "layout" : null };
}
