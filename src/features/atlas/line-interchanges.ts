import type { MapTheme } from "../../app/seoul-daylight";
import { getCapitalLineColor } from "../subway/capital-line-colors";
import { operatingLineById, operatingLines, stationById, type CapitalStation, type OperatingLine } from "../subway/capital-network";
import { REGIONAL_LINES, regionalComplexId } from "../travel-time/regional-lines";
import { BASE_GRAPH, type Coordinate } from "../travel-time/travel-time-data";

export interface InterchangeTarget {
  stationId: string;
  lineId: string;
  lineLabel: string;
  color: string;
  name: string;
}

export interface InterchangeComplex {
  id: string;
  name: string;
  longitude: number;
  latitude: number;
  lines: InterchangeTarget[];
}

const lineOrder = new Map(operatingLines.map((line, index) => [line.id, index]));

// 지도 OSM 노드와 시간표의 호선별 역 ID가 달라, 기준망의 환승 단지에 지도 역을 연결한다.
function indexInterchanges() {
  const complexes = new Map<string, { coordinate: Coordinate; stations: CapitalStation[] }>();
  const byLineAndName = new Map(operatingLines.flatMap(line => line.stations.map(station =>
    [line.id + ":" + station.name.replace(/\s/g, ""), station] as const)));
  function add(id: string, coordinate: Coordinate, station: CapitalStation | undefined) {
    if (!station) return;
    const complex = complexes.get(id);
    if (complex) complex.stations.push(station);
    else complexes.set(id, { coordinate, stations: [station] });
  }
  for (const stop of BASE_GRAPH.stations) {
    add(stop.complex, stop.coordinate, byLineAndName.get(stop.line + ":" + stop.name.replace(/\s/g, "")));
  }
  for (const line of REGIONAL_LINES) {
    for (const stop of line.stations) {
      const id = regionalComplexId(stop, complexes.get(stop.name)?.coordinate);
      add(id, stop.coordinate, stationById.get(stop.id));
    }
  }
  const transfers = new Map<string, string[]>();
  const targets = new Map<string, InterchangeTarget[]>();
  const complexList: InterchangeComplex[] = [];
  for (const [id, { stations }] of complexes.entries()) {
    const byLine = new Map<string, CapitalStation>();
    for (const station of stations) {
      if (!byLine.has(station.line)) byLine.set(station.line, station);
    }
    if (byLine.size < 2) continue;
    const ordered = [...byLine.values()].sort(
      (a, b) => (lineOrder.get(a.line) ?? 999) - (lineOrder.get(b.line) ?? 999),
    );
    const lineEntries: InterchangeTarget[] = ordered.map(station => ({
      stationId: station.id,
      lineId: station.line,
      lineLabel: station.lineLabel,
      color: operatingLineById.get(station.line)?.color ?? "#8aa399",
      name: station.name,
    }));
    const longitude = ordered.reduce((sum, station) => sum + station.longitude, 0) / ordered.length;
    const latitude = ordered.reduce((sum, station) => sum + station.latitude, 0) / ordered.length;
    complexList.push({ id, name: ordered[0].name, longitude, latitude, lines: lineEntries });
    for (const station of stations) {
      const other = lineEntries.filter(entry => entry.lineId !== station.line);
      if (other.length) {
        targets.set(station.id, other);
        transfers.set(station.id, other.map(entry => entry.lineLabel));
      }
    }
  }
  return { transfers, targets, complexList };
}

const indexed = indexInterchanges();
export const interchangeLines = indexed.transfers;
export const interchangeTargets = indexed.targets;
export const interchangeComplexes = indexed.complexList;
export const interchangeStationIds = new Set(indexed.targets.keys());

const complexById = new Map(interchangeComplexes.map(complex => [complex.id, complex]));

export function interchangeIconName(theme: MapTheme, colors: readonly string[]) {
  return `interchange:${theme}:${colors.join(",")}`;
}

export function interchangeStationForComplex(complexId: string, focusedLineId?: string) {
  const complex = complexById.get(complexId);
  if (!complex) return undefined;
  if (focusedLineId) {
    const matched = complex.lines.find(line => line.lineId === focusedLineId);
    if (matched) return matched.stationId;
  }
  return complex.lines[0]?.stationId;
}

export function interchangeRingGeoJson(theme: MapTheme): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: interchangeComplexes.map(complex => ({
      type: "Feature",
      properties: {
        id: complex.id,
        stationId: complex.lines[0]?.stationId ?? "",
        name: complex.name,
        icon: interchangeIconName(theme, complex.lines.map(line => getCapitalLineColor(line.lineId, theme))),
        lineIds: `,${complex.lines.map(line => line.lineId).join(",")},`,
        lineCount: complex.lines.length,
      },
      geometry: {
        type: "Point",
        coordinates: [complex.longitude, complex.latitude],
      },
    })),
  };
}

export function focusStops(line: OperatingLine): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return { type: "FeatureCollection", features: line.stations.map(station => ({
    type: "Feature", properties: { id: station.id, name: station.name, interchange: interchangeLines.has(station.id) },
    geometry: { type: "Point", coordinates: [station.longitude, station.latitude] },
  })) };
}
