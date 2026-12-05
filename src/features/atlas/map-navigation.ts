import type { Map as LibreMap } from "maplibre-gl";
import { initialCapitalSelection, operatingLineById, stationById } from "../subway/capital-network";
import { SUBWAY_LINES } from "../subway/subway-constants";
import type { AtlasSelection } from "./map-search";
import { readTravelUrl } from "../travel-time/travel-url";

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
  for (const key of ["station", "line", "view", "district", "rail", "travel", "od", "timeline", "center", "zoom"]) url.searchParams.delete(key);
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
  let camera: MapCamera | undefined;
  const pair = params.get("center")?.split(",");
  const zoom = Number(params.get("zoom"));
  if (!selection && pair?.length === 2 && pair.every(v=>v.trim()!=="") && params.has("zoom") && zoom >= 1 && zoom <= 22) {
    const [lng,lat] = pair.map(Number);
    if (Math.abs(lng) <= 180 && Math.abs(lat) < 85) camera={center:[lng,lat],zoom,bearing:0,pitch:0,elevation:0};
  }
  const boarding=selection?.kind==="station" && params.get("view")==="platform";
  return {selection,reference:boarding?"boarding":"",closeup:boarding,camera};
}

// 역·노선을 고른 화면에서는 소요시간 패널을 열지 않는다. 공유 링크의 travel/od가 남아 있어도 선택이 우선이다.
export function travelEntry(search:string) {
  return !mapEntry(search).selection && readTravelUrl(search).active;
}
