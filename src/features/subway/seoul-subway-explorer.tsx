import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { SeoulSubwayMap } from "../../components/seoul-subway-map";
import { preloadTravelMode } from "../travel-time/preload-travel-mode";
import { SubwayLineLegend, type LegendPanelMode } from "../../components/subway-line-legend";
import { MapViewSheet } from "../../components/map-view-sheet";
import type { AtlasSelection } from "../atlas/map-search";
import type { MapRef } from "react-map-gl/maplibre";
import { focusedOperatingLine, mapEntry, readMapCamera, selectionUrl, travelEntry } from "../atlas/map-navigation";
import type { MapThemePreference } from "../../app/seoul-daylight";
import { createTrainClock, TrainClock } from "../../app/train-clock";
import { readLightingPreset } from "../cinematic/lighting-preset";
import { nextThemePreference, readThemePreference, resolveMapTheme, saveThemePreference, THEME_OPTIONS } from "./map-theme-preference";
import { readTrains, trainsUrl } from "./map-motion-url";
import { MapIntro } from "./map-intro";
import { isMapIntroEntry } from "./map-intro-entry";
import { ChristmasSnowOverlay } from "../christmas/christmas-snow-overlay";
import "./subway-map-theme.css";

import type { InspectionRequest } from "./xray/xray-state";

const urlInspection = () => {
  const params = new URLSearchParams(location.search);
  return params.get("follow") === "1" ? "url" as const : null;
};
const readXray = (search: string) => {
  const value = new URLSearchParams(search).get("xray");
  return value === "1" || value === "overview";
};
const MapSearch=lazy(()=>import("../atlas/map-search"));
// 사생활 보호 모드 등에서는 localStorage 접근 자체가 예외를 던진다.
const storage=()=>{try{return window.localStorage;}catch{return undefined;}};

export function SeoulSubwayExplorer() {
  const [entry,setEntry]=useState(()=>mapEntry(location.search));
  const [vehicles,setVehicles]=useState(()=>new URLSearchParams(location.search).get("vehicles")==="1");
  const [plans,setPlans]=useState(()=>new URLSearchParams(location.search).get("plans")==="1");
  const [christmas,setChristmas]=useState(()=>new URLSearchParams(location.search).get("christmas")==="1");
  const [trains,setTrains]=useState(()=>readTrains(location.search));
  function toggleTrains() {
    history.replaceState(history.state, "", trainsUrl(location.href, !trains));
    setTrains(!trains);
  }
  function toggleVehicles() {
    const url = new URL(location.href);
    if (vehicles) url.searchParams.delete("vehicles");
    else url.searchParams.set("vehicles", "1");
    history.replaceState(history.state, "", url);
    setVehicles(!vehicles);
  }
  function togglePlans() {
    const url = new URL(location.href);
    if (plans) url.searchParams.delete("plans");
    else url.searchParams.set("plans", "1");
    history.replaceState(history.state, "", url);
    setPlans(!plans);
  }
  function toggleChristmas() {
    const next = !christmas;
    const url = new URL(location.href);
    if (next) url.searchParams.set("christmas", "1");
    else url.searchParams.delete("christmas");
    history.replaceState(history.state, "", url);
    if (next) {
      closeViewSheet();
      if (!trains) {
        history.replaceState(history.state, "", trainsUrl(url.href, true));
        setTrains(true);
      }
    }
    setChristmas(next);
  }
  const [travel,setTravel]=useState(()=>travelEntry(location.search));
  const [xray,setXray]=useState(()=>readXray(location.search));
  const [xrayInitialStationId,setXrayInitialStationId]=useState<string|undefined>(()=>{
    const params=new URLSearchParams(location.search);
    if (params.get("xray")!=="overview") return undefined;
    return entry.selection?.kind==="station" ? entry.selection.id : "osm-node-5935738069";
  });
  const [drone,setDrone]=useState(()=>new URLSearchParams(location.search).get("drone")==="1");
  function syncXrayUrl(next:boolean) {
    const url=new URL(location.href);
    if (next) url.searchParams.set("xray","1");
    else url.searchParams.delete("xray");
    if (url.href!==location.href) history.replaceState(history.state,"",url);
  }
  function closeXray() {
    syncXrayUrl(false);
    setXrayInitialStationId(undefined);
    setXray(false);
  }
  function toggleXray() {
    if (xray) {
      closeXray();
      return;
    }
    if (entry.reference === "boarding") select(entry.selection, false, true);
    setTravel(false);
    setDrone(false);
    syncDroneUrl(false);
    if (inspection.request) setInspection(previous => ({ request: null, key: previous.key + 1 }));
    setXrayInitialStationId(undefined);
    const url = new URL(location.href);
    url.searchParams.set("xray", "1");
    url.searchParams.delete("follow");
    url.searchParams.delete("close");
    url.searchParams.delete("cab");
    history.replaceState(history.state, "", url);
    setXray(true);
  }
  function syncDroneUrl(next:boolean) {
    const url=new URL(location.href);
    if (next) url.searchParams.set("drone","1");
    else url.searchParams.delete("drone");
    if (url.href!==location.href) history.replaceState(history.state,"",url);
  }
  function closeDrone() {
    syncDroneUrl(false);
    setDrone(false);
  }
  function openDrone() {
    closeViewSheet();
    setLeftPanel("none");
    if (entry.selection) select(null);
    else inspect(null);
    closeXray();
    setTravel(false);
    syncDroneUrl(true);
    setDrone(true);
  }
  const openDroneRef = useRef(openDrone);
  openDroneRef.current = openDrone;
  const [inspection, setInspection] = useState<{ request: InspectionRequest | "url" | null; key: number }>(() => ({ request: urlInspection(), key: 0 }));
  const mapRef=useRef<MapRef>(null);
  const [viewSheetOpen,setViewSheetOpen]=useState(false);
  const [leftPanel,setLeftPanel]=useState<LegendPanelMode>("none");
  const menu=useRef<HTMLDivElement>(null);
  function closeViewSheet() {
    menu.current?.hidePopover?.();
    setViewSheetOpen(false);
  }
  function inspect(request: InspectionRequest | "url" | null) {
    closeViewSheet();
    if (request) {
      setLeftPanel("none");
      setXray(false);
      setXrayInitialStationId(undefined);
      setDrone(false);
      syncDroneUrl(false);
    }
    setInspection(previous => ({ request, key: previous.key + 1 }));
    if (!request) {
      const url = new URL(location.href);
      url.searchParams.delete("follow");
      url.searchParams.delete("close");
      url.searchParams.delete("cab");
      if (!xray) url.searchParams.delete("xray");
      if (url.href !== location.href) history.replaceState(history.state, "", url);
    }
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      // 비행 모드는 상단 바에 노출하지 않고 Shift+F 단축키(종료 Esc)로 진입한다.
      if (!drone && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && event.code === "KeyF") {
        event.preventDefault();
        openDroneRef.current();
        return;
      }
      // 일반 지도에서 / 키를 누르면 좌상단 검색 패널이 바로 열린다.
      if (!drone && !travel && !inspection.request && !entry.closeup && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && event.key === "/") {
        event.preventDefault();
        closeViewSheet();
        setLeftPanel("search");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drone, travel, inspection.request, entry.closeup]);
  useEffect(() => {
    if (travel) return;
    const ric = typeof window !== "undefined" ? window.requestIdleCallback : undefined;
    const cic = typeof window !== "undefined" ? window.cancelIdleCallback : undefined;
    if (ric && cic) {
      const idleId = ric(() => { void preloadTravelMode(); }, { timeout: 2000 });
      return () => cic(idleId);
    }
    const timerId = window.setTimeout(() => { void preloadTravelMode(); }, 1800);
    return () => window.clearTimeout(timerId);
  }, [travel]);
  const [clock]=useState(()=>createTrainClock());
  useEffect(()=>clock.start(),[clock]);
  const [preference,setPreference]=useState<MapThemePreference>(()=>readThemePreference(storage()));
  // 시계는 125ms마다 알리지만 스냅샷이 낮/밤 문자열이라 테마가 바뀔 때만 다시 그린다.
  const clockTheme=useSyncExternalStore(clock.subscribe,()=>resolveMapTheme(preference,clock.getSnapshot().time));
  const [lightingSearch,setLightingSearch]=useState(()=>new URLSearchParams(location.search));
  const lighting=readLightingPreset(lightingSearch,clockTheme,travel);
  const theme=lighting ? (lighting==="night" ? "dark" : "light") : clockTheme;
  const selectedTheme=lighting && lightingSearch.get("lighting")===lighting
    ? (lighting==="sunset" ? "auto" : theme) : preference;
  function selectTheme(next:MapThemePreference) {
    const url=new URL(location.href);
    if (url.searchParams.get("quality")==="cinematic" && url.searchParams.has("lighting")) {
      url.searchParams.delete("lighting");
      history.replaceState(history.state,"",url);
      setLightingSearch(url.searchParams);
    }
    setPreference(next);
    saveThemePreference(storage(),next);
  }
  useEffect(()=>{
    const back=(e:PopStateEvent)=>{
      setInspection(previous => ({ request: urlInspection(), key: previous.key + 1 }));
      setLightingSearch(new URLSearchParams(location.search));
      setVehicles(new URLSearchParams(location.search).get("vehicles")==="1");
      setPlans(new URLSearchParams(location.search).get("plans")==="1");
      setChristmas(new URLSearchParams(location.search).get("christmas")==="1");
      setTrains(readTrains(location.search));
      const restored=mapEntry(location.search);
      setEntry({...restored, camera:e.state?.mapCamera ?? restored.camera, reference:e.state?.mapReference ?? restored.reference,
        closeup:e.state?.mapCloseup ?? restored.closeup});
      setTravel(travelEntry(location.search));
      setXray(readXray(location.search));
      setDrone(new URLSearchParams(location.search).get("drone")==="1");
    };
    window.addEventListener("popstate",back);return ()=>window.removeEventListener("popstate",back);
  },[]);
  function select(next:AtlasSelection|null,boarding=false,replace=false) {
    closeViewSheet();
    setLeftPanel("none");
    setInspection(previous => ({ request: null, key: previous.key + 1 }));
    setTravel(false);
    setDrone(false);
    const keepXray = xray && !boarding;
    if (!keepXray) {
      setXray(false);
      setXrayInitialStationId(undefined);
    }
    const url=selectionUrl(location.href,next,boarding);
    url.searchParams.delete("drone");
    if (!keepXray) url.searchParams.delete("xray");
    url.searchParams.delete("follow");
    url.searchParams.delete("close");
    url.searchParams.delete("cab");
    if(!replace && url.href!==location.href) {
      // 이전 역으로 돌아갈 때 투과 모드 전용 음수 고도를 일반 지도에 적용하지 않는다.
      history.replaceState({...history.state,mapCamera:inspection.request ? undefined : readMapCamera(mapRef.current?.getMap()),
        mapReference:entry.reference,mapCloseup:entry.closeup},"",location.href);
      history.pushState({fromMap:true},"",url);
    } else history.replaceState(null,"",url);
    setEntry({selection:next,reference:boarding?"boarding":"",closeup:boarding,camera:undefined});
  }
  function toggleTravel() {
    if (travel) { setTravel(false); return; }
    if (drone) closeDrone();
    if (xray) closeXray();
    if (viewSheetOpen) closeViewSheet();
    if (leftPanel !== "none") setLeftPanel("none");
    if (entry.selection) select(null);
    else if (inspection.request) inspect(null);
    setTravel(true);
  }
  function changeReference(key:string,close:boolean) {
    if(key==="boarding" && entry.selection){select(entry.selection,true);return;}
    if(entry.reference==="boarding"){
      if(history.state?.fromMap) history.back();
      else select(entry.selection,false,true);
      return;
    }
    inspect(null);
    setEntry({...entry,reference:key,closeup:close,camera:undefined});
  }
  const focusedLineId = focusedOperatingLine(entry.selection)?.id;
  const showLineLegend = !travel && !drone && !inspection.request && !entry.closeup;
  // 소개는 처음 연 기본 화면에서만 보이고, 지도를 움직이거나 모드·선택·탐색을 열면 다시 나오지 않는다.
  const [intro,setIntro]=useState(()=>isMapIntroEntry(location.search));
  if (intro && (entry.selection || travel || drone || xray || christmas || inspection.request || viewSheetOpen || leftPanel !== "none" || lighting)) setIntro(false);
  const themeLabel=(value:MapThemePreference)=>THEME_OPTIONS.find(option=>option.value===value)!.label;
  const autoStatus=lighting==="sunset" ? "석양" : "서울 "+(theme==="light" ? "낮" : "밤");
  const themeName=themeLabel(selectedTheme)+(selectedTheme==="auto" ? `(${autoStatus})` : "");

  return <main className="subway-map relative h-dvh w-full" data-map-theme={theme} data-travel={travel ? "" : undefined}>
    <TrainClock.Provider value={clock}>
      <SeoulSubwayMap mapRef={mapRef} entry={entry} select={select} changeReference={changeReference}
        inspection={inspection} inspect={inspect} travel={travel} xray={xray} closeXray={closeXray} initialXrayStationId={xrayInitialStationId} drone={drone} closeDrone={closeDrone} vehicles={vehicles} trains={trains} plans={plans} christmas={christmas} onUserMove={()=>setIntro(false)} menuOpen={viewSheetOpen} closeTravel={()=>setTravel(false)} theme={theme} lighting={lighting}/>
    </TrainClock.Provider>
    {christmas && <ChristmasSnowOverlay theme={theme} />}
    {intro && <MapIntro/>}
    {showLineLegend && (
      <SubwayLineLegend
        theme={theme}
        focusedLineId={focusedLineId}
        panel={leftPanel}
        onPanelChange={next => {
          if (next !== "none") closeViewSheet();
          setLeftPanel(next);
        }}
        onSelectLine={lineId => select(lineId ? { kind: "operating", id: lineId } : null)}
        searchContent={<Suspense fallback={<p className="map-search-hint">검색 준비 중…</p>}><MapSearch choose={select}/></Suspense>}
      />
    )}
    <div className="subway-theme-switch">
      <div className="subway-theme-options">
        <button type="button" className="subway-theme-cycle" data-mode={selectedTheme}
          aria-label={`지도 테마: ${themeName}. 누르면 ${themeLabel(nextThemePreference(selectedTheme))}`}
          title={`지도 테마: ${themeName}${selectedTheme==="auto" ? " · 서울 일출·일몰 기준(재생 시각을 따름)" : ""}`}
          onClick={()=>selectTheme(nextThemePreference(selectedTheme))}/>
      </div>
      <button
        type="button"
        className="subway-pulse-toggle subway-travel-toggle"
        aria-pressed={travel}
        onPointerEnter={() => { void preloadTravelMode(); }}
        onFocus={() => { void preloadTravelMode(); }}
        onClick={toggleTravel}
      >
        소요시간
      </button>
      <button type="button" className="subway-pulse-toggle map-search-toggle" popoverTarget="map-view-sheet" aria-expanded={viewSheetOpen}>
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <path d="M2 5.5 8 2.5l6 3-6 3-6-3Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M2 9.5 8 12.5l6-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>보기</span>
      </button>
      <div ref={menu} id="map-view-sheet" popover="auto" className="map-view-popover" aria-label="지도 보기 및 레이어"
        onBeforeToggle={ev=>{
          const next = ev.newState==="open";
          if (next) {
            setTravel(false);
            setLeftPanel("none");
            if (drone) closeDrone();
          }
          setViewSheetOpen(next);
        }}>
        {viewSheetOpen && (
          <MapViewSheet
            trains={trains}
            toggleTrains={toggleTrains}
            vehicles={vehicles}
            toggleVehicles={toggleVehicles}
            plans={plans}
            togglePlans={togglePlans}
            xray={xray}
            toggleXray={toggleXray}
            christmas={christmas}
            toggleChristmas={toggleChristmas}
          />
        )}
      </div>
    </div>
  </main>;
}
