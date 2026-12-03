import { useMemo } from "react";
import { Layer, Source } from "react-map-gl/maplibre";
import type { ExpressionSpecification } from "maplibre-gl";
import type { OperatingLine } from "../subway/capital-network";
import { focusStops } from "./line-interchanges";
import type { MapTheme } from "../../app/seoul-daylight";

export default function FocusedLineStops({ line, stationId, theme = "dark" }: { line: OperatingLine; stationId?: string; theme?: MapTheme }) {
  const dark = theme === "dark";
  const ink = dark ? "#e5f2eb" : "#183327", halo = dark ? "#10211a" : "#fffdf3";
  const data = useMemo(() => focusStops(line), [line]);
  const selected: ExpressionSpecification = ["==", ["get", "id"], stationId ?? ""];
  return <Source id="focused-line-stops" type="geojson" data={data}>
    <Layer id="focused-line-stop" type="circle" maxzoom={14.3} paint={{
      "circle-color": line.color,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, ["case", selected, 4, ["get", "interchange"], 2.5, 1.2],
        13, ["case", selected, 5, ["get", "interchange"], 4, 2]],
      "circle-stroke-color": ["case", ["any", selected, ["get", "interchange"]], dark ? "#edf4ee" : "#183327", dark ? "#15211d" : "#fffdf3"],
      "circle-stroke-width": ["case", selected, 2.5, ["get", "interchange"], 1.5, 0.75],
    }}/>
    <Layer id="focused-line-stop-label" type="symbol" maxzoom={12.5} filter={["all", ["!", selected], ["get", "interchange"]]} layout={{
      "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 10,
      "text-variable-anchor": ["top", "bottom", "left", "right"], "text-radial-offset": 0.65, "text-padding": 3,
    }} paint={{ "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.4 }}/>
    <Layer id="focused-line-selected-station" type="symbol" maxzoom={12.5} filter={selected} layout={{
      "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 12,
      "text-anchor": "bottom", "text-offset": [0, -0.7], "text-allow-overlap": true,
    }} paint={{ "text-color": dark ? "#fff" : "#0d241a", "text-halo-color": halo, "text-halo-width": 2 }}/>
  </Source>;
}
