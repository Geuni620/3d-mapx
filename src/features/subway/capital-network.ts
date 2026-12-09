import { SEOUL_SUBWAY_OSM_NETWORK } from "./osm-subway-network";
import { getCapitalLineColor } from "./capital-line-colors";
import { SUBWAY_LINE_COLORS } from "./subway-constants";
import { REGIONAL_LINES } from "../travel-time/regional-lines";
import type { Coordinate } from "../travel-time/travel-time-data";
import registry from "../atlas/data/korail-registry.json";
import { regionalDisplayPath,regionalStationAxes } from "./regional-rail-alignment";
import { registeredPlatforms } from "./registered-platforms";

function platformPosition(id: string) {
  const levels = registeredPlatforms.stations[id]?.levels;
  if (!levels?.length) return "unknown";
  if (levels.every(level => level < 0)) return "underground";
  if (levels.every(level => level > 1)) return "elevated";
  if (levels.every(level => level === 1)) return "surface";
  return "unknown";
}

export interface CapitalStation {
  id: string;
  name: string;
  line: string;
  lineLabel: string;
  longitude: number;
  latitude: number;
  sourceUrl: string;
  sourceDate: string;
  serviceSource?: string;
}
export interface OperatingLine {
  id: string;
  label: string;
  color: string;
  paths: Coordinate[][];
  limitedPaths?: Coordinate[][];
  stations: CapitalStation[];
  source: string;
  sections: string[];
}
export const KORAIL_REGISTRY = registry;
const sectionByStation = new Map<string,string[]>();
for (const [section, ids] of Object.entries(registry.sections)) {
  for (const id of ids) {
    const list = sectionByStation.get(id) ?? [];
    if (!list.includes(section)) list.push(section);
    sectionByStation.set(id,list);
  }
}
export function korailSections(id: string) { return sectionByStation.get(id) ?? []; }

const numbered: OperatingLine[] = SEOUL_SUBWAY_OSM_NETWORK.routes.map(route => ({
  id: String(route.lineNumber), label: `${route.lineNumber}호선`, color: SUBWAY_LINE_COLORS[route.lineNumber], paths:route.pathSegments,
  stations: SEOUL_SUBWAY_OSM_NETWORK.stations.filter(s => s.lineNumber === route.lineNumber).map(s => ({
    id:s.id, name:s.name, line:String(s.lineNumber), lineLabel:`${s.lineNumber}호선`, longitude:s.longitude, latitude:s.latitude,
    sourceUrl:`https://www.openstreetmap.org/node/${s.osmNodeId}`, sourceDate:SEOUL_SUBWAY_OSM_NETWORK.source.fetchedAt,
  })), source:`https://www.openstreetmap.org/relation/${route.routeMasterRelationId}`, sections:[],
}));
const regional = REGIONAL_LINES.map(line => {
  const paths = new Map<string, typeof line.runs[number]>();
  for (const run of line.runs) {
    const key = [run.from,run.to].sort().join("|");
    if (!paths.has(key) || (paths.get(key)!.approx && !run.approx)) paths.set(key,run);
  }
  const source = `https://www.openstreetmap.org/relation/${line.osm.routeMasterIds[0]}`;
  const runs=[...paths.values()];
  const axes=regionalStationAxes(line);
  const tracks = runs.map(run => {
    const limited = line.id === "GJ" && [run.from, run.to].includes("GJ:도라산");
    const from = platformPosition(run.from);
    // 역 사이의 고도는 미측정이다. 양 끝 승강장 층위가 일치할 때만 근거리 선의 농도를 조정한다.
    const platformPair = !run.approx && from === platformPosition(run.to) ? from : "unknown";
    return {
      type: "Feature" as const,
      properties: {
        line: line.id,
        name: line.shortName,
        color: line.color,
        colorDark: getCapitalLineColor(line.id, "dark"),
        colorLight: getCapitalLineColor(line.id, "light"),
        limited,
        platformPair,
      },
      geometry: { type: "LineString" as const, coordinates: regionalDisplayPath(run, axes) },
    };
  });
  return { id:line.id, label:line.shortName, color:line.color, tracks,
    paths:tracks.filter(t=>!t.properties.limited).map(t=>t.geometry.coordinates),
    limitedPaths:tracks.filter(t=>t.properties.limited).map(t=>t.geometry.coordinates),source, sections:[],
    stations:line.stations.map(s => {
      const stop=line.supplementalStops?.find(stop=>stop.name===s.name);
      const center=axes.get(s.id)?.center ?? s.coordinate;
      return {id:s.id,name:s.name,line:line.id,lineLabel:line.shortName,longitude:center[0],latitude:center[1],
        sourceUrl:stop ? `https://www.openstreetmap.org/node/${stop.osmNodeId}` : source,
        sourceDate:line.osm.fetchedAt,serviceSource:stop?.source};
    }) };
});
export const operatingLines: OperatingLine[] = [...numbered,...regional];
for (const line of operatingLines) line.sections = [...new Set(line.stations.flatMap(s => korailSections(s.id)))];
export const capitalStations = operatingLines.flatMap(line=>line.stations)
  .sort((a,b)=>a.name.localeCompare(b.name,"ko") || a.line.localeCompare(b.line));
export const stationById = new Map(capitalStations.map(station => [station.id, station]));
export const operatingLineById = new Map(operatingLines.map(line=>[line.id,line]));
export const regionalLineIds = regional.map(line=>line.id);
export const regionalStations = regional.flatMap(line=>line.stations);
export function initialCapitalSelection(search: string): { station: string | null; line: string | null } {
  const params = new URLSearchParams(search);
  const raw = params.get("station");
  const station = raw === "jayang" ? "osm-node-6048955206" : raw;
  const line = params.get("line");
  return { station:station && stationById.has(station) ? station : null,
    line:line && operatingLineById.has(line) ? line : null };
}

export function lineGeometry(lines: OperatingLine[]) {
  return { type:"FeatureCollection" as const, features:lines.flatMap(line => [...line.paths,...line.limitedPaths ?? []].map((coordinates,i) => ({
    type:"Feature" as const, properties:{ line:line.id,name:line.label,color:line.color,limited:i>=line.paths.length },
    geometry:{ type:"LineString" as const,coordinates },
  }))) };
}
export function stationGeometry(lines: OperatingLine[]) {
  return { type:"FeatureCollection" as const, features:lines.flatMap(line => line.stations.map(s => ({
    type:"Feature" as const,
    properties:{
      id:s.id,
      line:line.id,
      name:s.name,
      color:line.color,
      colorDark:getCapitalLineColor(line.id, "dark"),
      colorLight:getCapitalLineColor(line.id, "light"),
    },
    geometry:{ type:"Point" as const,coordinates:[s.longitude,s.latitude] },
  }))) };
}
export const regionalPaths = { type: "FeatureCollection" as const, features: regional.flatMap(line => line.tracks) };
export const regionalStops = stationGeometry(regional);

export function stationBounds(stations: CapitalStation[]): [number,number,number,number] {
  const xs = stations.map(s=>s.longitude), ys = stations.map(s=>s.latitude);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
export const capitalBounds = stationBounds(capitalStations);
