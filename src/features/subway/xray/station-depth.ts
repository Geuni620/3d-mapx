import structures from "../data/station-structures.json";
import additional from "./additional-rail-depths.json";
import { registeredPlatforms } from "../registered-platforms";
import type { ScheduledStop } from "../line-2-timetable";
import type { TrackPosition } from "../track-position";

interface StationStructureRow {
  floor: string;
  layout?: string;
  depth?: number | null;
  railDepth: number | null;
  groundElevation?: number | null;
  railElevation?: number | null;
}

export interface StationDepthDetail {
  meters: number | null;
  platformMeters: number | null;
  floor: string | null;
  groundElevation: number | null;
  railElevation: number | null;
  estimated: boolean;
}

const surveyed: Record<string, StationStructureRow | undefined> = structures;
const extensions: Record<string, number | undefined> = additional;

export function stationDepth(id: string) {
  const row = surveyed[id];
  if (row && !row.floor.startsWith("B")) return null;
  const meters = extensions[id] ?? row?.railDepth;
  if (meters != null && meters > 0) return { meters, estimated: false };
  if (row?.floor.startsWith("B")) {
    return { meters: null, estimated: false };
  }
  const levels = registeredPlatforms.stations[id]?.levels;
  if (levels?.length && levels.every(level => level < 0)) {
    return { meters: null, estimated: true };
  }
  return null;
}

// UI 패널에서 층수·승강장 깊이·지반고·레일면고를 함께 읽기 위한 보조 조회 함수다.
export function stationDepthDetail(id: string): StationDepthDetail | null {
  const depth = stationDepth(id);
  if (!depth) return null;
  const row = surveyed[id];
  return {
    meters: depth.meters,
    platformMeters: row?.depth != null && row.depth > 0 ? row.depth : null,
    floor: row?.floor ?? null,
    groundElevation: row?.groundElevation ?? null,
    railElevation: row?.railElevation ?? null,
    estimated: depth.estimated,
  };
}

export function trainDepth(stops: readonly ScheduledStop[], time: number, position: TrackPosition,
  resolve: (name: string) => ReturnType<typeof stationDepth>) {
  const nextIndex = stops.findIndex(stop => (stop.departureMs ?? stop.arrivalMs!) >= time);
  const next = stops[nextIndex], previous = stops[nextIndex - 1];
  const underground = position === "underground" ? { meters: null, estimated: true } : null;
  if (!next) return { depth: underground };
  if ((next.arrivalMs ?? next.departureMs!) <= time) {
    return { station: next.station, dwelling: true, depth: resolve(next.station) ?? underground };
  }
  const from = previous && resolve(previous.station)?.meters;
  const to = resolve(next.station)?.meters;
  const start = previous?.departureMs, end = next.arrivalMs;
  // 양쪽 정차역에 레일면 실측값이 있을 때만 시간표 진행률로 추정한다.
  if (!underground || from == null || to == null || start == null || end == null || end <= start || time < start) {
    return { station: next.station, depth: underground };
  }
  return { station: next.station, depth: { meters: Math.round(from + (to - from) * (time - start) / (end - start)), estimated: true } };
}
