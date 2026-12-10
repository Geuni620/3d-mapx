import type { ExpressionSpecification, SymbolLayerSpecification } from "maplibre-gl";
import type { MapTheme } from "../../app/seoul-daylight";
import { SUBWAY_STATION_LABEL_LAYER_ID } from "./subway-layer-ids";

export const stationLabelPlacement = {
  "text-variable-anchor": ["bottom", "top", "left", "right", "bottom-left", "bottom-right"],
  "text-radial-offset": .95,
  "text-padding": 3,
  "text-max-width": 30,
  "text-pitch-alignment": "viewport",
  "text-rotation-alignment": "viewport",
} satisfies NonNullable<SymbolLayerSpecification["layout"]>;

export function stationLabelLayout(
  lineProperty: "lineNumber" | "line",
  focusedLineId?: string,
): NonNullable<SymbolLayerSpecification["layout"]> {
  return {
    "text-field": ["get", "name"],
    "text-font": ["Noto Sans Regular"],
    "text-size": ["interpolate", ["linear"], ["zoom"], 12.5, 10.5, 15, 13],
    ...stationLabelPlacement,
    "text-allow-overlap": false,
    "text-ignore-placement": false,
    "symbol-sort-key": focusedLineId === undefined ? 0 : ["case", ["==", ["get", lineProperty], focusedLineId], 0, 1],
  };
}

export function stationLabelPaint(
  theme: MapTheme,
  lineProperty: "lineNumber" | "line",
  focusedLineId?: string,
): NonNullable<SymbolLayerSpecification["paint"]> {
  const dark = theme === "dark";
  const opacity: ExpressionSpecification = focusedLineId === undefined
    ? ["interpolate", ["linear"], ["zoom"], 12.5, 0.72, 13.2, 1]
    : [
        "interpolate", ["linear"], ["zoom"],
        12.5, ["case", ["==", ["get", lineProperty], focusedLineId], 0.85, 0.18],
        13.2, ["case", ["==", ["get", lineProperty], focusedLineId], 1, 0.24],
      ];
  return {
    "text-color": dark ? "#dfede6" : "#20352a",
    "text-halo-color": dark ? "#0d1612" : "#fffdf5",
    "text-halo-width": 1.8,
    "text-opacity": opacity,
  };
}

const labels = ["capital-interchange-stop", "capital-regional-label", SUBWAY_STATION_LABEL_LAYER_ID, "focused-line-stop-label", "focused-line-selected-station"];

// 확대·스타일 복원 뒤 늦게 붙는 역사 외관과 승강장도 역명보다 먼저 그려야 한다.
export function orderStationLabels(map: {
  getLayersOrder(): string[];
  getLayer(id:string): {type:string} | undefined;
  moveLayer(id:string,before?:string): unknown;
}) {
  const order = map.getLayersOrder();
  const lastGeometry = order.findLastIndex(id => {
    const type = map.getLayer(id)?.type;
    return type === "custom" || type === "fill-extrusion" || id === "station-map-exit-labels";
  });
  const present = labels.filter(id => order.includes(id));
  const misplaced = present.some((id,i) => order.indexOf(id) < (i ? order.indexOf(present[i-1]) : lastGeometry));
  if (!misplaced) return;
  const before = order.slice(lastGeometry + 1).find(id => !present.includes(id));
  for (const id of present) map.moveLayer(id, before);
}
