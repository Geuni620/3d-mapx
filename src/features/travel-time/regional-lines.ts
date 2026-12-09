import { CAPITAL_LINE_COLORS } from "../subway/capital-line-colors";
import type { Coordinate } from "./travel-time-data";
import { calculateCoordinateDistanceMeters } from "../subway/rail-curves";

// 1~8호선 밖 수도권 광역·도시철도. scripts/generate-regional-lines.py가 OSM route relation에서 만든다.

export interface RegionalStation {
  id: string;
  name: string;
  coordinate: Coordinate;
}

/** 경의중앙선 신촌과 2호선 신촌처럼 이름이 같아도 600m 넘게 떨어진 역은 분리한다. */
export function regionalComplexId(station: RegionalStation, sameNameCoordinate?: Coordinate) {
  return sameNameCoordinate && calculateCoordinateDistanceMeters(sameNameCoordinate, station.coordinate) > 600
    ? station.id : station.name;
}

export interface RegionalService {
  id: string;
  osmRelationId: number;
  name: string;
  from?: string;
  to?: string;
  express: boolean;
  stops: string[];
}

export interface RegionalRun {
  from: string;
  to: string;
  meters: number;
  approx: boolean;
  path: Coordinate[];
}

export interface RegionalLine {
  id: string;
  name: string;
  shortName: string;
  group: "seoul-metro" | "korail" | "private" | "light";
  color: string;
  operator?: string;
  osm: { routeMasterIds: number[]; routeRelationIds: number[]; fetchedAt: string; license: string };
  stations: RegionalStation[];
  supplementalStops?: { name: string; osmNodeId: number; source: string }[];
  services: RegionalService[];
  runs: RegionalRun[];
  warnings: string[];
}

// 정렬 기준. 화면 칩도 이 순서를 따른다.
export const REGIONAL_ORDER = ["L9", "GJ", "GC", "SB", "GG", "SH", "AREX", "SBD", "GTXA", "UI", "SL", "GOLD", "UJB", "EVER", "IC1", "IC2"];

const files = import.meta.glob<string>("./data/regional/*.json", { query: "?raw", import: "default", eager: true });

// 원본 JSON은 OSM 스냅샷 그대로 두고, 표시 색상은 단일 레지스트리(capital-line-colors)를 따른다.
export const REGIONAL_LINES: RegionalLine[] = Object.values(files)
  .map(raw => {
    const line = JSON.parse(raw) as RegionalLine;
    const color = CAPITAL_LINE_COLORS[line.id]?.brand;
    return color ? { ...line, color } : line;
  })
  .sort((a, b) => REGIONAL_ORDER.indexOf(a.id) - REGIONAL_ORDER.indexOf(b.id));
