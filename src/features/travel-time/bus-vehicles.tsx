import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useMap } from "react-map-gl/maplibre";
import { LngLatBounds, type Map as MapLibreMap, type JumpToOptions, type MapMouseEvent } from "maplibre-gl";
import type { MapTheme } from "../../app/seoul-daylight";
import { useTrainClockStore } from "../../app/train-clock";
import { getLine2ServiceDay, getSubwayServiceMidnight } from "../subway/subway-service-day";
import { loadBusNetwork, loadBusShapes } from "./load-bus-network";
import type { BusDirection, BusRide } from "./bus-network";
import { prepareBusPaths, type BusPaths } from "./bus-motion";
import { BUS_LAYER, createBusLayer } from "./bus-motion-layer";
import { createBusLabelOverlay } from "./bus-label-overlay";
import { SelectedBusRoute, type BusSelection } from "./selected-bus-route";
import { travelFitPadding } from "./travel-time-format";
import type { TimeBand } from "./travel-bands";
import "./bus-labels.css";

let fullNetwork: BusPaths | undefined;

function fitBusDirection(map:MapLibreMap, direction:BusDirection) {
  const bounds=new LngLatBounds();
  for (const point of direction.path) bounds.extend(point);
  for (const stop of direction.stops) bounds.extend(stop.coordinate);
  const container=map.getContainer(), panel=container.querySelector<HTMLElement>(".travel-panel");
  const padding=travelFitPadding(container.clientWidth,panel?.getClientRects().length ? {width:panel.offsetWidth,height:panel.offsetHeight} : null);
  padding.bottom=Math.min(padding.bottom,Math.max(16,container.clientHeight-padding.top-48));
  if (map.getCenterElevation()) map.jumpTo({elevation:0});
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  map.fitBounds(bounds,{padding,maxZoom:16,pitch:0,bearing:0,
    duration:reduced ? 0 : 450});
}

export default function BusVehicles({ theme, rides, band }: { theme: MapTheme; rides?: BusRide[]; band?: TimeBand }) {
  const {current}=useMap();
  const clock=useTrainClockStore();
  const [status,setStatus]=useState("준비 중");
  const [attempt,setAttempt]=useState(0);
  const [selected,select]=useState<BusSelection|null>(null);
  const activeVehicle=useRef<BusSelection|null>(null);
  const previousCamera=useRef<JumpToOptions|null>(null);
  const renderer=useRef<ReturnType<typeof createBusLayer>|undefined>(undefined);
  const labelsContainer=useRef<HTMLDivElement|null>(null);
  // 렌더러 effect 의존성에 들어가 매 렌더 렌더러를 다시 만들지 않게 한다.
  const closeSelection=useCallback(()=>{
    activeVehicle.current=null;
    renderer.current?.select(null);
    select(null);
    if (previousCamera.current) {
      const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
      current?.getMap().easeTo({
        ...previousCamera.current,
        duration: reduced ? 0 : 450,
        easing: t => 1 - (1 - t) ** 3,
      });
    }
    previousCamera.current=null;
  },[current]);
  useEffect(()=>{
    const map=current?.getMap();
    if (!map) return;
    let active=true;
    let release: (()=>void) | undefined;
    setStatus("준비 중");
    async function attach() {
      const network=await loadBusNetwork(), shaped=await loadBusShapes();
      if (!active || !map) return;
      if (!rides && !shaped) throw new Error("도로 형상 없음");
      const data=rides ? prepareBusPaths(network,rides) : fullNetwork ??= prepareBusPaths(network);
      const startSecond=(clock.initialTime-getSubwayServiceMidnight(clock.initialTime))/1000;
      const time=()=>{
        const now=clock.now();
        const seconds=band ? band.hour*3600+startSecond%3600+(now-clock.initialTime)/1000 :
          (now-getSubwayServiceMidnight(now))/1000;
        return {seconds,day:band?.day ?? getLine2ServiceDay(now)};
      };
      if (activeVehicle.current && !data.routes.some(route=>route.patternIndex===activeVehicle.current!.route.patternIndex)) {
        activeVehicle.current=null; previousCamera.current=null; select(null);
      }
      const selectVehicle = (picked: { route: BusSelection["route"]; trip: number }) => {
        const direction = network.direction(picked.route.patternIndex);
        if (!direction || direction.path.length < 2) return;
        const next = { ...picked, direction };
        activeVehicle.current = next;
        renderer.current?.select(next);
        select(next);
      };
      let tagHovered: { route: BusSelection["route"]; trip: number } | null = null;
      let mapHovered: { route: BusSelection["route"]; trip: number } | null = null;
      let hoverPointer = false;
      const setBusCursor = (on: boolean) => {
        if (hoverPointer === on) return;
        hoverPointer = on;
        map.getCanvas().style.cursor = on ? "pointer" : "";
      };
      const syncHover = () => {
        const activeHover = tagHovered ?? mapHovered;
        renderer.current?.hover(activeHover);
        setBusCursor(Boolean(activeHover));
      };
      const labelOverlay = labelsContainer.current
        ? createBusLabelOverlay(labelsContainer.current, {
            onHover: (picked) => {
              tagHovered = picked;
              syncHover();
            },
            onSelect: selectVehicle,
          })
        : undefined;
      const install=()=>{
        if (!active || map.getLayer(BUS_LAYER) || !map.getLayer("background")) return;
        const buses=createBusLayer(map,data,theme,time,()=>clock.getSnapshot().playing,(items,w,h)=>{
          labelOverlay?.update(items,w,h);
        });
        renderer.current=buses;
        map.addLayer(buses.layer);
        buses.select(activeVehicle.current);
        setStatus(rides?.some(ride=>ride.shape==="stops") ? "정류장 연결 근사" : "");
      };
      const move=(event:MapMouseEvent)=>{
        if (event.originalEvent.buttons) {
          mapHovered = null;
          tagHovered = null;
          syncHover();
          return;
        }
        mapHovered = renderer.current?.pick(event.point, true) ?? null;
        syncHover();
      };
      const leave=()=>{
        mapHovered = null;
        syncHover();
      };
      const click=(event:MapMouseEvent)=>{
        if (event.defaultPrevented || event.originalEvent.target!==map.getCanvas()) return;
        const picked=renderer.current?.pick(event.point);
        if (!picked) {
          if (activeVehicle.current) {
            event.preventDefault();
            const layers=["selected-bus-line","selected-bus-stop-dots","selected-bus-stop-names","selected-bus-terminals"].filter(id=>map.getLayer(id));
            if (!layers.length || !map.queryRenderedFeatures(event.point,{layers}).length) closeSelection();
          }
          return;
        }
        event.preventDefault();
        selectVehicle(picked);
      };
      const escape=(event:KeyboardEvent)=>{if(event.key==="Escape" && activeVehicle.current) closeSelection();};
      const invalidate=()=>{if (!document.hidden) map.triggerRepaint();};
      // 재생 중에는 custom layer가 다음 지도 프레임을 예약하고, 정지·탐색 시에는 시계가 깨운다.
      const unsubscribe=clock.subscribe(invalidate);
      map.on("click",click);
      map.on("mousemove",move);
      map.on("mouseout",leave);
      map.on("style.load",install);
      document.addEventListener("keydown",escape);
      document.addEventListener("visibilitychange",invalidate);
      release=()=>{
        unsubscribe();
        map.off("click",click); map.off("mousemove",move); map.off("mouseout",leave); map.off("style.load",install);
        document.removeEventListener("keydown",escape);
        document.removeEventListener("visibilitychange",invalidate);
        setBusCursor(false);
        labelOverlay?.dispose();
        if (renderer.current && map.getLayer(BUS_LAYER)) map.removeLayer(BUS_LAYER);
        renderer.current=undefined;
      };
      install();
      invalidate();
    }
    void attach().catch(()=>{if(active) { release?.(); release=undefined; setStatus("표시 실패"); }});
    return ()=>{active=false;release?.();};
  },[current,clock,theme,rides,band,attempt,closeSelection]);

  const fitSelectedRoute = () => {
    const map = current?.getMap();
    if (!map || !selected) return;
    previousCamera.current ??= {
      center: map.getCenter(),
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      elevation: map.getCenterElevation(),
      padding: map.getPadding(),
    };
    fitBusDirection(map, selected.direction);
  };

  return <>
    <div ref={labelsContainer} className="bus-labels-layer" aria-hidden="true" />
    {selected && <SelectedBusRoute selection={selected} theme={theme}/>}
    <small className="bus-motion-key" title={rides ? undefined : "도로 형상이 확인된 노선의 배차 기반 운행"}>
      <i/>버스 · 앱 추정 · 배차 기반 운행{status && " · "+status}
      {status==="표시 실패" && <button type="button" onClick={()=>setAttempt(n=>n+1)}>다시 시도</button>}
    </small>
    {selected && <aside className="bus-selection" aria-label="선택한 버스" aria-live="polite"
      style={{"--bus-ink":selected.route.color[theme]} as CSSProperties}>
      <div><strong>{selected.route.routeName}</strong><small>{selected.route.region==="seoul" ? "서울" : "경기"} {selected.route.routeType}버스</small>
        <button type="button" onClick={closeSelection} aria-label="버스 선택 해제">×</button></div>
      <p>{selected.direction.stops[0]?.name} → {selected.route.destination ?? "행선지 확인 불가"}</p>
      <button className="bus-selection-fit" type="button" onClick={fitSelectedRoute}>노선 전체 보기</button>
      <details key={selected.route.patternIndex}><summary>정류장 {selected.direction.stops.length}곳
        {selected.direction.approximate && " · 정류장 연결 근사"}</summary>
        <ol>{selected.direction.stops.map((stop,i)=><li key={i}>{stop.name}</li>)}</ol>
      </details>
    </aside>}
  </>;
}
