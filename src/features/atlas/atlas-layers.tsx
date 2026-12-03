import { Layer, Source } from "react-map-gl/maplibre";
import type { ExpressionSpecification, SymbolLayerSpecification } from "maplibre-gl";
import { DISTRICTS, districtLabels, railPaths, railStops } from "./atlas-data";
import { BUILDING_LAYER_ID } from "../../app/map-style";

interface AtlasLayersProps {
  districtId: string;
  railId: string;
  dark: boolean;
  routeFocused?: boolean;
}

export function AtlasLayers({ districtId, railId, dark, routeFocused = false }: AtlasLayersProps) {
  const districtColor: ExpressionSpecification = ["match", ["get", "kind"], "택지개발", dark ? "#f7ba73" : "#af5e1b",
    "공공주택", dark ? "#61ddad" : "#137852", dark ? "#aaabf5" : "#67549b"];
  const selectedDistrict: ExpressionSpecification = ["==", ["get", "id"], districtId];
  const selectedRail: ExpressionSpecification = ["==", ["get", "id"], railId];
  const focused = routeFocused || Boolean(districtId || railId);
  const railColor = dark ? "#f8ca68" : "#a34c05";
  const halo = dark ? "#101b17" : "#fffcf1";
  const districtLayout = {
    "text-field": ["step", ["zoom"], ["get", "name"], 12, ["get", "compact"], 14, ["get", "detail"]],
    "text-font": ["Noto Sans Regular"],
    "text-size": ["interpolate", ["linear"], ["zoom"], 9, 9, 14, 11],
    "text-max-width": 18, "text-padding": 3, "text-line-height": 1.1,
  } satisfies SymbolLayerSpecification["layout"];
  const districtPaint = {
    "text-color": dark ? "#e1f2e5" : "#173b2d", "text-halo-color": halo, "text-halo-width": 1.3,
  };
  return <>
    <Source id="atlas-districts" type="geojson" data={DISTRICTS} attribution="국토교통부 택지정보시스템">
      <Layer id="atlas-district-fill" type="fill" beforeId={BUILDING_LAYER_ID} paint={{
        "fill-color": districtColor, "fill-opacity": ["case", selectedDistrict, 0.22, focused ? 0.035 : 0.09],
      }}/>
      <Layer id="atlas-district-boundary" type="line" beforeId={BUILDING_LAYER_ID} layout={{ "line-sort-key": ["case", selectedDistrict, 1, 0] }} paint={{
        "line-color": districtColor, "line-width": ["case", selectedDistrict, 2.5, focused ? 0.85 : 1.3],
        "line-opacity": focused ? ["case", selectedDistrict, 0.97, 0.24] : ["interpolate", ["linear"], ["zoom"], 8, 0.19, 11, 0.65, 14, 0.9],
      }}/>
    </Source>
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
    <Source id="atlas-district-labels" type="geojson" data={districtLabels}>
      <Layer id="atlas-district-label" type="symbol" minzoom={9.2}
        layout={{ ...districtLayout, visibility: focused ? "none" : "visible" }} paint={districtPaint}/>
      <Layer id="atlas-district-selected-label" type="symbol" filter={selectedDistrict}
        layout={{ ...districtLayout, "text-allow-overlap": true, "text-ignore-placement": true }} paint={districtPaint}/>
    </Source>
  </>;
}
