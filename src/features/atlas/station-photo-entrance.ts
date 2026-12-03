import type { SubwayCoordinate } from "../subway/osm-subway-network";
import { facilityStationIds, stationFacilities } from "../subway/station-facilities";
import type { StationPhoto } from "../subway/station-photographs";

export interface PhotoEntrance {
  ref: string;
  osm: string;
  point: SubwayCoordinate;
}

export function entranceForPhoto(photo: StationPhoto): PhotoEntrance | undefined {
  if (photo.subject !== "공용 출입구" && photo.subject !== "출입구") return;
  const matches = photo.file.matchAll(/(\d+(?:-\d+)?)\s*번\s*(?:출입구|출구|입구)|\bExit\s+(\d+(?:-\d+)?)\b/gi);
  const refs = new Set(Array.from(matches, match => match[1] ?? match[2]));
  if (refs.size !== 1) return;
  return entranceForStations(photo.stations,[...refs][0]);
}

export function entranceForStations(stations: readonly string[], ref: string): PhotoEntrance | undefined {
  const candidates = new Map<string, PhotoEntrance>();
  for (const id of stations) for (const facility of stationFacilities(id)) {
    const {geometry, properties} = facility;
    if (properties.kind !== "entrance" || geometry.type !== "Point" || properties.ref !== ref) continue;
    // 같은 환승단지에서 번호가 겹치는 다른 노선의 출구는 후보에 넣지 않는다.
    if (!facilityStationIds(facility).includes(id)) continue;
    const [lon,lat] = geometry.coordinates;
    candidates.set(properties.osm, {ref, osm:properties.osm, point:[lon,lat]});
  }
  if (candidates.size === 1) return candidates.values().next().value;
}
