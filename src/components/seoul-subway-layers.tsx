import { useMemo } from "react";
import { Layer, Source } from "react-map-gl/maplibre";
import type { MapTheme } from "../app/seoul-daylight";
import { SUBWAY_STATION_LABEL_LAYER_ID } from "../features/subway/subway-layer-ids";
import { stationLabelLayout, stationLabelPaint } from "../features/subway/station-labels";
import {
  createSubwayStationGeoJson,
  createLine1SectionLabelGeoJson,
  type SubwayStationMapPoint,
} from "../features/subway/subway-geojson";

interface SeoulSubwayLayersProps {
  stations: SubwayStationMapPoint[];
  theme: MapTheme;
  showRouteLabels: boolean;
  focusedLineId?: string;
}

export function SeoulSubwayLayers({ stations, theme, showRouteLabels, focusedLineId }: SeoulSubwayLayersProps) {
  // 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const stationGeoJson = useMemo(() => createSubwayStationGeoJson(stations), [stations]);

  // 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const sectionLabels = useMemo(() => createLine1SectionLabelGeoJson(stations), [stations]);

  return <>
    <Source id="seoul-subway-stations" type="geojson" data={stationGeoJson}>
      <Layer
        id={SUBWAY_STATION_LABEL_LAYER_ID}
        type="symbol"
        minzoom={12.5}
        layout={stationLabelLayout("lineNumber", focusedLineId)}
        paint={stationLabelPaint(theme, "lineNumber", focusedLineId)}
      />
    </Source>
    {showRouteLabels && sectionLabels.features.length > 0 &&
      <Source id="line-1-section-labels" type="geojson" data={sectionLabels}>
        <Layer id="line-1-section-label" type="symbol" minzoom={10.75} layout={{
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 12,
          "text-offset": [0, 1],
          "text-anchor": "top",
        }} paint={{
          "text-color": theme === "light" ? "#083c76" : "#cae6ff",
          "text-halo-color": theme === "light" ? "#f5faff" : "#071b35",
          "text-halo-width": 2,
        }} />
      </Source>}
  </>;
}
