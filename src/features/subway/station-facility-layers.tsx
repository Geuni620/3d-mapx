import { Layer, Source } from "react-map-gl/maplibre";
import { useMemo } from "react";
import { canopiesForEntrances } from "./station-canopies";
import type { MapTheme } from "../../app/seoul-daylight";
import type { visibleFacilities } from "./station-facilities";

export function StationFacilityLayers({ data, theme }: { data: ReturnType<typeof visibleFacilities>; theme: MapTheme }) {
  const dark = theme === "dark";
  const roofs=useMemo(()=>canopiesForEntrances(data.features),[data]);
  return <><Source id="passenger-canopies" type="geojson" data={roofs}
    attribution='<a href="https://www.data.go.kr/data/15082999/fileData.do">서울교통공사 출입구</a>'>
    <Layer id="station-canopy-surface" type="fill" minzoom={16} paint={{"fill-color":dark ? "#7cb3b9" : "#498a91","fill-opacity":.35}} />
    <Layer id="station-canopy-outline" type="line" minzoom={16} paint={{"line-color":dark ? "#a8dbdb" : "#376f75","line-width":1.2}} />
  </Source><Source id="passenger-facilities" type="geojson" data={data}
    attribution='<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'>
    <Layer id="station-building-footprint" type="fill" filter={["==", ["get", "kind"], "building"]}
      paint={{ "fill-color": ["coalesce", ["get", "facadeColor"], dark ? "#72a9eb" : "#376faa"],
        "fill-opacity": ["case", ["has", "facadeColor"], 0.6, 0.25] }} />
    <Layer id="station-building-profile" type="fill-extrusion" filter={["all", ["==", ["get", "kind"], "building"], ["any",["has", "height"],["has","levels"]]]}
      paint={{ "fill-extrusion-color": ["coalesce", ["get", "facadeColor"], dark ? "#608ab4" : "#658db4"],
        "fill-extrusion-height": ["coalesce", ["get","height"], ["*",3.5,["to-number",["get","levels"],0]]], "fill-extrusion-opacity": 0.3 }} />
    <Layer id="station-building-edge" type="line" filter={["==", ["get", "kind"], "building"]}
      paint={{ "line-color": dark ? "#9ecafa" : "#35658d", "line-width": 1.5 }} />
    <Layer id="station-entrance-point" type="circle" filter={["==", ["get", "kind"], "entrance"]}
      paint={{ "circle-color": dark ? "#f7ca74" : "#8c570e", "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, 3, 16.5, 8],
        "circle-stroke-width": 1.4, "circle-stroke-color": dark ? "#272118" : "#fff9e5" }} />
    <Layer id="station-entrance-number" type="symbol" minzoom={16.2} filter={["==", ["get", "kind"], "entrance"]}
      layout={{ "text-field": ["get", "ref"], "text-font": ["Noto Sans Regular"], "text-size": 10, "text-allow-overlap": false }}
      paint={{ "text-color": dark ? "#281e0a" : "#fffaf0" }} />
  </Source></>;
}
