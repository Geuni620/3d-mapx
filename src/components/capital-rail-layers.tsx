import { Layer, Source } from "react-map-gl/maplibre";
import type { ExpressionSpecification } from "maplibre-gl";
import { BUILDING_LAYER_ID } from "../app/map-style";
import type { MapTheme } from "../app/seoul-daylight";
import { regionalPaths, regionalStops } from "../features/subway/capital-network";
import { stationLabelPlacement } from "../features/subway/station-labels";

export const REGIONAL_STOP = "capital-regional-stop";
export const REGIONAL_LABEL = "capital-regional-label";

interface CapitalRailLayersProps {
  theme: MapTheme;
  routes: boolean;
  stations: boolean;
  focusedLineId?: string;
}

export function CapitalRailLayers({ theme, routes, stations, focusedLineId }: CapitalRailLayersProps) {
  const dark = theme === "dark";
  const routeVisibility = routes ? "visible" : "none";
  const stationVisibility = stations ? "visible" : "none";
  function emphasis(normal: number, selected: number, background: number): number | ExpressionSpecification {
    return focusedLineId === undefined ? normal : ["case", ["==", ["get", "line"], focusedLineId], selected, background];
  }
  const trackOpacity: ExpressionSpecification = [
    "interpolate", ["linear"], ["zoom"],
    13, emphasis(0.87, 1, 0.2),
    16, ["*", emphasis(0.78, 1, 0.18), ["match", ["get", "platformPair"],
      "underground", 0.48, "elevated", 1, "surface", 0.9, 0.76]],
  ];
  const trackWidth: ExpressionSpecification = [
    "interpolate", ["linear"], ["zoom"],
    8, emphasis(1.25, 2.2, 1),
    13, emphasis(2.8, 3.8, 1.7),
    17, emphasis(1.8, 2.5, 1.1),
  ];
  const stopOpacity = emphasis(1, 1, 0.18);

  const colorProp = dark ? "colorDark" : "colorLight";

  return <>
    <Source id="capital-regional-lines" type="geojson" data={regionalPaths} tolerance={0.04} maxzoom={19} attribution="© OpenStreetMap contributors">
      <Layer id="capital-regional-track" type="line" beforeId={BUILDING_LAYER_ID}
        filter={["==", ["get", "limited"], false]}
        layout={{ visibility: routeVisibility, "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": ["get", colorProp], "line-width": trackWidth, "line-opacity": trackOpacity }} />
      <Layer id="capital-tourist-track" type="line" beforeId={BUILDING_LAYER_ID}
        filter={["==", ["get", "limited"], true]} layout={{ visibility: routeVisibility }}
        paint={{ "line-color": ["get", colorProp], "line-width": emphasis(2, 3, 1.2),
          "line-dasharray": [2, 2], "line-opacity": trackOpacity }} />
    </Source>
    <Source id="capital-regional-stops" type="geojson" data={regionalStops}>
      <Layer id={REGIONAL_STOP} type="circle" beforeId={BUILDING_LAYER_ID} minzoom={10}
        layout={{ visibility: stationVisibility, "circle-sort-key": emphasis(0, 1, 0) }}
        paint={{
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, emphasis(2, 3, 1.6), 15, emphasis(4.5, 5.4, 3.2)],
          "circle-color": dark ? "#17231c" : "#fffdf5",
          "circle-stroke-width": emphasis(1.5, 2, 1),
          "circle-stroke-color": ["get", colorProp],
          "circle-opacity": stopOpacity, "circle-stroke-opacity": stopOpacity,
        }} />
      <Layer id={REGIONAL_LABEL} type="symbol" minzoom={12.5}
        layout={{ visibility: stationVisibility, "text-field": ["get", "name"], "text-size": 11,
          ...stationLabelPlacement, "text-font": ["Noto Sans Regular"],
          "symbol-sort-key": emphasis(0, 0, 1) }}
        paint={{ "text-color": dark ? "#dfede4" : "#21382b", "text-halo-color": dark ? "#101912" : "#fffff4",
          "text-halo-width": 1.8, "text-opacity": emphasis(1, 1, 0.24) }} />
    </Source>
  </>;
}
