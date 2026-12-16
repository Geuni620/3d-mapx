import { useMemo } from "react";
import { Layer, Source } from "react-map-gl/maplibre";
import type { ExpressionSpecification } from "maplibre-gl";
import { BUILDING_LAYER_ID } from "../../app/map-style";
import { getCapitalLineColor } from "../subway/capital-line-colors";
import type { OperatingLine } from "../subway/capital-network";
import { focusStops } from "./line-interchanges";
import type { MapTheme } from "../../app/seoul-daylight";
import { stationLabelPlacement } from "../subway/station-labels";

export default function FocusedLineStops({ line, stationId, theme = "dark" }: { line: OperatingLine; stationId?: string; theme?: MapTheme }) {
  const dark = theme === "dark";
  const lineColor = getCapitalLineColor(line.id, theme);
  const ink = dark ? "#e5f2eb" : "#183327", halo = dark ? "#10211a" : "#fffdf3";
  // 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const data = useMemo(() => focusStops(line), [line]);
  const selected: ExpressionSpecification = ["==", ["get", "id"], stationId ?? ""];
  const stopOpacity: ExpressionSpecification = ["step", ["zoom"], 1, 10.5, ["case", ["any", selected, ["!", ["get", "interchange"]]], 1, 0]];
  return <Source id="focused-line-stops" type="geojson" data={data}>
    <Layer id="focused-line-stop" type="circle" beforeId={BUILDING_LAYER_ID} maxzoom={14.3} paint={{
      "circle-color": lineColor,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, ["case", selected, 4, ["get", "interchange"], 2.5, 1.2],
        13, ["case", selected, 5, ["get", "interchange"], 4, 2]],
      "circle-stroke-color": ["case", ["any", selected, ["get", "interchange"]], dark ? "#edf4ee" : "#183327", dark ? "#15211d" : "#fffdf3"],
      "circle-stroke-width": ["case", selected, 2.5, ["get", "interchange"], 1.5, 0.75],
      "circle-opacity": stopOpacity,
      "circle-stroke-opacity": stopOpacity,
    }}/>
    <Layer id="focused-line-stop-label" type="symbol" maxzoom={12.5} filter={["all", ["!", selected], ["get", "interchange"]]} layout={{
      "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 10,
      ...stationLabelPlacement,
    }} paint={{ "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.4 }}/>
    <Layer id="focused-line-selected-station" type="symbol" maxzoom={12.5} filter={selected} layout={{
      "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 12,
      ...stationLabelPlacement, "text-allow-overlap": true,
    }} paint={{ "text-color": dark ? "#fff" : "#0d241a", "text-halo-color": halo, "text-halo-width": 2 }}/>
  </Source>;
}
