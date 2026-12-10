import { lazy, Suspense, useEffect, type CSSProperties } from "react";
import { useMap } from "react-map-gl/maplibre";
import { LngLat } from "maplibre-gl";
import { capitalBounds, operatingLineById, stationBounds } from "../subway/capital-network";
import { stationById, stationBearing } from "../subway/station-map-geometry";
import { BOARDING_VIEW, boardingFor, placementsFor } from "../subway/station-map-placements";
import { stationMapLevel, nineLayouts } from "../subway/station-map-level";
import { stationArea } from "../subway/station-area";
import type { MapCamera } from "./map-navigation";
import { platformLevelText } from "../subway/station-public-metrics";
import { STRUCTURES } from "../subway/station-facilities";
import { guideStations } from "../subway/station-photographs";
import { railBounds, railProjects } from "./atlas-data";
import type { AtlasSelection } from "./map-search";
import { interchangeTargets } from "./line-interchanges";

import type { InspectionRequest } from "../subway/xray/xray-state";
const StationDepth = lazy(() => import("../subway/xray/depth-reading"));

export default function StationMapFocus({selection,reference,closeup,restore,change,onClose,onSelect,phase,inspect}:{
  inspect?: (request: InspectionRequest) => void;
  selection:AtlasSelection|null;reference:string;closeup:boolean;restore?:MapCamera;phase:string;
  change:(key:string,close:boolean)=>void;onClose:()=>void;onSelect?:(selection:AtlasSelection)=>void;
}) {
  const {current:ref}=useMap();
  const station=selection?.kind==="station" ? stationById.get(selection.id) : undefined;
  const line=selection?.kind==="operating" ? operatingLineById.get(selection.id) : undefined;
  const selectedLine = station ? operatingLineById.get(station.line) : line;
  const lineOverview = Boolean(station && reference === "route");
  const project=selection?.kind==="rail" ? railProjects.find(r=>r.id===selection.id) : undefined;
  const options=station ? placementsFor(station) : [];
  const boarding=!!station && reference===BOARDING_VIEW;
  const part=boarding ? boardingFor(station!) : options.find(v=>v.key===reference) ?? options[0];
  useEffect(()=>{
    const map=ref?.getMap();
    if(!map) return;
    if(restore){map.jumpTo(restore);return;}
    if(station && !lineOverview) {
      const mobile=map.getCanvas().clientWidth<600;
      if(closeup && part) {
        const [x,y,z]=part.focus ?? [0,1.6,0];
        const [dx,dy,dz]=part.direction ?? [.35,.17,1];
        const rot=part.rotation*Math.PI/180;
        const east=111320*Math.cos(part.anchor[1]*Math.PI/180);
        const geo=(x:number,z:number):[number,number]=>[part.anchor[0]+(x*Math.cos(rot)+z*Math.sin(rot))/east,
          part.anchor[1]+(x*Math.sin(rot)-z*Math.cos(rot))/111320];
        const distance=(part.span ?? 8)*1.7/(Math.min(1,map.getCanvas().clientWidth/map.getCanvas().clientHeight));
        const length=Math.hypot(dx,dz)||1;
        const from=geo(x+dx/length*distance,z+dz/length*distance);
        const target=y+part.base;
        map.jumpTo(map.calculateCameraOptionsFromTo(LngLat.convert(from),target+Math.max(.38,dy/length)*distance,LngLat.convert(geo(x,z)),target));
      } else {
        const area=stationArea(station),box=area.bounds;
        const platforms=area.polygons.filter(f=>f.properties.kind==="platform");
        const points=(platforms.length?platforms:area.polygons).flatMap(f=>f.geometry.type==="Polygon"?f.geometry.coordinates[0]:[]);
        const center:[number,number]=points.length ? [
          (Math.min(...points.map(p=>p[0]))+Math.max(...points.map(p=>p[0])))/2,
          (Math.min(...points.map(p=>p[1]))+Math.max(...points.map(p=>p[1])))/2,
        ] : [station.longitude,station.latitude];
        const extent=Math.max((box[2]-box[0])*88400,(box[3]-box[1])*111320);
        const fit=Math.max(16.7,Math.min(18.9,18.95-Math.log2(Math.max(125,extent)/125)));
        map.jumpTo({center,elevation:Math.max(0,stationMapLevel(station.id).top*.64),zoom:fit-(mobile?.72:0),
          bearing:stationBearing(station)-62,pitch:61});
      }
    } else {
      const bounds=selectedLine ? stationBounds(selectedLine.stations) : project ? railBounds(project) : !selection ? capitalBounds : undefined;
      if(bounds) {
        const canvas = map.getCanvas();
        const inset = canvas.clientWidth < 600 ? 34 : 65;
        const padding = selectedLine ? {
          top: Math.min(60, canvas.clientHeight * 0.16), bottom: Math.min(lineOverview ? 130 : 95, canvas.clientHeight * 0.28),
          left: inset, right: inset,
        } : inset;
        map.jumpTo({elevation:0});
        map.fitBounds(bounds,{padding,bearing:0,pitch:0,maxZoom:16,duration:0});
      }
    }
  },[ref,selection,station,part,selectedLine,lineOverview,project,closeup,restore]);
  if(!selection) return null;
  const level=station && (STRUCTURES[station.id]?.floor || platformLevelText(station.id));
  const height=station&&stationMapLevel(station.id);
  const transfers = station ? interchangeTargets.get(station.id) : undefined;
  return <aside className="map-selection" aria-label="지도 선택">
    <div><strong className="map-selection-title">
      {station
        ? <><span>{station.name}</span>{selectedLine && <span className="line-badge" style={{"--line-color":selectedLine.color} as CSSProperties}>{station.lineLabel}</span>}</>
        : line
          ? <span className="line-badge" style={{"--line-color":line.color} as CSSProperties}>{line.label}</span>
          : project && <><span>{project.name}</span><span className="line-badge" data-kind="rail">장래 철도</span></>}
    </strong>
      <button type="button" aria-label="수도권 전체 지도" onClick={onClose}>×</button></div>
    {line && <small className="map-interchange-key">환승역</small>}
    {station && !lineOverview && <Suspense fallback={null}><StationDepth id={station.id}/></Suspense>}
    {transfers && !closeup && <div className="map-interchange-list" role="group" aria-label="환승 노선">
      <small className="map-interchange-label">환승</small>
      {transfers.map(target => <button key={target.stationId} type="button" className="line-badge line-badge-action"
        style={{"--line-color":target.color} as CSSProperties}
        title={`${target.name} · ${target.lineLabel}로 전환`}
        onClick={()=>onSelect?.({kind:"station",id:target.stationId})}>{target.lineLabel}</button>)}
    </div>}
    {station && !lineOverview && (boarding || (!closeup && !/^[1-8]$/.test(station.line))) && phase && <small aria-label="열차 예시 상태">열차 예시 · {phase}</small>}
    {station && !lineOverview && <small>{[level,height?.elevated && height.actual!=null ? "승강장 지상 "+height.actual.toFixed(2)+" m" : null,
      nineLayouts[station.id]?.layout,boarding ? "승객·열차는 승차 예시" : closeup && part ? (part.fixed?"출입구·외곽 기준":"역 중심에 배치한 관찰 구간") : "미측정 형상은 근사"].filter(Boolean).join(" · ")}</small>}
    {project && <small>{project.stage}</small>}
    {station && <div className="map-selection-actions"><button type="button" onClick={()=>change(boarding?"":BOARDING_VIEW,!boarding)}>{boarding?"지도로 돌아가기":"승강장 보기"}</button>
      {!closeup && inspect && /^[1-8]$/.test(station.line) && <button type="button" onClick={()=>inspect({mode:"nearby"})}>가까운 열차 추적</button>}
      {!closeup && inspect && <button type="button" onClick={()=>inspect({mode:"manual"})}>지하 엑스레이</button>}
      {!closeup && <button type="button" onClick={()=>change(lineOverview ? "" : "route",false)}>{lineOverview ? "선택역으로" : station.lineLabel+" 전체 보기"}</button>}</div>}
    {part && !boarding && !lineOverview && <div className="map-selection-actions">
      {options.length>1 && <select aria-label="지도에 표시할 관찰 자료" value={part.key} onChange={e=>change(e.target.value,true)}>
        {options.map(p=><option key={p.key} value={p.key}>{p.label}{p.photo ? " · "+p.photo.taken : ""}</option>)}</select>}
      <button type="button" onClick={()=>change(part.key,!closeup)}>{closeup?"역 전체":"관찰 구간 확대"}</button>
      <a href={part.source} target="_blank" rel="noreferrer" title={part.photoCredit}>{part.photoCredit?"사진 출처":"공간 출처"}</a>
    </div>}
    {part?.photoCredit && closeup && !boarding && <small>{part.photoCredit}</small>}
    {station && !boarding && !lineOverview && guideStations.has(station.id) && <a href={"/station-guides-2026/"+station.id+".webp"} target="_blank" rel="noreferrer">역 이용안내도</a>}
  </aside>;
}
