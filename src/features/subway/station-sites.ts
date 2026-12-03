import raw from "./data/station-sites-2026.json?raw";
import { JAYANG_ANCHOR, JAYANG_BEARING, JAYANG_ID, JAYANG_PHOTO_ID, jayangCamera } from "./jayang-exterior";
import type { SubwayCoordinate } from "./osm-subway-network";

export interface StationSite {
  key:string; page:number; stations:string[]; file:string; anchor:SubwayCoordinate; bearing:number;
  bounds:[number,number,number,number]; focus:SubwayCoordinate; localFocus:[number,number,number];
  span:number; kind:"arc"|"building"|"elevated"|"portal"|"viaduct"|"pavilion"|"canopy"|"facade"; way?:number; source?:string;
  referencePages?:number[]; label:string; height:number; occupancy:number;
  photoViews?:Record<string,{target:[number,number,number];direction:[number,number,number];span:number} | undefined>;
}
const generated: StationSite[] = JSON.parse(raw);
export const stationSites: StationSite[] = [...generated, {
  key:"jayang",page:JAYANG_PHOTO_ID,stations:[JAYANG_ID],file:"jayang-exterior.glb",anchor:JAYANG_ANCHOR,bearing:JAYANG_BEARING,
  bounds:[127.0662686,37.5308052,127.0671917,37.5323014],focus:[127.06665,37.531],localFocus:[-56,10,10],
  span:39,kind:"viaduct",way:946455007,label:"2번 출구",height:18.14,occupancy:0.33,
}];
export const siteForPhoto = new Map(stationSites.flatMap(site=>(site.referencePages ?? [site.page]).map(page=>[page,site] as const)));
export const siteForStation = new Map(stationSites.flatMap(s=>s.stations.map(id=>[id,s] as const)));
export function siteCamera(s: StationSite, close: boolean, mobile: boolean) {
  if (s.key==="jayang") return jayangCamera(close,mobile);
  const width = (s.bounds[2]-s.bounds[0])*88300, length=(s.bounds[3]-s.bounds[1])*111200;
  const zoom = close ? (s.kind==="portal" && s.span<9 ? 20.8 : (s.key==="eungbong" || s.key==="bucheon") ? 20.45 : s.kind==="arc" ? 19.2 : 19.6) : Math.min(19.6,18.2-Math.log2(Math.max(25,Math.hypot(width,length))/145));
  return { center:close ? s.focus : s.anchor, zoom:zoom-(mobile?0.75:0),bearing:(s.bearing-77+540)%360-180,pitch:close?64:54 };
}
