import type { Map as MapLibreMap } from "maplibre-gl";
import type { MapTheme } from "../../../app/seoul-daylight";

export const TRANSITION_MS = 1500;
const outline = "xray-building-footprints";
const opacity: Record<string, number> = {
  background: .12, landuse: .10, park: .15, water: .22, waterway: .30,
  "road-minor": .24, "road-major": .34, rail: .30, building: .19, "building-station-overview": .19,
  "station-map-solids": .12,
};

export function xraySurface(map: MapLibreMap, theme: MapTheme, overview = false) {
  const container = map.getContainer();
  const background = container.style.background;
  const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : TRANSITION_MS;
  let active = false;
  let restoreFrame = 0;
  const hidden = new Map<string, "visible" | "none" | undefined>();
  const saved = new Map<string, { key: string; value: unknown; transition: unknown }>();
  function apply() {
    if (!active || !map.getLayer("background")) return;
    if (overview) for (const id of map.getLayersOrder()) {
      const layer = map.getLayer(id);
      if (!layer || hidden.has(id) || layer.type === "custom" || layer.type === "background") continue;
      if (layer.type === "fill-extrusion" || layer.type === "symbol" || layer.type === "circle" ||
          id.startsWith("atlas-") || id.startsWith("station-") || id.startsWith("seoul-subway") || id.startsWith("capital-")) {
        hidden.set(id,map.getLayoutProperty(id,"visibility") as "visible" | "none" | undefined);
        map.setLayoutProperty(id,"visibility","none");
      }
    }
    for (const [id, value] of Object.entries(opacity)) {
      const layer = map.getLayer(id);
      if (!layer || saved.has(id)) continue;
      const key = layer.type + "-opacity";
      saved.set(id, { key, value: map.getPaintProperty(id, key), transition: map.getPaintProperty(id, key + "-transition") });
      map.setPaintProperty(id, key + "-transition", { duration });
      map.setPaintProperty(id, key, value);
    }
    if (!overview && !map.getLayer(outline) && map.getLayer("building") && map.getLayersOrder().includes("building") && Boolean(map.getSource("openmaptiles"))) {
      map.addLayer({ id: outline, type: "line", source: "openmaptiles", "source-layer": "building", minzoom: 14,
        paint: { "line-width": .85, "line-color": theme === "light" ? "#788e91" : "#8da9ad", "line-opacity": .48 },
      }, "building");
    }
  }
  function restorePaint() {
    for (const [id,visibility] of hidden) if (map.getLayer(id)) map.setLayoutProperty(id,"visibility",visibility ?? "visible");
    hidden.clear();
    if (map.getLayer(outline)) map.removeLayer(outline);
    for (const [id, old] of saved) {
      if (map.getLayer(id)) map.setPaintProperty(id, old.key, old.value ?? null);
    }
  }
  function finish() {
    for (const [id, old] of saved) {
      if (map.getLayer(id)) map.setPaintProperty(id, old.key + "-transition", old.transition ?? null);
    }
    saved.clear();
    container.style.background = background;
  }
  map.on("styledata", apply);
  return {
    set(enabled: boolean) {
      if (active === enabled) return;
      cancelAnimationFrame(restoreFrame);
      active = enabled;
      if (active) {
        // 반투명 지면 아래의 색을 깐다. 지표로 복귀하는 1.5초 동안에도 그대로 유지한다.
        container.style.background = theme === "light"
          ? "linear-gradient(180deg,#e1e5dc 0%,#bccfd1 42%,#acc9d4 78%,#c6d6d6 100%)"
          : "linear-gradient(180deg,#333a40 0%,#253c49 42%,#19313f 78%,#293c46 100%)";
        for (const [id, old] of saved) {
          if (map.getLayer(id)) map.setPaintProperty(id, old.key, opacity[id]);
        }
        apply();
      } else {
        restorePaint();
        const end = performance.now() + duration;
        const restore = () => { if (performance.now() >= end) finish(); else restoreFrame = requestAnimationFrame(restore); };
        restoreFrame = requestAnimationFrame(restore);
      }
    },
    dispose() {
      cancelAnimationFrame(restoreFrame);
      map.off("styledata", apply);
      restorePaint();
      finish();
    },
  };
}
