import { lazy, Suspense, useEffect, useMemo, useRef } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../../app/seoul-daylight";
import { useTrainClockStore } from "../../../app/train-clock";
import { stationById } from "../capital-network";
import { SUBWAY_LINE_COLORS } from "../subway-constants";
import { createSubwayScreenProjector } from "../subway-screen-projection";
import { DepthReading } from "./depth-reading";
import { stationDepth } from "./station-depth";
import { inspectionCamera } from "./xray-camera";
import { overviewStation, overviewStations } from "./overview-station";
import { xraySurface } from "./xray-surface";

const Tubes = lazy(() => import("./tunnel-tubes"));

export default function XrayOverview({stationId,theme,choose,close}: {
  stationId?: string; theme: MapTheme; choose: (id:string)=>void; close:()=>void;
}) {
  const {current} = useMap();
  const map = current!.getMap();
  const clock = useTrainClockStore();
  const station = stationById.get(stationId ?? "") ?? overviewStations[0];
  // 카메라 애니메이션 effect가 이 참조에 의존한다.
  const view = useMemo(()=>overviewStation(station),[station]);
  const labels = useRef<HTMLDivElement>(null);
  const finish = useRef(close);
  useEffect(()=>{finish.current=close;},[close]);
  useEffect(()=>{
    const surface = xraySurface(map,theme,true);
    surface.set(true);
    return () => surface.dispose();
  },[map,theme]);
  useEffect(()=>{
    const camera = inspectionCamera(map);
    const project = createSubwayScreenProjector(map);
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const started = clock.now();
    const draw = () => {
      const now = performance.now();
      const elapsed = media.matches ? 0 : (clock.now()-started)/1000;
      const zoom = Math.min(17.25, Math.max(16.05, 17 + Math.log2(Math.min(map.getCanvas().clientWidth/1000,map.getCanvas().clientHeight/650))));
      camera.update({...view,zoom,bearing:25 + elapsed*2.4},true,now,false,"overview");
      for (const [i,anchor] of view.lines.entries()) {
        const tag = labels.current?.children[i] as HTMLElement | undefined;
        if (!tag) continue;
        const {x,y,clipped} = project(anchor.point,anchor.elevation);
        tag.hidden = Boolean(clipped);
        tag.style.transform = `translate(${x}px,${y}px)`;
      }
      if (!media.matches) frame = requestAnimationFrame(draw);
    };
    const refresh = () => {cancelAnimationFrame(frame); frame=requestAnimationFrame(draw);};
    const escape = (e:KeyboardEvent) => {if(e.key==="Escape") finish.current();};
    const gesture = (e:{originalEvent?:unknown}) => {if(e.originalEvent) finish.current();};
    refresh();
    media.addEventListener("change",refresh);
    map.on("resize",refresh);
    map.on("dragstart",gesture); map.on("zoomstart",gesture); map.on("rotatestart",gesture);
    window.addEventListener("keydown",escape);
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener("change",refresh); map.off("resize",refresh);
      map.off("dragstart",gesture); map.off("zoomstart",gesture); map.off("rotatestart",gesture);
      window.removeEventListener("keydown",escape); camera.release();
    };
  },[map,clock,view]);
  const options = overviewStations.some(s=>s.id===station.id) ? overviewStations : [station,...overviewStations];
  return <>
    <Suspense fallback={null}><Tubes theme={theme}/></Suspense>
    <div className="xray-tube-labels" ref={labels}>{view.lines.map(({line},i)=>
      <div key={line}><span style={{borderColor:SUBWAY_LINE_COLORS[line],marginTop:i%2 ? 8 : -30}}>{line}호선</span></div>)}</div>
    <aside className="xray-card" data-xray="true" aria-label="지하 전체 보기">
      <header><b>지하 전체 보기</b><button type="button" aria-label="엑스레이 보기 닫기" onClick={close}>×</button></header>
      <select aria-label="지하 조망 역" value={station.id} onChange={e=>choose(e.target.value)}>
        {options.map(s=><option key={s.id} value={s.id}>{s.name.split("(")[0]}</option>)}</select>
      {stationDepth(station.id) && <div className="xray-platform-depth"><small>{station.lineLabel} 승강장</small><DepthReading depth={stationDepth(station.id)}/></div>}
      <small>{view.lines.length ? "터널 단면 · 앱 추정" : "이 역에는 표시할 지하 선형이 없습니다."}</small>
      <div className="xray-line-key">{view.lines.map(({line})=><span key={line}><i style={{background:SUBWAY_LINE_COLORS[line]}}/>{line}호선</span>)}</div>
    </aside>
  </>;
}
