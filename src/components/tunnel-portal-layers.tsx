import { useEffect, useMemo } from "react";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import type { ExpressionSpecification } from "maplibre-gl";
import { BUILDING_LAYER_ID } from "../app/map-style";
import type { MapTheme } from "../app/seoul-daylight";
import { tunnelPortalsGeoJson } from "../features/subway/tunnel-portals";

const PORTAL_ICON_SIZE = 36;
const PORTAL_PIXEL_RATIO = 2;

function portalIconId(theme: MapTheme) {
  return `subway-tunnel-portal:${theme}`;
}

function createPortalIconImage(dark: boolean): ImageData | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = PORTAL_ICON_SIZE;
  canvas.height = PORTAL_ICON_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const c = PORTAL_ICON_SIZE / 2;
  ctx.clearRect(0, 0, PORTAL_ICON_SIZE, PORTAL_ICON_SIZE);

  // 원형 배경 배지
  ctx.beginPath();
  ctx.arc(c, c, 14.5, 0, Math.PI * 2);
  ctx.fillStyle = dark ? "rgba(10, 20, 26, 0.94)" : "rgba(255, 253, 248, 0.96)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = dark ? "#38bdf8" : "#0284c7";
  ctx.stroke();

  // 아치형 터널 입구 기호
  ctx.beginPath();
  ctx.moveTo(c - 7, c + 5.5);
  ctx.lineTo(c - 7, c - 0.5);
  ctx.arc(c, c - 0.5, 7, Math.PI, 0, false);
  ctx.lineTo(c + 7, c + 5.5);
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.strokeStyle = dark ? "#e0f2fe" : "#0c4a6e";
  ctx.stroke();

  // 터널 바닥 기준선
  ctx.beginPath();
  ctx.moveTo(c - 3.2, c + 5.5);
  ctx.lineTo(c + 3.2, c + 5.5);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = dark ? "#38bdf8" : "#0284c7";
  ctx.stroke();

  return ctx.getImageData(0, 0, PORTAL_ICON_SIZE, PORTAL_ICON_SIZE);
}

export function TunnelPortalLayers({
  theme,
  visible,
  focusedLineId,
}: {
  theme: MapTheme;
  visible: boolean;
  focusedLineId?: string;
}) {
  const { current: mapRef } = useMap();
  const dark = theme === "dark";
  const iconId = portalIconId(theme);
  // 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const data = useMemo(() => tunnelPortalsGeoJson(), []);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;

    const ensure = () => {
      if (map.hasImage(iconId)) return;
      const image = createPortalIconImage(dark);
      if (image) map.addImage(iconId, image, { pixelRatio: PORTAL_PIXEL_RATIO });
    };
    const onMissing = (event: { id: string }) => {
      if (event.id === iconId) ensure();
    };
    ensure();
    map.on("styledata", ensure);
    map.on("styleimagemissing", onMissing);
    return () => {
      map.off("styledata", ensure);
      map.off("styleimagemissing", onMissing);
    };
  }, [mapRef, iconId, dark]);

  const opacity: number | ExpressionSpecification = focusedLineId === undefined
    ? ["interpolate", ["linear"], ["zoom"], 13.4, 0, 14.0, 0.94]
    : [
        "interpolate", ["linear"], ["zoom"],
        13.4, 0,
        14.0, ["case", ["==", ["get", "lineNumber"], focusedLineId], 0.98, 0.22],
      ];

  return (
    <Source id="subway-tunnel-portals" type="geojson" data={data}>
      <Layer
        id="subway-tunnel-portal-icons"
        type="symbol"
        beforeId={BUILDING_LAYER_ID}
        minzoom={13.4}
        layout={{
          visibility: visible ? "visible" : "none",
          "icon-image": iconId,
          "icon-size": ["interpolate", ["linear"], ["zoom"], 13.5, 0.72, 16, 1.0],
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        }}
        paint={{
          "icon-opacity": opacity,
        }}
      />
    </Source>
  );
}
