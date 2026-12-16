import type { AccessMode } from "./travel-access";
import { streetKey, type StreetMode, type StreetPaths, type StreetRequest } from "./street-data";
import type { TravelRoute } from "./travel-route";
import type { Coordinate } from "./travel-time-data";
import { busColor } from "./bus-ride-display";
import type { MapTheme } from "../../app/seoul-daylight";
import type { TravelNetwork } from "./travel-network";

export interface JourneyPart {
  legIndex: number;
  mode: AccessMode | "rail";
  path: Coordinate[];
  type: "rail" | "bus" | "street" | "connector" | "approx";
  color?: string;
  street?: StreetRequest;
}

export function journeyParts(route: TravelRoute | null, network: TravelNetwork, theme: MapTheme): JourneyPart[] {
  const parts: JourneyPart[] = [];
  function addStreet(legIndex: number, mode: AccessMode, from: Coordinate, to: Coordinate) {
    if (from[0] === to[0] && from[1] === to[1]) return;
    const streetMode = (mode === "ddareungi" ? "bike" : mode) as StreetMode;
    parts.push({legIndex, mode, type:"street", path:[from,to], street:{mode:streetMode,from,to,key:streetKey(streetMode,from,to)}});
  }
  for (const [legIndex, leg] of (route?.legs ?? []).entries()) {
    if (leg.kind === "ride") {
      parts.push({legIndex, mode:"rail",type:"rail",path:leg.path,color:network.services.get(leg.service)?.color});
    } else if (leg.kind === "access") {
      if (leg.mode === "bus") {
        let at=leg.from;
        for (const ride of leg.bus) {
          addStreet(legIndex,"walk",at,ride.board.coordinate);
          parts.push({legIndex, mode:"bus",type:ride.shape==="line" ? "bus" : "approx",path:ride.path,color:busColor(ride)[theme]});
          at=ride.alight.coordinate;
        }
        addStreet(legIndex,"walk",at,leg.to);
      } else if (leg.mode === "ddareungi") {
        const [from,rent,drop,to]=leg.path;
        addStreet(legIndex,"walk",from,rent); addStreet(legIndex,"ddareungi",rent,drop); addStreet(legIndex,"walk",drop,to);
      } else addStreet(legIndex,leg.mode,leg.from,leg.to);
    }
  }
  return parts;
}

export function resolvedParts(parts: JourneyPart[], paths: StreetPaths) {
  const result: JourneyPart[] = [];
  for (const part of parts) {
    if (!part.street) { result.push(part); continue; }
    const {key,from,to} = part.street;
    const street = paths[key];
    if (!street?.length) continue;
    const first = street[0], last = street[street.length-1];
    result.push({legIndex:part.legIndex, mode:part.mode,type:"connector",path:[from,first]});
    if (street.length>1) result.push({...part,path:street});
    result.push({legIndex:part.legIndex, mode:part.mode,type:"connector",path:[last,to]});
  }
  return result;
}

export interface LegFocusTarget {
  bounds: [Coordinate, Coordinate];
  center?: Coordinate;
  zoom?: number;
}

function pointsBounds(points: Coordinate[]): [Coordinate, Coordinate] | null {
  if (!points.length) return null;
  const lons = points.map(point => point[0]);
  const lats = points.map(point => point[1]);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
}

export function legFocusTarget(
  route: TravelRoute | null,
  legIndex: number | null,
  parts: JourneyPart[],
  streets: StreetPaths,
  network: TravelNetwork,
): LegFocusTarget | null {
  if (legIndex === null || !route || legIndex < 0 || legIndex >= route.legs.length) return null;
  const leg = route.legs[legIndex];
  if (leg.kind === "transfer") {
    const platformPoints = [
      network.platforms.get(leg.fromPlatform)?.coordinate,
      network.platforms.get(leg.toPlatform)?.coordinate,
    ].filter((point): point is Coordinate => Boolean(point));
    const points = platformPoints.length
      ? platformPoints
      : [network.complexes.get(leg.at)?.coordinate].filter((point): point is Coordinate => Boolean(point));
    const bounds = pointsBounds(points);
    if (!bounds) return null;
    return {
      bounds,
      center: [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2],
      zoom: 15.2,
    };
  }
  const points = resolvedParts(parts, streets)
    .filter(part => part.legIndex === legIndex)
    .flatMap(part => part.path);
  if (leg.kind === "ride") {
    const fromCoordinate = network.platforms.get(leg.fromPlatform)?.coordinate;
    const toCoordinate = network.platforms.get(leg.toPlatform)?.coordinate;
    if (fromCoordinate) points.push(fromCoordinate);
    if (toCoordinate) points.push(toCoordinate);
  }
  if (!points.length) points.push(...leg.path);
  const bounds = pointsBounds(points);
  return bounds ? { bounds } : null;
}
