import type { Map as LibreMap } from "maplibre-gl";
import { initialCapitalSelection, operatingLineById, stationById } from "../subway/capital-network";
import { SUBWAY_LINES } from "../subway/subway-constants";
import type { AtlasSelection } from "./map-search";

export function focusedOperatingLine(selection: AtlasSelection | null) {
  if (selection?.kind === "operating") return operatingLineById.get(selection.id);
  if (selection?.kind === "station") {
    const station = stationById.get(selection.id);
    return station && operatingLineById.get(station.line);
  }
}

export function mapTrainLines(focusedLineId?: string) {
  return focusedLineId ? SUBWAY_LINES.filter(line => String(line) === focusedLineId) : SUBWAY_LINES;
}

export function selectionUrl(href: string, selection: AtlasSelection | null, boarding = false) {
  const url = new URL(href);
  for (const key of ["station", "line", "view", "district", "rail", "travel", "od"]) url.searchParams.delete(key);
  if (selection) url.searchParams.set(selection.kind === "operating" ? "line" : selection.kind, selection.id);
  if (boarding) url.searchParams.set("view", "platform");
  return url;
}

export type MapCamera={center:[number,number];zoom:number;bearing:number;pitch:number;elevation:number};
export function readMapCamera(map:LibreMap|undefined):MapCamera|undefined {
  if(!map) return;
  return {center:map.getCenter().toArray() as [number,number],zoom:map.getZoom(),bearing:map.getBearing(),
    pitch:map.getPitch(),elevation:map.getCenterElevation()};
}
export function mapEntry(search:string) {
  const params=new URLSearchParams(search),capital=initialCapitalSelection(search);
  let selection:AtlasSelection|null=null;
  if(capital.station) selection={kind:"station",id:capital.station};
  else if(capital.line) selection={kind:"operating",id:capital.line};
  else if(params.get("district")) selection={kind:"district",id:params.get("district")!};
  else if(params.get("rail")) selection={kind:"rail",id:params.get("rail")!};
  const boarding=selection?.kind==="station" && params.get("view")==="platform";
  return {selection,reference:boarding?"boarding":"",closeup:boarding,camera:undefined as MapCamera|undefined};
}
