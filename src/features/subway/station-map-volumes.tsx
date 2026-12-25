import { lazy, Suspense, useContext, useEffect, useMemo, useState } from "react";
import { CinematicSources } from "../cinematic/model-sources";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import { facilityStationIds, visibleFacilities } from "./station-facilities";
import { mapStationsIn, solidsForStation, stationBearing, STATION_DETAIL_ZOOM, STATION_VOLUME_ZOOM, type StationSolids } from "./station-map-geometry";
import { BOARDING_VIEW, boardingFor, placementsFor, type StationPlacement } from "./station-map-placements";
import { stationMapLevel } from "./station-map-level";
import type { CapitalStation } from "./capital-network";
import type { MapTheme } from "../../app/seoul-daylight";
import { GROUND_SOLID_ZOOM, useGroundState } from "../ground-spike/ground-state";
import { reseatSolid, sunkStations, surfaceFacilities, surfacePlacements, surfaceSolid } from "../ground-spike/ground-stations";

const Assets=lazy(()=>import("./station-map-assets"));
const CinematicSurfaces=lazy(()=>import("../cinematic/station-surfaces"));
const Line2Viaduct=lazy(()=>import("./line-2-viaduct-layer"));
const emptyStations:CapitalStation[]=[];
const emptyItems:StationPlacement[]=[];
const emptyVolume:StationSolids={type:"FeatureCollection",features:[]};
const noStations:ReadonlySet<string>=new Set();
const initial={stations:emptyStations,detail:false,grounded:false,signature:""};
export type VisibleFacilities=ReturnType<typeof visibleFacilities>;

export default function StationMapVolumes({theme,selected,reference,closeup,onFacilities,onPhase}:{
  theme:MapTheme;selected?:string;reference?:string;closeup:boolean;onFacilities:(f:VisibleFacilities|null)=>void;onPhase:(phase:string)=>void;
}) {
  const {current:ref}=useMap();
  const sources=useContext(CinematicSources);
  const [view,setView]=useState(initial);
  useEffect(()=>{
    const map=ref?.getMap();
    if(!map) return;
    let timer:ReturnType<typeof setTimeout>|undefined;
    function update(){
      if(timer!==undefined) clearTimeout(timer);
      timer=undefined;
      const zoom=map!.getZoom();
      if(zoom<STATION_VOLUME_ZOOM){setView(initial);return;}
      const b=map!.getBounds(),c=map!.getCenter();
      const pad=.004;
      const stations=mapStationsIn([b.getWest()-pad,b.getSouth()-pad,b.getEast()+pad,b.getNorth()+pad]);
      const distance=(s:CapitalStation)=>(s.latitude-c.lat)**2+((s.longitude-c.lng)*.8)**2;
      stations.sort((first,second)=>distance(first)-distance(second));
      const detail=zoom>=STATION_DETAIL_ZOOM,grounded=zoom>=GROUND_SOLID_ZOOM;
      const signature=Number(detail)+":"+Number(grounded)+":"+stations.map(s=>s.id).join("|");
      setView(old=>old.signature===signature?old:{stations,detail,grounded,signature});
    }
    const queue=()=>{timer??=setTimeout(update,140);};
    map.on("move",queue);map.on("moveend",update);update();
    return ()=>{map.off("move",queue);map.off("moveend",update);clearTimeout(timer);};
  },[ref]);
  // 바닥 재질 시험(?ground=1)이 실제 지면처럼 깐 구역. 없으면 null이라 아래의 바닥 분기는 모두 기존 화면 그대로다.
  const groundState=useGroundState();
  const ground=view.grounded ? groundState : null;
  // 바닥 위에서는 지표에 펼친 절개 모형을 내릴 지하 역. 아래 세 계산이 이 참조에 의존한다.
  const sunk=useMemo(()=>ground ? sunkStations(ground,view.stations) : noStations,[ground,view.stations]);
  // 아래 계산들이 이 참조에 의존한다.
  const facilities=useMemo(()=>visibleFacilities(view.stations),[view.stations]);
  // onFacilities effect가 이 참조에 의존한다. 바닥 위에서는 지하 승강장 면을 빼고 출입구를 다시 놓인 자리로 옮긴다.
  const surface=useMemo(()=>ground ? surfaceFacilities(facilities,sunk,ground) : facilities,[facilities,sunk,ground]);
  useEffect(()=>{onFacilities(view.detail?surface:null);return ()=>onFacilities(null);},[surface,view.detail,onFacilities]);
  // 역 배치 계산이 크고, 모델 로더(Assets)가 이 참조로 다시 불러올지 정한다.
  const items=useMemo(()=>{
    if(!view.detail) return emptyItems;
    const wanted=new Map<string,StationPlacement>();
    const sorted=selected ? [...view.stations].sort((a,b)=>Number(b.id===selected)-Number(a.id===selected)) : view.stations;
    for(const station of sorted) {
      const list=ground ? surfacePlacements(placementsFor(station),sunk.has(station.id),ground) : placementsFor(station);
      if(station.id===selected && !closeup && !/^[1-8]$/.test(station.line) && !sunk.has(station.id)) {
        const berth=boardingFor(station);
        const key="arrival:"+station.id;
        wanted.set(key,{...berth,key,previewTrain:true});
      }
      const picked=station.id===selected ? (reference===BOARDING_VIEW ? boardingFor(station) : list.find(i=>i.key===reference)) : undefined;
      const parts=new Set<string>();
      for(const item of picked ? [picked,...list] : list) {
        const part=item.exitId ?? (item.buildingWay ? "building" : item.fixed ? item.key : "interior");
        if(parts.has(part)) continue;
        parts.add(part);
        if(!wanted.has(item.key)) wanted.set(item.key,item);
        if(wanted.size===8) return [...wanted.values()];
      }
    }
    return [...wanted.values()];
  },[view,selected,reference,closeup,ground,sunk]);
  const [loaded,setLoaded]=useState<string[]>([]);
  // 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const data=useMemo(()=>{
    if(!view.stations.length) return emptyVolume;
    const hidden=new Set(items.filter(i=>loaded.includes(i.key)&&i.buildingWay).map(i=>"building:way/"+i.buildingWay));
    const focus=items.find(i=>i.station===selected && (!reference || i.key===reference || (reference===BOARDING_VIEW && i.boarding)));
    const groundExit = closeup && focus?.exitId && loaded.includes(focus.key) && !stationMapLevel(focus.station).elevated;
    const hiddenExits=new Set(items.filter(i=>loaded.includes(i.key)).map(i=>i.exitId));
    const seen=new Set<string>();
    const owners=new Map<string,string>();
    const origins=new Map(ground ? facilities.features.flatMap(f=>f.geometry.type==="Point" ? [[f.properties.osm,f.geometry.coordinates] as const] : []) : []);
    const features=view.stations.flatMap(station=>{const lowered=sunk.has(station.id),kept=solidsForStation(station,view.detail).filter(f=>{
      const part=f.properties.part;
      if(hidden.has(part)) return false;
      const facility=f.properties.facility;
      // 바닥이 깔린 곳의 지하 역은 지표에 실제로 있는 출입구·캐노피·역사 건물만 남긴다.
      if(lowered && !surfaceSolid(f)) return false;
      // 지표에 펼친 대표 단면이 촬영된 실제 출구의 유리문과 문턱을 덮지 않게 한다.
      if (groundExit && station.id===selected && !facility && !part.includes(":")) return false;
      if(facility) {
        if(hiddenExits.has(facility)) return false;
        const owner=owners.get(facility);
        if(owner && owner!==station.id) return false;
        owners.set(facility,station.id);
      }
      if(closeup && focus && loaded.includes(focus.key) && selected===station.id && !focus.fixed &&
          !facility && part!=="platform" && !part.startsWith("platform:") && !["foundation","track-deck","viaduct-pier","viaduct-foot","pier-cap"].includes(part)) return false;
      if(!part.includes(":")) return true;
      if(seen.has(part)) return false;
      seen.add(part);return true;
    });
      if(!ground) return kept;
      // 차도에 걸쳐 있던 출입구는 바닥이 정한 보도 자리로 옮긴다.
      const bearing=stationBearing(station);
      return kept.map(f=>{
        const seat=f.properties.facility ? ground.entrances.get(f.properties.facility) : undefined;
        const from=seat && origins.get(f.properties.facility!);
        return seat && from ? reseatSolid(f,[from[0],from[1]],seat,bearing) : f;
      });
    });
    return {type:"FeatureCollection" as const,features};
  },[view,loaded,items,selected,reference,closeup,ground,sunk,facilities]);
  // 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const exits=useMemo(()=>({type:"FeatureCollection" as const,features:surface.features.filter(f=>f.properties.kind==="entrance" && f.geometry.type==="Point").map(f=>({
    ...f,properties:{ref:f.properties.ref,station:facilityStationIds(f)[0]}
  }))}),[surface]);
  return <>
    <Source id="station-map-volumes" type="geojson" data={data} tolerance={.03} maxzoom={19}
      attribution='<a href="/station-models/credits.txt" target="_blank">역사 모형</a> · <a href="/station-surfaces-2026/credits.txt" target="_blank">촬영 재질</a> · <a href="/rolling-stock/credits.txt" target="_blank">차량</a>'>
      <Layer id="station-map-solids" type="fill-extrusion" minzoom={STATION_VOLUME_ZOOM}
        paint={{"fill-extrusion-height":["get","top"],"fill-extrusion-base":["get","base"],
          "fill-extrusion-color":["get","color"],"fill-extrusion-opacity":sources && view.detail ? 0 : 1,"fill-extrusion-vertical-gradient":true}}/>
    </Source>
    <Source id="station-map-exits" type="geojson" data={exits}>
      <Layer id="station-map-exit-labels" type="symbol" minzoom={16} layout={{"text-field":["concat",["get","ref"],"번"],
        "text-font":["Noto Sans Regular"],"text-size":12,"text-offset":[0,-1],"text-allow-overlap":false}}
        filter={["!=",["get","ref"],""]} paint={theme==="dark" ? {"text-color":"#ffe6ae","text-halo-color":"#29291f","text-halo-width":1.7}
          : {"text-color":"#6b4300","text-halo-color":"#fffaeb","text-halo-width":1.7}}/>
    </Source>
    {sources && view.detail && <Suspense fallback={null}><CinematicSurfaces data={data}/></Suspense>}
    {view.detail && <Suspense fallback={null}><Line2Viaduct/></Suspense>}
    {items.length>0 && <Suspense fallback={null}><Assets items={items} onLoaded={setLoaded} onPhase={onPhase}/></Suspense>}
  </>;
}
