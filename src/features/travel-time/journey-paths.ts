import type { AccessMode } from "./travel-access";
import { streetKey, type StreetMode, type StreetPaths, type StreetRequest } from "./street-data";
import type { TravelRoute } from "./travel-route";
import type { Coordinate } from "./travel-time-data";
import { busColor } from "./bus-ride-display";
import type { MapTheme } from "../../app/seoul-daylight";
import type { TravelNetwork } from "./travel-network";

export interface JourneyPart {
  mode: AccessMode | "rail";
  path: Coordinate[];
  type: "rail" | "bus" | "street" | "connector" | "approx";
  color?: string;
  street?: StreetRequest;
}

export function journeyParts(route: TravelRoute | null, network: TravelNetwork, theme: MapTheme): JourneyPart[] {
  const parts: JourneyPart[] = [];
  function addStreet(mode: AccessMode, from: Coordinate, to: Coordinate) {
    if (from[0] === to[0] && from[1] === to[1]) return;
    const streetMode = (mode === "ddareungi" ? "bike" : mode) as StreetMode;
    parts.push({mode, type:"street", path:[from,to], street:{mode:streetMode,from,to,key:streetKey(streetMode,from,to)}});
  }
  for (const leg of route?.legs ?? []) {
    if (leg.kind === "ride") {
      parts.push({mode:"rail",type:"rail",path:leg.path,color:network.services.get(leg.service)?.color});
    } else if (leg.kind === "access") {
      if (leg.mode === "bus") {
        let at=leg.from;
        for (const ride of leg.bus) {
          addStreet("walk",at,ride.board.coordinate);
          parts.push({mode:"bus",type:ride.shape==="line" ? "bus" : "approx",path:ride.path,color:busColor(ride)[theme]});
          at=ride.alight.coordinate;
        }
        addStreet("walk",at,leg.to);
      } else if (leg.mode === "ddareungi") {
        const [from,rent,drop,to]=leg.path;
        addStreet("walk",from,rent); addStreet("ddareungi",rent,drop); addStreet("walk",drop,to);
      } else addStreet(leg.mode,leg.from,leg.to);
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
    result.push({mode:part.mode,type:"connector",path:[from,first]});
    if (street.length>1) result.push({...part,path:street});
    result.push({mode:part.mode,type:"connector",path:[last,to]});
  }
  return result;
}
