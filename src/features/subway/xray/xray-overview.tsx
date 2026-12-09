import { lazy, Suspense, useEffect, useMemo, useRef } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../../app/seoul-daylight";
import { useTrainClockStore } from "../../night-pulse/train-clock";
import { stationById, type CapitalStation } from "../capital-network";
import { SUBWAY_LINE_COLORS } from "../subway-constants";
import { createSubwayScreenProjector } from "../subway-screen-projection";
import { DepthReading } from "./depth-reading";
import { stationDepth, stationDepthDetail } from "./station-depth";
import { inspectionCamera } from "./xray-camera";
import { overviewStation, overviewStations } from "./overview-station";
import { xraySurface } from "./xray-surface";

const Tubes = lazy(() => import("./tunnel-tubes"));

function formatLineName(station: CapitalStation) {
  return /^[1-9]$/.test(station.line) ? `Line ${station.line}` : station.lineLabel;
}

function formatLineDepthTag(depth: ReturnType<typeof stationDepth>) {
  if (depth?.meters != null) {
    return `${depth.estimated ? "~" : ""}${depth.meters} m · ${depth.estimated ? "Estimated" : "Official"}`;
  }
  return "Estimated";
}

export default function XrayOverview({stationId,theme,choose,close}: {
  stationId?: string; theme: MapTheme; choose: (id:string)=>void; close:()=>void;
}) {
  const {current} = useMap();
  const map = current!.getMap();
  const clock = useTrainClockStore();
  const station = stationById.get(stationId ?? "") ?? overviewStations[0];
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
  const selectedDepth = stationDepth(station.id);
  const selectedDetail = stationDepthDetail(station.id);
  return <>
    <Suspense fallback={null}><Tubes theme={theme}/></Suspense>
    <div className="xray-tube-labels" ref={labels}>{view.lines.map(({line,depth},i)=>
      <div key={line}><span style={{borderColor:SUBWAY_LINE_COLORS[line],marginTop:i%2 ? 8 : -30}}>Line {line} · {formatLineDepthTag(depth)}</span></div>)}</div>
    <aside className="xray-card" data-xray="true" aria-label="Underground X-Ray Overview">
      <header><b>Underground X-Ray</b><button type="button" aria-label="Close X-Ray view" onClick={close}>×</button></header>
      <select aria-label="X-Ray station" value={station.id} onChange={e=>choose(e.target.value)}>
        {options.map(s=><option key={s.id} value={s.id}>{s.name.split("(")[0]} ({formatLineName(s)})</option>)}</select>
      {selectedDepth && <div className="xray-platform-depth"><small>{formatLineName(station)} platform</small><DepthReading depth={selectedDepth} detail={selectedDetail}/></div>}
      <small>{view.lines.length ? "Tunnel cross-section · Estimated" : "No underground track geometry at this station."}</small>
      <div className="xray-line-key">{view.lines.map(({line,depth})=><span key={line} data-source={depth?.meters != null && !depth.estimated ? "official" : "estimated"}><i style={{background:SUBWAY_LINE_COLORS[line]}}/>Line {line} · {formatLineDepthTag(depth)}</span>)}</div>
    </aside>
  </>;
}
