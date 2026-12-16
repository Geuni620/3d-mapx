import { useEffect, useMemo } from "react";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import type { ExpressionSpecification } from "maplibre-gl";
import { BUILDING_LAYER_ID } from "../app/map-style";
import type { MapTheme } from "../app/seoul-daylight";
import { getCapitalLineColor } from "../features/subway/capital-line-colors";
import {
  interchangeComplexes,
  interchangeIconName,
  interchangeRingGeoJson,
} from "../features/atlas/line-interchanges";

export const INTERCHANGE_STOP = "capital-interchange-stop";

const ICON_CANVAS_SIZE = 48;
const ICON_PIXEL_RATIO = 2;

function createInterchangeRingImage(colors: readonly string[], dark: boolean): ImageData | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = ICON_CANVAS_SIZE;
  canvas.height = ICON_CANVAS_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const center = ICON_CANVAS_SIZE / 2;
  const count = Math.max(colors.length, 1);
  const gap = count >= 4 ? 0.1 : 0.13;
  const step = (Math.PI * 2) / count;
  const startOffset = -Math.PI / 2;

  ctx.clearRect(0, 0, ICON_CANVAS_SIZE, ICON_CANVAS_SIZE);

  // 배경과 선로 위에서도 다중 노선색 링이 또렷하게 보이도록 얇은 외곽 바탕을 둔다.
  ctx.beginPath();
  ctx.arc(center, center, 19, 0, Math.PI * 2);
  ctx.fillStyle = dark ? "rgba(13, 22, 18, 0.9)" : "rgba(255, 253, 247, 0.96)";
  ctx.fill();

  ctx.lineWidth = 5.4;
  ctx.lineCap = "butt";
  for (let i = 0; i < count; i++) {
    const start = startOffset + i * step + gap / 2;
    const end = startOffset + (i + 1) * step - gap / 2;
    ctx.beginPath();
    ctx.arc(center, center, 13.8, start, end);
    ctx.strokeStyle = colors[i];
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(center, center, 10.6, 0, Math.PI * 2);
  ctx.fillStyle = dark ? "#111b16" : "#fffdf7";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(center, center, 10.2, 0, Math.PI * 2);
  ctx.lineWidth = 1;
  ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.14)" : "rgba(24, 51, 39, 0.14)";
  ctx.stroke();

  return ctx.getImageData(0, 0, ICON_CANVAS_SIZE, ICON_CANVAS_SIZE);
}

interface InterchangeStationLayersProps {
  theme: MapTheme;
  visible: boolean;
  focusedLineId?: string;
}

export function InterchangeStationLayers({ theme, visible, focusedLineId }: InterchangeStationLayersProps) {
  const { current: mapRef } = useMap();
  const dark = theme === "dark";
  // 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const data = useMemo(() => interchangeRingGeoJson(theme), [theme]);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;

    const paletteByIcon = new Map<string, string[]>();
    for (const complex of interchangeComplexes) {
      const colors = complex.lines.map(line => getCapitalLineColor(line.lineId, theme));
      const name = interchangeIconName(theme, colors);
      if (!paletteByIcon.has(name)) paletteByIcon.set(name, colors);
    }

    const ensureImage = (name: string, colors: readonly string[]) => {
      if (map.hasImage(name)) return;
      const image = createInterchangeRingImage(colors, dark);
      if (image) map.addImage(name, image, { pixelRatio: ICON_PIXEL_RATIO });
    };

    const registerAll = () => {
      for (const [name, colors] of paletteByIcon) ensureImage(name, colors);
    };

    const onMissing = (event: { id: string }) => {
      const colors = paletteByIcon.get(event.id);
      if (colors) ensureImage(event.id, colors);
    };

    registerAll();
    map.on("styleimagemissing", onMissing);
    map.on("styledata", registerAll);
    return () => {
      map.off("styleimagemissing", onMissing);
      map.off("styledata", registerAll);
    };
  }, [mapRef, theme, dark]);

  function emphasis(normal: number, selected: number, background: number): number | ExpressionSpecification {
    return focusedLineId === undefined
      ? normal
      : ["case", ["!=", ["index-of", `,${focusedLineId},`, ["get", "lineIds"]], -1], selected, background];
  }

  return (
    <Source id="capital-interchange-stops" type="geojson" data={data}>
      <Layer
        id={INTERCHANGE_STOP}
        type="symbol"
        beforeId={BUILDING_LAYER_ID}
        minzoom={10.5}
        maxzoom={14.3}
        layout={{
          visibility: visible ? "visible" : "none",
          "icon-image": ["get", "icon"],
          "icon-size": [
            "interpolate", ["linear"], ["zoom"],
            10.5, emphasis(0.56, 0.72, 0.44),
            12.5, emphasis(0.76, 0.94, 0.6),
            14.2, emphasis(0.92, 1.08, 0.72),
          ],
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "symbol-sort-key": emphasis(0, 1, 0),
        }}
        paint={{
          "icon-opacity": emphasis(1, 1, 0.22),
        }}
      />
    </Source>
  );
}
