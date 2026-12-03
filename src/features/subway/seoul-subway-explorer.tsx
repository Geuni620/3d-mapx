import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { SeoulSubwayMap } from "../../components/seoul-subway-map";
import type { AtlasSelection } from "../atlas/map-search";
import type { MapRef } from "react-map-gl/maplibre";
import { mapEntry, readMapCamera, selectionUrl, travelEntry } from "../atlas/map-navigation";
import "./subway-map-theme.css";

const MapSearch=lazy(()=>import("../atlas/map-search"));

export function SeoulSubwayExplorer() {
  const [entry,setEntry]=useState(()=>mapEntry(location.search));
  const [travel,setTravel]=useState(()=>travelEntry(location.search));
  const mapRef=useRef<MapRef>(null);
  const [searchOpen,setSearchOpen]=useState(false);
  const menu=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const back=(e:PopStateEvent)=>{
      const restored=mapEntry(location.search);
      setEntry({...restored, camera:e.state?.mapCamera, reference:e.state?.mapReference ?? restored.reference,
        closeup:e.state?.mapCloseup ?? restored.closeup});
      setTravel(travelEntry(location.search));
    };
    window.addEventListener("popstate",back);return ()=>window.removeEventListener("popstate",back);
  },[]);
  function select(next:AtlasSelection|null,boarding=false,replace=false) {
    menu.current?.hidePopover();
    setTravel(false);
    const url=selectionUrl(location.href,next,boarding);
    if(!replace && url.href!==location.href) {
      history.replaceState({...history.state,mapCamera:readMapCamera(mapRef.current?.getMap()),
        mapReference:entry.reference,mapCloseup:entry.closeup},"",location.href);
      history.pushState({fromMap:true},"",url);
    } else history.replaceState(null,"",url);
    setEntry({selection:next,reference:boarding?"boarding":"",closeup:boarding,camera:undefined});
  }
  function toggleTravel() {
    if(travel){setTravel(false);return;}
    if(entry.selection) select(null);
    setTravel(true);
  }
  function changeReference(key:string,close:boolean) {
    if(key==="boarding" && entry.selection){select(entry.selection,true);return;}
    if(entry.reference==="boarding"){
      if(history.state?.fromMap) history.back();
      else select(entry.selection,false,true);
      return;
    }
    setEntry({...entry,reference:key,closeup:close,camera:undefined});
  }
  return <main className="subway-map relative h-dvh w-full" data-map-theme="dark" data-travel={travel ? "" : undefined}>
    <SeoulSubwayMap mapRef={mapRef} entry={entry} select={select} changeReference={changeReference}
      travel={travel} menuOpen={searchOpen} closeTravel={()=>setTravel(false)}/>
    <div className="subway-theme-switch">
      <button type="button" className="subway-pulse-toggle subway-travel-toggle" aria-pressed={travel} onClick={toggleTravel}>소요시간</button>
      <button type="button" className="subway-pulse-toggle map-search-toggle" popoverTarget="map-search" aria-expanded={searchOpen}>탐색</button>
      <div ref={menu} id="map-search" popover="auto" className="map-search-menu" aria-label="지도 탐색"
        onBeforeToggle={ev=>setSearchOpen(ev.newState==="open")}>
        {searchOpen && <Suspense fallback={<p>검색 준비 중…</p>}><MapSearch choose={select} overview={()=>select(null)}/></Suspense>}
      </div>
    </div>
  </main>;
}
