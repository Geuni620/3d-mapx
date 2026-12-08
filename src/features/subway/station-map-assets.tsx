import { useContext, useEffect, useRef } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { CustomLayerInterface, FilterSpecification } from "maplibre-gl";
import { Camera, HemisphereLight, MathUtils, Matrix4, Scene, type Group, type WebGLRenderer } from "three";
import { acquireMapRenderer, renderWithMapRenderer } from "../../app/shared-map-renderer";
import { loadStationExterior } from "./jayang-exterior";
import type { StationPlacement } from "./station-map-placements";
import { publicEntrance } from "./station-public-metrics";
import { stationById } from "./station-map-geometry";
import { operatingLineById } from "./capital-network";
import { CinematicSources } from "../cinematic/model-sources";
import { stationSun } from "./station-sun";

type Model={group:Group;dispose:()=>void;animate?:(seconds:number)=>string};
const layerId="station-map-models";

/** 같은 지도 WebGL 컨텍스트에 하나의 렌더러만 연결한다. 떠난 모형과 늦게 끝난 요청은 즉시 해제한다. */
export default function StationMapAssets({items,onLoaded,onPhase}: {items:StationPlacement[];onLoaded:(keys:string[])=>void;onPhase:(phase:string)=>void}) {
  const {current:ref}=useMap();
  const sources=useContext(CinematicSources);
  const desired=useRef(items);
  const refresh=useRef<()=>void>(undefined);
  useEffect(()=>{desired.current=items;refresh.current?.();},[items]);
  useEffect(()=>{
    const map=ref?.getMap();
    if(!map) return;
    const scene=new Scene(),camera=new Camera(),frame=new Matrix4();
    if (!sources) scene.add(stationSun(),new HemisphereLight(0xf3f8fc,0xa2aaa0,1.65));
    const resident=new Map<string,Model>(),pending=new Set<string>(),failed=new Set<string>();
    const origin:[number,number]=[0,0];
    let active=true, renderer:WebGLRenderer|undefined, releaseRenderer:(()=>void)|undefined;
    let original:FilterSpecification|null=null,excluded="";
    let previousKeys="";
    let timer:ReturnType<typeof setTimeout>|undefined;
    let started=0;
    let previousPhase="";
    const reduceMotion=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const layer:CustomLayerInterface={
      id:layerId,type:"custom",renderingMode:"3d",
      onAdd(loadedMap,gl){
        if (sources) {sources.set(scene,frame);return;}
        const shared=acquireMapRenderer(loadedMap,gl);
        renderer=shared.renderer;
        releaseRenderer=shared.release;
      },
      render(gl,args){
        if(!resident.size) return;
        let phase="";
        for(const model of resident.values()) if(model.animate) {
          phase=model.animate(reduceMotion?11:(performance.now()-started)/1000);
        }
        if(phase!==previousPhase){previousPhase=phase;onPhase(phase);}
        frame.fromArray(map.transform.getMatrixForModel(origin,0));
        if (renderer) {
          camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix).multiply(frame);
          camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
          const activeRenderer=renderer;
          renderWithMapRenderer(activeRenderer,gl,()=>{
            activeRenderer.render(scene,camera);
          });
        }
        if(phase && !reduceMotion && !document.hidden && !timer) {
          timer=setTimeout(()=>{timer=undefined;if(active)map.triggerRepaint();},42);
        }
      },
      onRemove(){sources?.delete(scene);releaseRenderer?.();releaseRenderer=undefined;renderer=undefined;},
    };
    function place() {
      const c=map!.getCenter();
      origin[0]=c.lng;origin[1]=c.lat;
      if (sources) frame.fromArray(map!.transform.getMatrixForModel(origin,0));
      const east=111320*Math.cos(c.lat*Math.PI/180);
      for(const item of desired.current) {
        const model=resident.get(item.key);
        if(!model) continue;
        model.group.position.set((item.anchor[0]-c.lng)*east,item.base,(c.lat-item.anchor[1])*111320);
        model.group.rotation.y=MathUtils.degToRad(item.rotation);
      }
      const keys=desired.current.filter(v=>(v.buildingWay || v.replacesCanopy) && resident.has(v.key)).map(v=>v.key).sort();
      const current=[...resident.keys()].sort();
      if(previousKeys!==current.join("|")) {previousKeys=current.join("|");onLoaded(current);}
      if(map!.getLayer("building") && keys.join(",")!==excluded) {
        if(!excluded) original=map!.getFilter("building") ?? null;
        excluded=keys.join(",");
        map!.setFilter("building",keys.length ? ["all",...(original?[original]:[]),...keys.map(k=>["!",["has",k+"_exterior"]])] as FilterSpecification : original);
      }
      map!.triggerRepaint();
    }
    async function load(item:StationPlacement):Promise<Model> {
      if(item.boarding) {
        const {createBoardingModel}=await import("./station-boarding-model");
        const station=stationById.get(item.station)!;
        return createBoardingModel(station,item,operatingLineById.get(station.line)!.color);
      }
      if(item.file) {
        const model=await loadStationExterior(item.file);
        return {group:model.scene,dispose:model.dispose};
      }
      const {createStationPhotoModel}=await import("./station-photo-object");
      const photo=item.photo!;
      const width=item.exitId && photo.file.match(/(\d+(?:-\d+)?)\s*번/);
      return createStationPhotoModel(photo,()=>{if(active)map!.triggerRepaint();},
        width ? publicEntrance(photo.stations,width[1])?.width ?? undefined : undefined);
    }
    function sync() {
      if(!active || !map!.getLayer("background")) return;
      const wanted=new Set(desired.current.map(v=>v.key));
      for(const [k,m] of resident) if(!wanted.has(k)) {
        scene.remove(m.group);m.dispose();resident.delete(k);
      }
      for(const k of failed) if(!wanted.has(k)) failed.delete(k);
      if(wanted.size && !map!.getLayer(layerId)) map!.addLayer(layer);
      if(!wanted.size && map!.getLayer(layerId)) map!.removeLayer(layerId);
      place();
      for(const item of desired.current) {
        if(pending.size>=2) break;
        if(resident.has(item.key)||pending.has(item.key)||failed.has(item.key)) continue;
        pending.add(item.key);
        void load(item).then(m=>{
          if(!active || !desired.current.some(v=>v.key===item.key)) {m.dispose();return;}
          if(m.animate) started=performance.now();
          resident.set(item.key,m);scene.add(m.group);
        }).catch(()=>failed.add(item.key)).finally(()=>{pending.delete(item.key);if(active)sync();});
      }
    }
    refresh.current=sync;
    const style=()=>{excluded="";original=null;sync();};
    // 타일 로딩 중에도 기존 스타일의 공개 레이어가 있으면 상세 모델을 준비할 수 있다.
    const idle=()=>{if(desired.current.length && !map.getLayer(layerId)) sync();};
    map.on("load",sync);map.on("style.load",style);map.on("idle",idle);sync();
    return ()=>{
      active=false;clearTimeout(timer);refresh.current=undefined;map.off("load",sync);map.off("style.load",style);map.off("idle",idle);
      if(map.getLayer(layerId)) map.removeLayer(layerId);
      if(excluded && map.getLayer("building")) map.setFilter("building",original);
      for(const model of resident.values()) model.dispose();
      if(previousKeys) onLoaded([]);
      if(previousPhase) onPhase("");
      scene.clear();
    };
  },[ref,onLoaded,onPhase,sources]);
  return null;
}
