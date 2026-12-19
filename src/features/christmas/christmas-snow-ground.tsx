import { useEffect, useRef } from "react";
import { useMap } from "react-map-gl/maplibre";
import type {
  ExpressionSpecification,
  FillExtrusionLayerSpecification,
  LineLayerSpecification,
  Map as LibreMap,
} from "maplibre-gl";
import { BUILDING_LAYER_ID, getSeoulTransitColors } from "../../app/map-style";
import type { MapTheme } from "../../app/seoul-daylight";
import { STATION_SHELL_PROPERTY } from "../subway/station-building-footprints";
import { computeSnowProgress, parseSnowOverride } from "./christmas-snow-state";

const CHRISTMAS_SNOW_CAP_LAYER_ID = "christmas-building-snow-cap";
const CHRISTMAS_ROAD_GLOW_LAYER_ID = "christmas-road-warm-glow";
const CHRISTMAS_WINDOW_PATTERN_ID = "christmas-night-windows";

const BUILDING_HEIGHT: ExpressionSpecification = ["coalesce", ["get", "render_height"], ["get", "height"], 12];

interface SnowPalette {
  background: [string, string];
  landuse: [string, string];
  park: [string, string];
  roadMinor: [string, string];
  roofCap: string;
}

const SNOW_PALETTES: Record<MapTheme, SnowPalette> = {
  dark: {
    background: ["#060b10", "#223449"],
    landuse: ["#0b1218", "#324c66"],
    park: ["#0c1d18", "#7ea2c2"],
    roadMinor: ["#1b252e", "#5b7996"],
    roofCap: "#e4f0fd",
  },
  light: {
    background: ["#eef0e8", "#f7fafe"],
    landuse: ["#dedfd4", "#eef4fa"],
    park: ["#b7d4ae", "#dfeaf4"],
    roadMinor: ["#bcc2ba", "#dce6f0"],
    roofCap: "#f9fcff",
  },
};

function parseHex(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function lerpHex(from: string, to: string, t: number): string {
  const [r1, g1, b1] = parseHex(from);
  const [r2, g2, b2] = parseHex(to);
  const clamped = Math.max(0, Math.min(1, t));
  const r = Math.round(r1 + (r2 - r1) * clamped);
  const g = Math.round(g1 + (g2 - g1) * clamped);
  const b = Math.round(b1 + (b2 - b1) * clamped);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function ensureRoofSnowLayer(map: LibreMap, theme: MapTheme): void {
  if (map.getLayer(CHRISTMAS_SNOW_CAP_LAYER_ID) || !map.getLayer(BUILDING_LAYER_ID)) return;
  const layer: FillExtrusionLayerSpecification = {
    id: CHRISTMAS_SNOW_CAP_LAYER_ID,
    type: "fill-extrusion",
    source: "openmaptiles",
    "source-layer": "building",
    minzoom: 14,
    filter: ["!", ["has", STATION_SHELL_PROPERTY]],
    paint: {
      "fill-extrusion-color": SNOW_PALETTES[theme].roofCap,
      "fill-extrusion-base": BUILDING_HEIGHT,
      "fill-extrusion-height": ["+", BUILDING_HEIGHT, 0.08],
      "fill-extrusion-opacity": 0,
      "fill-extrusion-vertical-gradient": false,
    },
  };
  const layers = map.getStyle()?.layers ?? [];
  const buildingIdx = layers.findIndex(item => item.id === BUILDING_LAYER_ID);
  const beforeId = buildingIdx >= 0 && buildingIdx + 1 < layers.length ? layers[buildingIdx + 1].id : undefined;
  map.addLayer(layer, beforeId);
}

function ensureNightWindowPattern(map: LibreMap): void {
  if (map.hasImage(CHRISTMAS_WINDOW_PATTERN_ID)) return;
  // 256px(pixelRatio 2) 캔버스에 16×16 세밀한 창문 격자를 그려 원경·근경 모두 뭉개짐 없는 서울 야경 커튼월을 표현한다.
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#111c2b";
  ctx.fillRect(0, 0, size, size);

  const cols = 16;
  const rows = 16;
  const cellW = size / cols;
  const cellH = size / rows;
  const warmPalette = ["#f4c06c", "#ffd98c", "#ffebc4", "#e39f4e", "#9ec2e6"];

  for (let r = 0; r < rows; r += 1) {
    // 층간 어두운 슬래브 띠
    ctx.fillStyle = "#0a121d";
    ctx.fillRect(0, r * cellH, size, 3);

    for (let c = 0; c < cols; c += 1) {
      const hash = ((r * 73 + c * 41 + r * c * 23 + ((r ^ c) * 13)) & 0xff) % 100;
      const wx = c * cellW + 2.5;
      const wy = r * cellH + 4;
      const ww = cellW - 5;
      const wh = cellH - 6.5;

      if (hash < 30) {
        // 따뜻한 실내 창문 불빛(부드러운 수직 그라데이션)
        const baseColor = warmPalette[hash % warmPalette.length];
        const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
        grad.addColorStop(0, baseColor);
        grad.addColorStop(1, hash % 5 === 4 ? "#56799e" : "#ad6d26");
        ctx.fillStyle = grad;
        ctx.fillRect(wx, wy, ww, wh);
      } else if (hash < 50) {
        // 희미하게 밤하늘이 비치는 유리창
        ctx.fillStyle = "#1b2e42";
        ctx.fillRect(wx, wy, ww, wh);
      } else {
        // 불 꺼진 심야 창문
        ctx.fillStyle = "#0d1623";
        ctx.fillRect(wx, wy, ww, wh);
      }
    }
  }

  const imageData = ctx.getImageData(0, 0, size, size);
  map.addImage(
    CHRISTMAS_WINDOW_PATTERN_ID,
    {
      width: size,
      height: size,
      data: new Uint8Array(imageData.data.buffer),
    },
    { pixelRatio: 2 },
  );
}

function ensureRoadGlowLayer(map: LibreMap, theme: MapTheme): void {
  if (theme !== "dark") {
    if (map.getLayer(CHRISTMAS_ROAD_GLOW_LAYER_ID)) map.removeLayer(CHRISTMAS_ROAD_GLOW_LAYER_ID);
    return;
  }
  if (map.getLayer(CHRISTMAS_ROAD_GLOW_LAYER_ID) || !map.getLayer(BUILDING_LAYER_ID)) return;
  const glowLayer: LineLayerSpecification = {
    id: CHRISTMAS_ROAD_GLOW_LAYER_ID,
    type: "line",
    source: "openmaptiles",
    "source-layer": "transportation",
    filter: ["match", ["get", "class"], ["primary", "secondary", "tertiary", "trunk", "motorway"], true, false],
    paint: {
      "line-color": "#ffb85c",
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.06, 15, 0.24, 18, 0.3],
      "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2, 15, 7, 18, 13],
      "line-blur": 4.5,
    },
  };
  map.addLayer(glowLayer, BUILDING_LAYER_ID);
}

function applySnowPaint(map: LibreMap, theme: MapTheme, progress: number): void {
  if (!map.style?.getLayer("background")) return;
  ensureRoofSnowLayer(map, theme);
  ensureRoadGlowLayer(map, theme);
  if (theme === "dark" && map.getLayer(BUILDING_LAYER_ID)) {
    ensureNightWindowPattern(map);
    map.setPaintProperty(BUILDING_LAYER_ID, "fill-extrusion-pattern", CHRISTMAS_WINDOW_PATTERN_ID);
  } else if (map.getLayer(BUILDING_LAYER_ID)) {
    map.setPaintProperty(BUILDING_LAYER_ID, "fill-extrusion-pattern", undefined);
  }
  const p = SNOW_PALETTES[theme];
  const updates: [string, string, string][] = [
    ["background", "background-color", lerpHex(p.background[0], p.background[1], progress)],
    ["landuse", "fill-color", lerpHex(p.landuse[0], p.landuse[1], progress)],
    ["park", "fill-color", lerpHex(p.park[0], p.park[1], progress)],
    ["road-minor", "line-color", lerpHex(p.roadMinor[0], p.roadMinor[1], progress)],
  ];
  for (const [layerId, prop, value] of updates) {
    if (map.getLayer(layerId)) map.setPaintProperty(layerId, prop, value);
  }
  if (map.getLayer(CHRISTMAS_SNOW_CAP_LAYER_ID)) {
    const capThickness = 0.08 + progress * 1.05;
    map.setPaintProperty(CHRISTMAS_SNOW_CAP_LAYER_ID, "fill-extrusion-color", p.roofCap);
    map.setPaintProperty(CHRISTMAS_SNOW_CAP_LAYER_ID, "fill-extrusion-height", ["+", BUILDING_HEIGHT, capThickness]);
    map.setPaintProperty(CHRISTMAS_SNOW_CAP_LAYER_ID, "fill-extrusion-opacity", Math.min(0.94, progress * 1.05));
  }
}

function restoreBasePaint(map: LibreMap, theme: MapTheme): void {
  if (map.getLayer(CHRISTMAS_SNOW_CAP_LAYER_ID)) {
    map.removeLayer(CHRISTMAS_SNOW_CAP_LAYER_ID);
  }
  if (map.getLayer(CHRISTMAS_ROAD_GLOW_LAYER_ID)) {
    map.removeLayer(CHRISTMAS_ROAD_GLOW_LAYER_ID);
  }
  if (map.getLayer(BUILDING_LAYER_ID)) {
    map.setPaintProperty(BUILDING_LAYER_ID, "fill-extrusion-pattern", undefined);
  }
  if (!map.style?.getLayer("background")) return;
  for (const { layerId, property, value } of getSeoulTransitColors(theme)) {
    if (map.getLayer(layerId)) map.setPaintProperty(layerId, property, value);
  }
}

/**
 * 크리스마스 모드에서 시간이 지남에 따라 건물 옥상과 공원·지면 위로
 * 눈이 서서히 쌓이는 변화를 MapLibre 페인트와 3D 옥상 설관 레이어로 표현한다.
 */
export function ChristmasSnowGround({
  theme,
  forcedProgress = null,
  onProgress,
}: {
  theme: MapTheme;
  forcedProgress?: number | null;
  onProgress?: (progress: number) => void;
}) {
  const { current: mapRef } = useMap();
  const forcedRef = useRef(forcedProgress);
  forcedRef.current = forcedProgress;

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || forcedProgress === null) return;
    applySnowPaint(map, theme, forcedProgress);
    onProgress?.(forcedProgress);
  }, [mapRef, theme, forcedProgress, onProgress]);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;

    const urlOverride = parseSnowOverride(location.search);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const startedAt = performance.now();
    let progress = forcedRef.current ?? urlOverride ?? (reduced ? 0.85 : 0.06);

    const sync = () => {
      const value = forcedRef.current ?? progress;
      applySnowPaint(map, theme, value);
      onProgress?.(value);
    };

    sync();
    map.on("style.load", sync);
    map.on("styledata", sync);

    let timer = 0;
    if (forcedRef.current === null && urlOverride === null && !reduced) {
      timer = window.setInterval(() => {
        if (document.hidden || forcedRef.current !== null) return;
        const next = Math.max(0.06, computeSnowProgress(performance.now() - startedAt));
        progress = next;
        sync();
        if (next >= 1) window.clearInterval(timer);
      }, 240);
    }

    return () => {
      if (timer) window.clearInterval(timer);
      map.off("style.load", sync);
      map.off("styledata", sync);
      restoreBasePaint(map, theme);
    };
  }, [mapRef, theme, onProgress]);

  return null;
}
