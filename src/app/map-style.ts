import type { ExpressionSpecification, FillExtrusionLayerSpecification, LightSpecification, SkySpecification, StyleSpecification } from "maplibre-gl";
import type { MapTheme } from "./seoul-daylight";
import { STATION_SHELL_PROPERTY } from "../features/subway/station-building-footprints";

const OPENMAPTILES_SOURCE = "openmaptiles";
export const BUILDING_LAYER_ID = "building";
const nativeStationLayer = "building-station-overview";

const buildingHeight: ExpressionSpecification = ["coalesce", ["get", "render_height"], ["get", "height"], 12];

// 밤 테마: 저층은 차분한 블루-슬레이트로 가라앉히고 고층 스카이라인과 일부 창불 톤으로 입체감을 살린다.
const DARK_BUILDING_COLOR: ExpressionSpecification = [
  "case",
  ["==", ["%", ["round", ["*", buildingHeight, 7.3]], 6], 0],
  ["interpolate", ["linear"], buildingHeight, 0, "#211f1b", 40, "#3b3224", 120, "#594833"],
  ["interpolate", ["linear"], buildingHeight, 0, "#141e27", 35, "#1f3142", 95, "#2d4964", 200, "#3d6185"],
];

// 낮 테마: 고층으로 갈수록 밝아지는 건축 스톤 그라데이션으로 스카이라인 층위를 구분한다.
const LIGHT_BUILDING_COLOR: ExpressionSpecification = [
  "interpolate",
  ["linear"],
  buildingHeight,
  0, "#b6bfbb",
  35, "#c8d0cc",
  100, "#d8dfdb",
  200, "#e7ece9",
];

const buildings = {
  type: "fill-extrusion",
  source: OPENMAPTILES_SOURCE,
  "source-layer": "building",
  minzoom: 14,
  paint: {
    "fill-extrusion-color": DARK_BUILDING_COLOR,
    "fill-extrusion-height": buildingHeight,
    "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], ["get", "min_height"], 0],
    "fill-extrusion-vertical-gradient": true,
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
      paint: { "background-color": "#060b10" },
    },
    {
      id: "landuse",
      type: "fill",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "landuse",
      paint: { "fill-color": "#0b1218", "fill-opacity": 0.6 },
    },
    {
      id: "park",
      type: "fill",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "park",
      paint: { "fill-color": "#0c1d18", "fill-opacity": 0.72 },
    },
    {
      id: "water",
      type: "fill",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "water",
      paint: { "fill-color": "#0c2538" },
    },
    {
      id: "waterway",
      type: "line",
      source: OPENMAPTILES_SOURCE,
      "source-layer": "waterway",
      paint: {
        "line-color": "#153d56",
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 16, 2.6],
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
        "line-color": "#1b252e",
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0, 14, 0.52],
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.35, 17, 2.1],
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
        "line-color": "#2f404c",
        "line-opacity": 0.68,
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.55, 16, 4.2],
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

type PaintColorValue = string | ExpressionSpecification;

const LIGHT_COLORS = new Map<string, [property: string, color: PaintColorValue]>([
  ["background", ["background-color", "#eef0e8"]],
  ["landuse", ["fill-color", "#dedfd4"]],
  ["park", ["fill-color", "#b7d4ae"]],
  ["water", ["fill-color", "#9ac4da"]],
  ["waterway", ["line-color", "#84b2c8"]],
  ["road-minor", ["line-color", "#bcc2ba"]],
  ["road-major", ["line-color", "#9aa8a4"]],
  ["rail", ["line-color", "#7d8c8e"]],
  [BUILDING_LAYER_ID, ["fill-extrusion-color", LIGHT_BUILDING_COLOR]],
  [nativeStationLayer, ["fill-extrusion-color", LIGHT_BUILDING_COLOR]],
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
    return typeof value === "string" || Array.isArray(value)
      ? [{ layerId: layer.id, property, value: value as PaintColorValue }]
      : [];
  });
}

/** 기본 3D 지도에서도 건물 입면 명암과 원거리 대기 깊이감이 살아나도록 테마별 광원·안개를 제공한다. */
export function getDefaultMapAtmosphere(theme: MapTheme): { light: LightSpecification; sky: SkySpecification } {
  if (theme === "light") {
    return {
      light: { anchor: "map", position: [1.15, 145, 40], color: "#fff6e6", intensity: 0.42 },
      sky: {
        "sky-color": "#9dc0dc",
        "horizon-color": "#dbe6ec",
        "fog-color": "#dbe6ec",
        "sky-horizon-blend": 0.7,
        "horizon-fog-blend": 0.55,
        "fog-ground-blend": 0.35,
        "atmosphere-blend": 0,
      },
    };
  }
  return {
    light: { anchor: "map", position: [1.15, 135, 42], color: "#c4d7f2", intensity: 0.48 },
    sky: {
      "sky-color": "#0b1424",
      "horizon-color": "#1c2c42",
      "fog-color": "#132033",
      "sky-horizon-blend": 0.65,
      "horizon-fog-blend": 0.55,
      "fog-ground-blend": 0.35,
      "atmosphere-blend": 0,
    },
  };
}
