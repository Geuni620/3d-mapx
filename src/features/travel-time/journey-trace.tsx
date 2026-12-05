import { useEffect } from "react";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../app/seoul-daylight";
import type { JourneyPart } from "./journey-paths";
import { haversineMeters } from "./travel-distance";
import type { TravelNetwork } from "./travel-network";
import type { TravelRoute } from "./travel-route";

const palettes = {
  light: [[3,116,77], [0,112,158], [88,73,181], [184,44,66]],
  dark: [[83,230,158], [76,213,242], [177,162,255], [255,135,139]],
};

function routeColor(progress: number, theme: MapTheme) {
  const palette = palettes[theme];
  const t=Math.max(0,Math.min(1,progress))*(palette.length-1);
  const i=Math.min(palette.length-2,Math.floor(t));
  return "rgb("+palette[i].map((n,k)=>Math.round(n+(palette[i+1][k]-n)*(t-i))).join(",")+")";
}

const flowId = "travel-route-flow";
const dashSteps = [[0,4,3],[1,4,2],[2,4,1],[3,4,0],[0,1,3,3],[0,2,3,2],[0,3,3,1]];

export function JourneyTrace({parts,theme,route,network}: {
  parts:JourneyPart[]; theme:MapTheme; route:TravelRoute|null; network:TravelNetwork;
}) {
  const {current:mapRef}=useMap();
  const lengths=parts.map(p=>p.path.reduce((m,point,i)=>m+(i ? haversineMeters(p.path[i-1],point) : 0),0));
  const total=lengths.reduce((a,b)=>a+b,0);
  const hasRail=parts.some(p=>p.type==="rail");
  useEffect(()=>{
    const map=mapRef?.getMap();
    if (!map || !hasRail || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let previous=-1;
    const timer=setInterval(()=>{
      const step=Math.floor(performance.now()/110)%dashSteps.length;
      if (step!==previous && map.getLayer(flowId)) { map.setPaintProperty(flowId,"line-dasharray",dashSteps[step]); previous=step; }
    },110);
    return ()=>clearInterval(timer);
  },[mapRef,hasRail]);
  const rides=route?.legs.filter(leg=>leg.kind==="ride") ?? [];
  const stops=rides.flatMap((leg,i)=>{
    const ids=i===rides.length-1 ? [leg.fromPlatform,leg.toPlatform] : [leg.fromPlatform];
    return ids.flatMap((id,j)=>{
      const station=network.platforms.get(id);
      if (!station) return [];
      const role=j===1 ? "하차" : i===0 ? "승차" : "환승";
      return [{type:"Feature" as const, properties:{role,label:role+" · "+station.name,color:network.services.get(leg.service)?.color ?? "#52656a"},
        geometry:{type:"Point" as const,coordinates:station.coordinate}}];
    });
  });
  const dark=theme==="dark";
  const cap={"line-cap":"round","line-join":"round"} as const;
  let distance = 0;
  const segments = parts.flatMap((part, i) => {
    const start = distance / (total || 1);
    distance += lengths[i];
    if (lengths[i] < .5) return [];
    return [{ part, index:i, start, end:distance / total }];
  });
  return <>
    <Source id="travel-route" type="geojson" data={{type:"FeatureCollection",features:segments.map(({part,start,end})=>({
      type:"Feature",properties:{mode:part.mode,kind:part.type,color:part.color ?? "",accent:routeColor((start+end)/2,theme)},
      geometry:{type:"LineString",coordinates:part.path}}))}}>
      <Layer id={flowId} type="line" layout={cap} filter={["==",["get","kind"],"rail"]}
        paint={{"line-color":"#fff","line-width":1.5,"line-opacity":.8,"line-dasharray":dashSteps[0]}}/>
      <Layer id="travel-route-corridor" type="line" beforeId={flowId} layout={cap}
        filter={["in",["get","kind"],["literal",["rail","bus","street"]]]}
        paint={{"line-color":["get","accent"],"line-opacity":dark ? .32 : .23,
          "line-width":["interpolate",["linear"],["zoom"],8,19,13,28,17,36],"line-blur":4}}/>
      <Layer id="travel-route-direction" type="symbol"
        filter={["all",["in",["get","kind"],["literal",["rail","bus","street"]]],["!=",["get","mode"],"walk"]]}
        layout={{"symbol-placement":"line","symbol-spacing":140,"text-field":"›","text-font":["Noto Sans Regular"],
          "text-size":18,"text-keep-upright":false,"text-rotation-alignment":"map","text-ignore-placement":true}}
        paint={{"text-color":dark ? "#102630" : "#fff","text-halo-color":dark ? "#e1f3f7" : "#2c4450","text-halo-width":.8}}/>
    </Source>
    <Layer id="travel-route-context" type="background" beforeId="travel-route-corridor" paint={{
      "background-color": dark ? "#091218" : "#f1f3ee",
      "background-opacity": segments.length ? (dark ? .48 : .54) : 0,
    }}/>
    {/* 도로 형상이 나중에 도착해도 경로 띠와 진행 표시 사이에 선을 그린다. */}
    {segments.map(({part,index,start,end})=>{
      const id="travel-leg-"+index;
      const approximate=part.type==="approx" || part.type==="connector";
      const width=part.mode==="walk" ? 6 : 8;
      return <Source key={id} id={id} type="geojson" lineMetrics
        data={{type:"Feature",properties:{},geometry:{type:"LineString",coordinates:part.path}}}>
        <Layer id={id+"-casing"} type="line" beforeId={flowId} layout={cap} paint={{"line-color":dark ? "#08161c" : "#fff",
          "line-width":approximate ? 4 : width+4,"line-opacity":.98}}/>
        {approximate ? <Layer key="approx" id={id+"-approx"} type="line" beforeId={flowId} layout={cap}
          paint={{"line-color":part.color ?? (dark ? "#d7e2e1" : "#546b72"),"line-width":2.5,"line-dasharray":[1,2]}}/> :
          <Layer key="route" id={id+"-route"} type="line" beforeId={flowId} layout={cap} paint={{"line-width":width,
            "line-gradient":["interpolate",["linear"],["line-progress"],0,routeColor(start,theme),.33,routeColor(start+(end-start)/3,theme),
              .67,routeColor(start+2*(end-start)/3,theme),1,routeColor(end,theme)]}}/>}
        {part.type==="street" && part.mode==="walk" && <Layer id={id+"-foot"} type="line" beforeId={flowId} layout={cap}
          paint={{"line-color":dark ? "#132b2e" : "#fff","line-width":2.5,"line-dasharray":[.1,2.4]}}/>}
      </Source>;
    })}
    <Source id="travel-boarding-stops" type="geojson" data={{type:"FeatureCollection",features:stops}}>
      <Layer id="travel-boarding-ring" type="circle" paint={{"circle-radius":5,"circle-color":"#fff","circle-stroke-color":["get","color"],"circle-stroke-width":3}}/>
      <Layer id="travel-transfer-ring" type="circle" beforeId="travel-boarding-ring" filter={["==",["get","role"],"환승"]}
        paint={{"circle-radius":10,"circle-color":dark ? "#101c23" : "#fff","circle-stroke-color":dark ? "#fff" : "#233840","circle-stroke-width":2}}/>
      <Layer id="travel-boarding-label" type="symbol" layout={{"text-field":["get","label"],"text-font":["Noto Sans Regular"],
        "text-size":["match",["get","role"],"환승",14,12],"text-variable-anchor":["right","left","top","bottom"],"text-radial-offset":1.2,"text-allow-overlap":true}}
        paint={{"text-color":dark ? "#fff" : "#10272c","text-halo-color":dark ? "#0a161a" : "#fff","text-halo-width":2}}/>
    </Source>
  </>;
}
