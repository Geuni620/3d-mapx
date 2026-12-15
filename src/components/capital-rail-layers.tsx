import { Layer, Source } from "react-map-gl/maplibre";
import type { ExpressionSpecification } from "maplibre-gl";
import { BUILDING_LAYER_ID } from "../app/map-style";
import type { MapTheme } from "../app/seoul-daylight";
import { regionalPaths, regionalStops } from "../features/subway/capital-network";
import { stationLabelLayout, stationLabelPaint } from "../features/subway/station-labels";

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
  const stopOpacity: ExpressionSpecification = [
    "interpolate", ["linear"], ["zoom"],
    12.4, emphasis(0.38, 0.72, 0.08),
    13.4, emphasis(0.92, 1, 0.18),
  ];

  const colorProp = dark ? "colorDark" : "colorLight";

  return <>
    <Source id="capital-regional-lines" type="geojson" data={regionalPaths} tolerance={0.04} maxzoom={19} attribution="© OpenStreetMap contributors">
      <Layer id="capital-regional-track" type="line" beforeId={BUILDING_LAYER_ID}
        filter={["==", ["get", "limited"], false]}
        layout={{ visibility: routeVisibility, "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": ["get", colorProp], "line-width": trackWidth, "line-opacity": trackOpacity }} />
      {/* 근접 줌에서 광역철도 지하 구간도 점선 패턴으로 지상·고가 구간과 구분한다. */}
      <Layer id="capital-regional-track-underground-mask" type="line" beforeId={BUILDING_LAYER_ID} minzoom={12.8}
        filter={["all", ["==", ["get", "limited"], false], ["==", ["get", "platformPair"], "underground"]]}
        layout={{ visibility: routeVisibility, "line-cap": "butt", "line-join": "round" }}
        paint={{
          "line-color": dark ? "#04080a" : "#eef0e8",
          "line-width": ["interpolate", ["linear"], ["zoom"], 13, emphasis(3.2, 4.2, 2.0), 17, emphasis(2.2, 3.0, 1.4)],
          "line-dasharray": [2.2, 2.8],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 12.8, 0, 13.5, 0.88],
        }} />
      <Layer id="capital-tourist-track" type="line" beforeId={BUILDING_LAYER_ID}
        filter={["==", ["get", "limited"], true]} layout={{ visibility: routeVisibility }}
        paint={{ "line-color": ["get", colorProp], "line-width": emphasis(2, 3, 1.2),
          "line-dasharray": [2, 2], "line-opacity": trackOpacity }} />
    </Source>
    <Source id="capital-regional-stops" type="geojson" data={regionalStops}>
      <Layer id={REGIONAL_STOP} type="circle" beforeId={BUILDING_LAYER_ID} minzoom={12.4}
        layout={{ visibility: stationVisibility, "circle-sort-key": emphasis(0, 1, 0) }}
        paint={{
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 12.4, emphasis(2.0, 3.0, 1.5), 15, emphasis(3.4, 4.5, 2.4)],
          "circle-color": dark ? "#16241d" : "#fffdf7",
          "circle-stroke-width": emphasis(1.3, 1.8, 0.9),
          "circle-stroke-color": ["get", colorProp],
          "circle-opacity": stopOpacity, "circle-stroke-opacity": stopOpacity,
        }} />
      <Layer id={REGIONAL_LABEL} type="symbol" minzoom={12.5}
        layout={{ visibility: stationVisibility, ...stationLabelLayout("line", focusedLineId) }}
        paint={stationLabelPaint(theme, "line", focusedLineId)} />
    </Source>
  </>;
}
