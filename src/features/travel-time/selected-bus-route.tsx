import { useMemo } from "react";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import { LngLatBounds, type Map as MapLibreMap } from "maplibre-gl";
import { BUILDING_LAYER_ID } from "../../app/map-style";
import type { MapTheme } from "../../app/seoul-daylight";
import type { BusDirection } from "./bus-network";
import { BUS_LAYER, type BusPick } from "./bus-motion-layer";
import { travelFitPadding } from "./travel-time-format";

export type BusSelection = BusPick & {direction:BusDirection};

export function fitBusDirection(map:MapLibreMap, direction:BusDirection) {
  const bounds=new LngLatBounds();
  for (const point of direction.path) bounds.extend(point);
  for (const stop of direction.stops) bounds.extend(stop.coordinate);
  const container=map.getContainer(), panel=container.querySelector<HTMLElement>(".travel-panel");
  const padding=travelFitPadding(container.clientWidth,panel?.getClientRects().length ? {width:panel.offsetWidth,height:panel.offsetHeight} : null);
  padding.bottom=Math.min(padding.bottom,Math.max(16,container.clientHeight-padding.top-48));
  if (map.getCenterElevation()) map.jumpTo({elevation:0});
  map.fitBounds(bounds,{padding,maxZoom:16,pitch:0,bearing:0,
    duration:matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450});
}

export function SelectedBusRoute({ selection, theme }: {selection:BusSelection; theme:MapTheme}) {
  const {direction,route}=selection;
  const {current}=useMap();
  const before=current?.getMap().getLayer(BUS_LAYER) ? BUS_LAYER : BUILDING_LAYER_ID;
  const dark=theme==="dark", color=route.color[theme];
  const path=useMemo(()=>({type:"Feature" as const,properties:{},
    geometry:{type:"LineString" as const,coordinates:direction.path}}),[direction]);
  const stops=useMemo(()=>({type:"FeatureCollection" as const,features:direction.stops.map((stop,i)=>({
    type:"Feature" as const,properties:{name:stop.name,role:i===0 ? "기점" : i===direction.stops.length-1 ? "종점" : ""},
    geometry:{type:"Point" as const,coordinates:stop.coordinate},
  }))}),[direction]);
  const cap={"line-cap":"round","line-join":"round"} as const;
  const label={"text-font":["Noto Sans Regular"],"text-size":12,"text-radial-offset":1,"text-padding":3,
    "text-variable-anchor":["bottom","top","left","right"] as ("top"|"bottom"|"left"|"right")[]};
  const ink={"text-color":dark ? "#fff" : "#192b26","text-halo-color":dark ? "#10201b" : "#fff","text-halo-width":1.8};
  return <>
    <Layer id="selected-bus-context" type="background" beforeId={before}
      paint={{"background-color":dark ? "#091218" : "#eef2ee","background-opacity":.42}}/>
    <Source id="selected-bus-path" type="geojson" data={path}>
      <Layer id="selected-bus-casing" type="line" beforeId={before} layout={cap}
        paint={{"line-color":dark ? "#142026" : "#fff","line-width":8,"line-opacity":.96}}/>
      <Layer id="selected-bus-line" type="line" beforeId={before} layout={cap}
        paint={{"line-color":color,"line-width":5,...(direction.approximate && {"line-dasharray":[2,1.5]})}}/>
      <Layer id="selected-bus-arrows" type="symbol" beforeId={before}
        layout={{"symbol-placement":"line","symbol-spacing":110,"text-field":"›","text-size":15,
          "text-font":["Noto Sans Regular"],"text-keep-upright":false,"text-rotation-alignment":"map","text-ignore-placement":true}}
        paint={{"text-color":dark ? "#16252e" : "#fff"}}/>
    </Source>
    <Source id="selected-bus-stops" type="geojson" data={stops}>
      <Layer id="selected-bus-stop-dots" type="circle" beforeId={before} paint={{
        "circle-radius":["interpolate",["linear"],["zoom"],10,["case",["==",["get","role"],""],1.4,5],
          15,["case",["==",["get","role"],""],3.4,6]],
        "circle-color":dark ? "#142421" : "#fff","circle-stroke-width":1.6,"circle-stroke-color":color}}/>
      <Layer id="selected-bus-stop-names" type="symbol" minzoom={14.5} filter={["==",["get","role"],""]}
        layout={{...label,"text-field":["get","name"]}} paint={ink}/>
      <Layer id="selected-bus-terminals" type="symbol" filter={["!=",["get","role"],""]}
        layout={{...label,"text-field":["concat",["get","role"]," · ",["get","name"]]}} paint={ink}/>
    </Source>
  </>;
}
