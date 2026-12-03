import { useMemo } from "react";
import { Layer, Source } from "react-map-gl/maplibre";
import type { ExpressionSpecification } from "maplibre-gl";
import type { OperatingLine } from "../subway/capital-network";
import { focusStops } from "./line-interchanges";

export default function FocusedLineStops({ line, stationId }: { line: OperatingLine; stationId?: string }) {
  const data = useMemo(() => focusStops(line), [line]);
  const selected: ExpressionSpecification = ["==", ["get", "id"], stationId ?? ""];
  return <Source id="focused-line-stops" type="geojson" data={data}>
    <Layer id="focused-line-stop" type="circle" maxzoom={14.3} paint={{
      "circle-color": line.color,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, ["case", selected, 4, ["get", "interchange"], 2.5, 1.2],
        13, ["case", selected, 5, ["get", "interchange"], 4, 2]],
      "circle-stroke-color": ["case", ["any", selected, ["get", "interchange"]], "#edf4ee", "#15211d"],
      "circle-stroke-width": ["case", selected, 2.5, ["get", "interchange"], 1.5, 0.75],
    }}/>
    <Layer id="focused-line-stop-label" type="symbol" maxzoom={12.5} filter={["all", ["!", selected], ["get", "interchange"]]} layout={{
      "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 10,
      "text-variable-anchor": ["top", "bottom", "left", "right"], "text-radial-offset": 0.65, "text-padding": 3,
    }} paint={{ "text-color": "#e5f2eb", "text-halo-color": "#10211a", "text-halo-width": 1.4 }}/>
    <Layer id="focused-line-selected-station" type="symbol" maxzoom={12.5} filter={selected} layout={{
      "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 12,
      "text-anchor": "bottom", "text-offset": [0, -0.7], "text-allow-overlap": true,
    }} paint={{ "text-color": "#fff", "text-halo-color": "#10211a", "text-halo-width": 2 }}/>
  </Source>;
}
