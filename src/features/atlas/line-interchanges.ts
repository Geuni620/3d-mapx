import { operatingLines, stationById, type CapitalStation, type OperatingLine } from "../subway/capital-network";
import { REGIONAL_LINES, regionalComplexId } from "../travel-time/regional-lines";
import { BASE_GRAPH, type Coordinate } from "../travel-time/travel-time-data";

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
  for (const { stations } of complexes.values()) {
    for (const station of stations) {
      const otherLines = new Set(stations.filter(stop => stop.line !== station.line).map(stop => stop.lineLabel));
      if (otherLines.size) transfers.set(station.id, [...otherLines]);
    }
  }
  return transfers;
}

export const interchangeLines = indexInterchanges();
export function focusStops(line: OperatingLine): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return { type: "FeatureCollection", features: line.stations.map(station => ({
    type: "Feature", properties: { id: station.id, name: station.name, interchange: interchangeLines.has(station.id) },
    geometry: { type: "Point", coordinates: [station.longitude, station.latitude] },
  })) };
}
