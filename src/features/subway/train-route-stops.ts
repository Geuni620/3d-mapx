import { line1LegStations } from "./line-1-sections";
import { SEOUL_SUBWAY_OSM_NETWORK } from "./osm-subway-network";
import { calculateCoordinateDistanceMeters } from "./subway-route-sampler";
import { getSubwayLegEnd, getSubwayTripJourney, getSubwayTripLegs, type TimetableTrip } from "./subway-timetable";
import type { ScheduledStop } from "./line-2-timetable";

function stationAtLegEnd(line: TimetableTrip[0], leg: number) {
  if (line === 1) return line1LegStations[leg]?.[1];
  const coordinate = getSubwayLegEnd(line, leg);
  if (!coordinate) return;
  // 같은 호선에서 끝점 가까이에 역 하나만 있을 때 이름을 붙인다. 환승역의 타 노선 역사는 제외한다.
  const nearby = SEOUL_SUBWAY_OSM_NETWORK.stations.filter(station => station.lineNumber === line &&
    calculateCoordinateDistanceMeters(coordinate, [station.longitude, station.latitude]) < 250);
  const names = new Set(nearby.map(station => station.name.split("(")[0]));
  return names.size === 1 ? nearby[0].name.split("(")[0] : undefined;
}

export function getTripRouteStops(trip: TimetableTrip, midnight: number): ScheduledStop[] {
  const { origin, destination } = getSubwayTripJourney(trip);
  let time = midnight + trip[1] * 1000;
  const stops: ScheduledStop[] = [{ station: origin, arrivalMs: null, departureMs: time }];
  const legs = getSubwayTripLegs(trip);
  legs.forEach(([leg, travel, dwell, passes], i) => {
    const arrivalMs = time + travel * 1000;
    time = arrivalMs + dwell * 1000;
    if (passes) return;
    const terminal = i === legs.length - 1;
    stops.push({ station: terminal ? destination : stationAtLegEnd(trip[0], leg) ?? "역명 미확인",
      arrivalMs, departureMs: terminal ? null : time });
  });
  return stops;
}
