import raw from "./data/station-sites-2026.json?raw";
import { JAYANG_ANCHOR, JAYANG_BEARING, JAYANG_ID, JAYANG_PHOTO_ID } from "./jayang-exterior";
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
