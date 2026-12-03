import data from "./data/line-1-sections.json";
import { SEOUL_SUBWAY_OSM_NETWORK, type SubwayCoordinate } from "./osm-subway-network";
import { calculateCoordinateDistanceMeters } from "./subway-route-sampler";
import { splitLine1Path, type Line1SectionId } from "./line-1-track-sections";
import { getSubwayTripJourney, type TimetableTrip } from "./subway-timetable";

export {
  LINE_1_SECTIONS, LINE_1_OPERATOR_COLORS, getLine1SectionLabel, getLine1SectionColor,
  line1StationName, getLine1StationOperator, splitLine1Path,
} from "./line-1-track-sections";

const edgeKey = (a: SubwayCoordinate, b: SubwayCoordinate) =>
  a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? `${a}/${b}` : `${b}/${a}`;
const sectionByEdge = new Map<string, Line1SectionId>();
const route = SEOUL_SUBWAY_OSM_NETWORK.routes.find(({ lineNumber }) => lineNumber === 1);
route?.pathSegments.forEach((path, index) => {
  for (const part of splitLine1Path(path, index)) {
    for (let i = 1; i < part.path.length; i++) {
      sectionByEdge.set(edgeKey(part.path[i - 1], part.path[i]), part.section);
    }
  }
});

const trackSections = new WeakMap<SubwayCoordinate[], { end: number; section: Line1SectionId }[]>();

export function getLine1TrackSection(path: SubwayCoordinate[], distance: number): Line1SectionId {
  let ranges = trackSections.get(path);
  if (!ranges) {
    let end = 0;
    ranges = [];
    for (let i = 1; i < path.length; i++) {
      end += calculateCoordinateDistanceMeters(path[i - 1], path[i]);
      const section = sectionByEdge.get(edgeKey(path[i - 1], path[i])) ?? "unknown";
      const last = ranges.at(-1);
      if (last?.section === section) last.end = end;
      else ranges.push({ end, section });
    }
    trackSections.set(path, ranges);
  }
  return (ranges.find(range => distance < range.end) ?? ranges.at(-1))?.section ?? "unknown";
}

export type Line1Service = "급행" | "완행";

const serviceByPattern = new Map<number, Line1Service>([
  ...data.patternServices.local.map(pattern => [pattern, "완행"] as const),
  ...data.patternServices.express.map(pattern => [pattern, "급행"] as const),
]);

export function classifyLine1Service(pattern: number) {
  return serviceByPattern.get(pattern);
}

export function formatLine1Headsign(destination: string, service?: Line1Service) {
  return service ? `${destination}행 · ${service}` : `${destination}행`;
}

export function getLine1TripPresentation(trip: TimetableTrip) {
  const journey = getSubwayTripJourney(trip);
  const service = classifyLine1Service(trip[3]);
  return { ...journey, service, headsign: formatLine1Headsign(journey.destination, service) };
}

export const line1LegStations: Readonly<Partial<Record<number, readonly (string | null)[]>>> =
  data.legStations;
