import type { CapitalStation } from "./capital-network";
import { photosForStation, photoSource, type StationPhoto } from "./station-photographs";
import { siteForPhoto, siteForStation } from "./station-sites";
import { observationsByStation } from "./station-field-observations";
import { entranceForPhoto, entranceForStations } from "../atlas/station-photo-entrance";
import { solidsForStation, stationBearing,stationById } from "./station-map-geometry";
import { stationMapLevel } from "./station-map-level";
import { platformSides, schematicPlatformSize } from "./station-platform-span";
import { publicMetrics } from "./station-public-metrics";
import { schematicAxisFor, schematicCurveFrame, schematicCurvePoint } from "./station-schematic-axis";

export interface StationPlacement {
  key:string; station:string; anchor:[number,number]; rotation:number; base:number;
  label:string; source:string; file?:string; photo?:StationPhoto; exitId?:string;
  photoCredit?:string;
  buildingWay?:number; replacesCanopy?:boolean; fixed:boolean;
  focus?:[number,number,number]; direction?:[number,number,number]; span?:number;
  boarding?:boolean;
  previewTrain?:boolean;
  noseDistance?:number;
}

const cache=new Map<string,StationPlacement[]>();
export const BOARDING_VIEW="boarding";
const boardingCache=new Map<string,StationPlacement>();
type Point = [number, number];

export function boardingFor(s:CapitalStation):StationPlacement {
  const existing=boardingCache.get(s.id);
  if(existing) return existing;
  const bearing=stationBearing(s),a=bearing*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
  const east=111320*Math.cos(s.latitude*Math.PI/180),level=stationMapLevel(s.id);
  const length = schematicPlatformSize(s, publicMetrics.stations[s.id]?.platformArea).length;
  // 근접 카메라는 선두 뒤 1개 출입문을 본다. 렌더러가 실제 차체 끝과 출입문 사이 거리를 읽어 맞춘다.
  let noseDistance = 12, x = length / 2 - noseDistance, z = 1.50, flip = false, nearest = Infinity;
  const curve = schematicAxisFor(s.id)?.points;
  let curvedAnchor: Point | undefined, curvedRotation: number | undefined;
  if (curve) {
    const end = schematicCurveFrame(curve, length / 2);
    const door = schematicCurveFrame(curve, x);
    curvedAnchor = schematicCurvePoint(s, door, z);
    const tip = schematicCurvePoint(s, end);
    noseDistance = (tip[0]-curvedAnchor[0])*east*Math.sin(end.heading) + (tip[1]-curvedAnchor[1])*111320*Math.cos(end.heading);
    curvedRotation = 90 - end.heading * 180 / Math.PI;
  } else for (const feature of solidsForStation(s, false)) {
    const { part } = feature.properties;
    if (part !== "platform" && !part.startsWith("platform:")) continue;
    const ring = feature.geometry.coordinates[0].map(([lon, lat]): Point => {
      const dx = (lon - s.longitude) * east, dy = (lat - s.latitude) * 111320;
      return [dx * sin + dy * cos, dx * cos - dy * sin];
    });
    const xs = ring.map(p => p[0]), min = Math.min(...xs), max = Math.max(...xs);
    const sides = platformSides(ring, (min + max) / 2);
    if (sides.length < 2) continue;
    const lo = sides[0], hi = sides[sides.length - 1];
    const distance = Math.hypot(Math.min(Math.abs(lo), Math.abs(hi)), Math.max(0, min, -max));
    if (distance >= nearest) continue;
    nearest = distance;
    flip = Math.abs(hi) < Math.abs(lo);
    noseDistance = Math.min(12, (max - min) / 2);
    x = flip ? min + noseDistance : max - noseDistance;
    const edges = platformSides(ring, x);
    z = flip ? (edges.at(-1) ?? hi) : (edges[0] ?? lo);
  }
  const placement:StationPlacement={key:BOARDING_VIEW+":"+s.id,station:s.id,boarding:true,
    anchor:curvedAnchor ?? [s.longitude+(sin*x+cos*z)/east,s.latitude+(cos*x-sin*z)/111320],
    rotation:curvedRotation ?? (90-bearing+(flip?180:0)),base:level.top+.055,label:"승차 장면",source:s.sourceUrl,
    fixed:false,noseDistance,focus:[/^[1-8]$/.test(s.line)?0:noseDistance-8.5,1.28,-.05],direction:[.44,.25,1],span:9.6};
  boardingCache.set(s.id,placement);return placement;
}
export function placementsFor(s:CapitalStation) {
  const cached=cache.get(s.id);
  if(cached) return cached;
  const items:StationPlacement[]=[];
  const site=siteForStation.get(s.id);
  const anchor:[number,number]=[s.longitude,s.latitude];
  const deck=stationMapLevel(s.id).top+.025;
  const photos=photosForStation(s.id);
  if(site) {
    const photo=photos.find(p=>p.page===site.page);
    items.push({key:site.key,station:s.id,anchor:site.anchor,rotation:90-site.bearing,base:0,
      label:site.label,source:photo?photoSource(photo):s.sourceUrl,file:site.file,
      photoCredit:photo && photo.author+" · "+photo.taken,
      exitId:site.source,buildingWay:["viaduct","building","elevated"].includes(site.kind)?site.way:undefined,fixed:true,
      focus:site.localFocus,span:site.span,direction:[.95,.44,.91]});
  }
  for (const observed of observationsByStation.get(s.id) ?? []) {
    const ids=[observed.station,...observed.sharedStations??[]];
    const exit=observed.exit ? entranceForStations(ids,observed.exit) : undefined;
    let origin=exit?.point ?? anchor, rotation=-stationBearing(stationById.get(observed.station)??s);
    if (exit && observed.frontage) {
      // GLB의 로컬 +Z가 광장 방향이다. 건물 경계의 출구 점에 모형 뒷벽을 맞춘다.
      const {outwardBearing,originToWall}=observed.frontage, bearing=outwardBearing*Math.PI/180;
      rotation=180-outwardBearing;
      origin=[exit.point[0]+originToWall*Math.sin(bearing)/(111320*Math.cos(exit.point[1]*Math.PI/180)),
        exit.point[1]+originToWall*Math.cos(bearing)/111320];
    }
    items.push({key:observed.key,station:s.id,anchor:origin,rotation,
      base:exit ? .05 : deck,label:observed.label,source:observed.source,file:observed.file,exitId:exit?.osm,fixed:!!exit,
      replacesCanopy:observed.frontage?.replacesCanopy,
      photoCredit:observed.author+" · "+observed.dated,
      focus:observed.localFocus,span:observed.span,direction:observed.direction});
  }
  for(const photo of photos) {
    if(siteForPhoto.has(photo.page)) continue;
    const exit=entranceForPhoto(photo);
    items.push({key:"photo-"+photo.page,station:s.id,anchor:exit?.point ?? anchor,rotation:-stationBearing(s),
      base:exit ? .05 : deck,label:photo.view ?? photo.subject,source:photoSource(photo),photo,exitId:exit?.osm,fixed:!!exit,
      photoCredit:photo.author+" · "+photo.taken});
  }
  cache.set(s.id,items);
  return items;
}
