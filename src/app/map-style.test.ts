import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { BUILDING_LAYER_ID, getDefaultMapAtmosphere, getSeoulTransitColors, SEOUL_TRANSIT_STYLES } from "./map-style";

const requireForMap = createRequire(createRequire(import.meta.url).resolve("maplibre-gl"));
const spec = requireForMap("@maplibre/maplibre-gl-style-spec");

describe("서울 교통 지도 스타일", () => {
  it("낮·밤 스타일이 MapLibre 스타일 명세를 통과하고 건물에 높이 그라데이션과 수직 음영을 적용한다", () => {
    for (const theme of ["dark", "light"] as const) {
      const style = SEOUL_TRANSIT_STYLES[theme];
      const errors = spec.validateStyleMin(style);
      expect(errors.map((e: Error) => e.message)).toEqual([]);
      const buildingLayer = style.layers.find((layer) => layer.id === BUILDING_LAYER_ID);
      expect(buildingLayer?.type).toBe("fill-extrusion");
      if (buildingLayer?.type === "fill-extrusion") {
        expect(buildingLayer.paint?.["fill-extrusion-vertical-gradient"]).toBe(true);
        expect(Array.isArray(buildingLayer.paint?.["fill-extrusion-color"])).toBe(true);
      }
      const colors = getSeoulTransitColors(theme);
      expect(colors.some((item) => item.layerId === BUILDING_LAYER_ID && Array.isArray(item.value))).toBe(true);
      const atmosphere = getDefaultMapAtmosphere(theme);
      expect(atmosphere.light.anchor).toBe("map");
      expect(atmosphere.sky["fog-color"]).toBeTruthy();
    }
  });
});
