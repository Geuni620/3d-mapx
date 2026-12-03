import type { FillExtrusionLayerSpecification, StyleSpecification } from "maplibre-gl";
import type { MapTheme } from "./seoul-daylight";
import { STATION_SHELL_PROPERTY } from "../features/subway/station-building-footprints";

const OPENMAPTILES_SOURCE = "openmaptiles";
export const BUILDING_LAYER_ID = "building";
const nativeStationLayer = "building-station-overview";

const buildings = {
  type: "fill-extrusion",
  source: OPENMAPTILES_SOURCE,
  "source-layer": "building",
  minzoom: 14,
  paint: {
    "fill-extrusion-color": "#111619",
    "fill-extrusion-height": ["coalesce", ["get", "render_height"], ["get", "height"], 12],
    "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], ["get", "min_height"], 0],
    // 지표에 그린 광역 선로가 가까운 건물의 벽과 지붕을 비치지 않게 한다.
    "fill-extrusion-opacity": 1,
  },
} satisfies Omit<FillExtrusionLayerSpecification, "id">;

// MapLibre 스타일 객체입니다. 어두운 베이스맵, 폰트/아이콘 리소스,
// OpenFreeMap 벡터 타일 소스, 기본 지도 레이어를 여기서 제어합니다.
// 지하철 노선과 역은 React <Source>/<Layer>로 별도 추가합니다.
export const SEOUL_TRANSIT_DARK_STYLE = {
  version: 8,
  name: "Seoul Transit Dark",
  // 지도 라벨처럼 symbol layer의 텍스트를 그릴 때 쓰는 글자 모양 데이터입니다.
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  // 지도 아이콘을 그릴 때 쓰는 sprite 리소스입니다.
  sprite: "https://tiles.openfreemap.org/sprites/ofm_f384/ofm",
  sources: {
    [OPENMAPTILES_SOURCE]: {
      // 아래 레이어들이 참조하는 OpenFreeMap 벡터 타일 소스입니다.
      type: "vector",
      url: "https://tiles.openfreemap.org/planet",
    },
  },
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": "#020403" },
    },
    {
      id: "landuse",
      type: "fill",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "landuse",
      paint: { "fill-color": "#050806", "fill-opacity": 0.54 },
    },
    {
      id: "park",
      type: "fill",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "park",
      paint: { "fill-color": "#07120d", "fill-opacity": 0.56 },
    },
    {
      id: "water",
      type: "fill",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "water",
      paint: { "fill-color": "#01080a" },
    },
    {
      id: "waterway",
      type: "line",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "waterway",
      paint: {
        "line-color": "#0a2528",
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.4, 16, 2.4],
      },
    },
    {
      id: "road-minor",
      type: "line",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "transportation",
      filter: [
        "match",
        ["get", "class"],
        ["minor", "service", "track"],
        true,
        false,
      ],
      paint: {
        "line-color": "#15191a",
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0, 14, 0.42],
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.3, 17, 2],
      },
    },
    {
      id: "road-major",
      type: "line",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "transportation",
      filter: [
        "match",
        ["get", "class"],
        ["primary", "secondary", "tertiary", "trunk", "motorway"],
        true,
        false,
      ],
      paint: {
        "line-color": "#232827",
        "line-opacity": 0.52,
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.5, 16, 4],
      },
    },
    {
      id: "rail",
      type: "line",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "transportation",
      filter: ["==", ["get", "class"], "rail"],
      paint: {
        "line-color": "#343b3d",
        "line-opacity": 0.36,
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 17, 1.8],
      },
    },
    {
      ...buildings,
      id: BUILDING_LAYER_ID,
      filter: ["!", ["has", STATION_SHELL_PROPERTY]],
    },
    {
      ...buildings,
      id: nativeStationLayer,
      // 정수 줌마다 재평가되는 벡터 타일 필터 대신 레이어의 소수 줌 경계를 쓴다.
      maxzoom: 14.3,
      filter: ["has", STATION_SHELL_PROPERTY],
    },
  ],
} satisfies StyleSpecification;

const LIGHT_COLORS = new Map<string, [property: string, color: string]>([
  ["background", ["background-color", "#eef0e8"]],
  ["landuse", ["fill-color", "#dedfd4"]],
  ["park", ["fill-color", "#b6d0ad"]],
  ["water", ["fill-color", "#a9cddc"]],
  ["waterway", ["line-color", "#8bb5c8"]],
  ["road-minor", ["line-color", "#b8bdb4"]],
  ["road-major", ["line-color", "#9ca9a5"]],
  ["rail", ["line-color", "#7d8c8e"]],
  [BUILDING_LAYER_ID, ["fill-extrusion-color", "#aeb8b8"]],
  [nativeStationLayer, ["fill-extrusion-color", "#aeb8b8"]],
]);

const SEOUL_TRANSIT_LIGHT_STYLE: StyleSpecification = {
  ...SEOUL_TRANSIT_DARK_STYLE,
  name: "Seoul Transit Light",
  layers: SEOUL_TRANSIT_DARK_STYLE.layers.map(layer => {
    const color = LIGHT_COLORS.get(layer.id);
    if (!color) return layer;
    const lightLayer = { ...layer };
    lightLayer.paint = { ...layer.paint, [color[0]]: color[1] };
    return lightLayer;
  }),
};

export const SEOUL_TRANSIT_STYLES = {
  dark: SEOUL_TRANSIT_DARK_STYLE,
  light: SEOUL_TRANSIT_LIGHT_STYLE,
} satisfies Record<MapTheme, StyleSpecification>;

export function getSeoulTransitColors(theme: MapTheme) {
  return SEOUL_TRANSIT_STYLES[theme].layers.flatMap(layer => {
    const color = LIGHT_COLORS.get(layer.id);
    if (!color || !("paint" in layer)) return [];
    const property = color[0];
    const value = (layer.paint as Record<string, unknown>)[property];
    return typeof value === "string" ? [{ layerId: layer.id, property, value }] : [];
  });
}
