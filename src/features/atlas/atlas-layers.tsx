import { Layer, Source } from "react-map-gl/maplibre";
import type { ExpressionSpecification } from "maplibre-gl";
import { railPaths, railStops } from "./atlas-data";
import { BUILDING_LAYER_ID } from "../../app/map-style";

interface AtlasLayersProps {
  railId: string;
  dark: boolean;
  routeFocused?: boolean;
}

export function AtlasLayers({ railId, dark, routeFocused = false }: AtlasLayersProps) {
  const selectedRail: ExpressionSpecification = ["==", ["get", "id"], railId];
  const focused = routeFocused || Boolean(railId);
  const railColor = dark ? "#f8ca68" : "#a34c05";
  const halo = dark ? "#101b17" : "#fffcf1";
  return <>
    <Source id="atlas-rail" type="geojson" data={railPaths}>
      <Layer id="atlas-rail-path" type="line" beforeId={BUILDING_LAYER_ID} layout={{ "line-sort-key": ["case", selectedRail, 1, 0] }} paint={{
        "line-color": railColor, "line-width": ["case", selectedRail, 3.5, focused ? 1.25 : 2.2], "line-dasharray": [2, 1.6],
        "line-opacity": focused ? ["case", selectedRail, 1, 0.28] : ["interpolate", ["linear"], ["zoom"], 8, 0.26, 11, 0.7, 14, 0.9],
      }}/>
      <Layer id="atlas-rail-label" type="symbol" minzoom={10.5} filter={focused ? selectedRail : ["all"]} layout={{
        "symbol-placement": "line", "symbol-spacing": 500, "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"], "text-size": 10, "text-offset": [0, -0.85],
      }} paint={{ "text-color": railColor, "text-halo-color": halo, "text-halo-width": 1.6 }}/>
    </Source>
    <Source id="atlas-rail-stops" type="geojson" data={railStops}>
      <Layer id="atlas-rail-stop" type="circle" beforeId={BUILDING_LAYER_ID} filter={["!=", ["get", "id"], railId]} minzoom={12} paint={{
        "circle-radius": 3, "circle-color": railColor, "circle-opacity": focused ? 0.28 : 1,
        "circle-stroke-width": 1.5, "circle-stroke-color": halo, "circle-stroke-opacity": focused ? 0.3 : 1,
      }}/>
      <Layer id="atlas-rail-selected-stop" type="circle" beforeId={BUILDING_LAYER_ID} filter={selectedRail} paint={{
        "circle-radius": 4.5, "circle-color": railColor, "circle-stroke-width": 2, "circle-stroke-color": halo,
      }}/>
      <Layer id="atlas-rail-stop-name" type="symbol" filter={selectedRail} layout={{
        "text-field": ["get", "name"], "text-size": 11, "text-offset": [0, 1.1], "text-font": ["Noto Sans Regular"],
      }} paint={{ "text-color": railColor, "text-halo-color": halo, "text-halo-width": 1.5 }}/>
    </Source>
  </>;
}
