import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import type { LayerSpecification } from "maplibre-gl";
import { Layer as DeckLayer, type Accessor, type AccessorFunction } from "@deck.gl/core";
import { PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import { describe, expect, it, vi } from "vitest";
import { BUILDING_LAYER_ID, SEOUL_TRANSIT_STYLES } from "../../app/map-style";
import { CapitalRailLayers, REGIONAL_LABEL, REGIONAL_STOP } from "../../components/capital-rail-layers";
import { regionalPaths } from "./capital-network";
import { SUBWAY_STATION_LABEL_LAYER_ID } from "./subway-layer-ids";
import { orderStationLabels } from "./station-labels";
import { createInitialSubwayLayerVisibility } from "./subway-layer-visibility";
import { createSubwayDeckLayers, createSubwayDeckView, createSubwayRoutePaths, createSubwayStationCircles, createSubwayVisualLevel } from "./subway-paths";

const native: (LayerSpecification & { beforeId?: string })[] = [];
it("늦게 붙은 승강장·차량 위에 역명을 표시하고 길찾기 강조선 순서를 보존한다", () => {
  const primary=SUBWAY_STATION_LABEL_LAYER_ID;
  const order=["building",REGIONAL_LABEL,primary,"station-map-solids","scheduled-road-buses","travel-route-context"];
  const types:Record<string,string>={"building":"fill-extrusion","station-map-solids":"fill-extrusion","scheduled-road-buses":"custom"};
  const moveLayer=vi.fn((id:string,before?:string)=>{
    order.splice(order.indexOf(id),1);
    order.splice(before ? order.indexOf(before) : order.length,0,id);
  });
  const map={getLayersOrder:()=>[...order],getLayer:(id:string)=>({type:types[id] ?? "symbol"}),moveLayer};
  orderStationLabels(map);
  expect(order.slice(-4)).toEqual(["scheduled-road-buses",REGIONAL_LABEL,primary,"travel-route-context"]);
  orderStationLabels(map);
  expect(moveLayer).toHaveBeenCalledTimes(2);
});
vi.mock("react-map-gl/maplibre", () => ({
  Source: ({ children }: { children: ReactNode }) => children,
  Layer: (props: typeof native[number]) => { native.push(props); return null; },
}));
const mapRequire = createRequire(createRequire(import.meta.url).resolve("maplibre-gl"));
const spec = mapRequire("@maplibre/maplibre-gl-style-spec");

const routes = createSubwayRoutePaths([2, 6]);
const stops = createSubwayStationCircles([
  { id: "guui-fixture", lineNumber: 2, sequence: 1, name: "구의", longitude: 127.085, latitude: 37.538 },
  { id: "hapjeong-fixture", lineNumber: 6, sequence: 1, name: "합정", longitude: 126.914, latitude: 37.55 },
]);
const visibility = createInitialSubwayLayerVisibility();

function deck(zoom: number, focusedLineId?: string) {
  const layers = createSubwayDeckLayers(routes, stops, visibility, createSubwayVisualLevel(zoom), focusedLineId);
  return layers.filter((layer): layer is DeckLayer => layer instanceof DeckLayer);
}

function at<T, V>(accessor: Accessor<T, V>, row: T): V {
  return typeof accessor === "function"
    ? (accessor as AccessorFunction<T, V>)(row, { data: [row], index: 0, target: [] })
    : accessor;
}

function numberedPaint(zoom: number, focusedLineId?: string) {
  const layers = deck(zoom, focusedLineId);
  const body = layers.find(layer => layer.id === "seoul-subway-route-body");
  const core = layers.find(layer => layer.id === "seoul-subway-station-core");
  if (!(body instanceof PathLayer)) throw new Error("노선 본체 레이어 누락");
  return {
    route: (route: typeof routes[number]) => ({
      alpha: at(body.props.getColor, route)[3],
      width: at(body.props.getWidth, route),
      path: at(body.props.getPath, route),
    }),
    stop: (stop: typeof stops[number]) => {
      if (!(core instanceof ScatterplotLayer)) throw new Error("역 중심 레이어 누락");
      return { alpha: at(core.props.getFillColor, stop)[3], radius: at(core.props.getRadius, stop) };
    },
  };
}

function nativePaint(focusedLineId?: string) {
  native.length = 0;
  renderToStaticMarkup(<CapitalRailLayers theme="dark" routes stations focusedLineId={focusedLineId}/>);
  const layers = new Map(native.map(layer => [layer.id, layer]));
  const errors = spec.validateStyleMin({
    version: 8, glyphs: "https://example.org/{fontstack}/{range}.pbf",
    sources: { rail: { type: "geojson", data: { type: "FeatureCollection", features: [] } } },
    layers: native.map(({ beforeId: _anchor, ...style }) => ({ ...style, source: "rail" })),
  });
  expect(errors.map((e: Error) => e.message)).toEqual([]);
  return (id: string, property: string, line: string, zoom = 17, platformPair = "unknown") => {
    const layer = layers.get(id);
    if (!layer || !("paint" in layer)) throw new Error(id);
    const value = (layer.paint as Record<string, unknown>)[property];
    const expression = spec.normalizePropertyExpression(value, spec.latest[`paint_${layer.type}`][property]);
    return expression.evaluate({ zoom }, { type: layer.type === "line" ? 2 : 1, properties: { line, platformPair } }) as number;
  };
}

describe("수도권 선로 가림과 노선 선택", () => {
  it("고가역에 카메라를 올렸다 돌아와도 건물과 선로가 같은 카메라 중심을 쓴다", () => {
    let elevation = 0;
    const view = createSubwayDeckView({ getCenterElevation: () => elevation });
    const camera = { width: 500, height: 350, viewState: { longitude: 127, latitude: 37.5, zoom: 17.5, pitch: 55 } };
    const project = (z: number) => view.makeViewport(camera)!.project([127, 37.5, z]);
    const ground = project(0);
    elevation = 9;
    expect(project(9)[1]).toBeCloseTo(ground[1], 4);
    expect(project(0)[1]).toBeGreaterThan(ground[1] + 15);
    elevation = 0;
    expect(project(0)).toEqual(ground);
  });

  it("건물에 앞서 광역 일반선·관광선·정차점을 설치하고 숫자 선로와 역은 건물 깊이를 읽는다", () => {
    nativePaint("GTXA");
    for (const id of ["capital-regional-track", "capital-tourist-track", REGIONAL_STOP]) {
      expect(native.find(layer => layer.id === id)?.beforeId).toBe(BUILDING_LAYER_ID);
    }
    for (const style of Object.values(SEOUL_TRANSIT_STYLES)) {
      expect(style.layers.find(layer => layer.id === BUILDING_LAYER_ID)).toMatchObject({
        type: "fill-extrusion", minzoom: 14, paint: { "fill-extrusion-opacity": 1 },
      });
    }
    for (const zoom of [14, 17]) {
      for (const id of [undefined, "2", "GTXA"]) {
        const layers = deck(zoom, id);
        expect(layers).toHaveLength(9);
        for (const layer of layers) {
          expect(layer.props).toMatchObject({
            beforeId: SUBWAY_STATION_LABEL_LAYER_ID,
            parameters: { depthCompare: "less-equal", depthWriteEnabled: false },
          });
          expect(layer.props.getPolygonOffset?.({ layerIndex: 9 })).toEqual([0, 0]);
        }
      }
    }
  });

  it("전체망의 터널은 읽을 수 있고 근거리에서는 같은 선택 노선의 지상 구간보다 가늘고 옅다", () => {
    const tunnel = routes.find(route => route.lineNumber === 2 && route.position === "underground")!;
    const bridge = routes.find(route => route.lineNumber === 2 && route.position === "surface" && route.elevatedPath.some(p => p[2] > 5))!;
    const overview = numberedPaint(9);
    expect(overview.route(tunnel).width).toBe(overview.route(bridge).width);
    expect(overview.route(tunnel).alpha).toBeGreaterThan(170);
    const detail = numberedPaint(17, "2");
    expect(detail.route(tunnel).width).toBeLessThan(detail.route(bridge).width);
    expect(detail.route(tunnel).alpha).toBeLessThan(detail.route(bridge).alpha);
    expect(detail.route(bridge).path).toBe(bridge.elevatedPath);
  });

  it("숫자 노선 선택은 역과 선을 함께 강조하고 광역 선택은 숫자 노선을 모두 배경화한다", () => {
    for (const stop of stops) {
      const route = routes.find(r => r.lineNumber === stop.lineNumber)!;
      const normal = numberedPaint(17);
      const selected = numberedPaint(17, String(stop.lineNumber));
      expect(selected.route(route).width).toBeGreaterThan(normal.route(route).width);
      expect(selected.stop(stop).radius).toBeGreaterThan(normal.stop(stop).radius);
      for (const other of ["1", "GTXA", "L9"]) {
        const muted = numberedPaint(17, other);
        expect(muted.route(route).alpha).toBeLessThan(normal.route(route).alpha);
        expect(muted.stop(stop).alpha).toBeLessThan(normal.stop(stop).alpha);
      }
      expect(numberedPaint(17, undefined).stop(stop)).toEqual(normal.stop(stop));
    }
  });

  it("같은 데이터에서 선택만 바꿔도 모든 띠와 역 원의 색·크기 속성을 다시 계산한다", () => {
    const normal = deck(17);
    const selected = deck(17, "2");
    const switched = deck(17, "L9");
    const cleared = deck(17, undefined);
    for (const [i, layer] of normal.entries()) {
      const accessors = layer instanceof PathLayer ? ["getColor", "getWidth"] : ["getFillColor", "getRadius"];
      expect(selected[i].props.data).toBe(layer.props.data);
      for (const key of accessors) {
        const triggers = (entry: DeckLayer) => entry.props.updateTriggers[key];
        expect(triggers(selected[i])).not.toEqual(triggers(layer));
        expect(triggers(switched[i])).not.toEqual(triggers(selected[i]));
        expect(triggers(cleared[i])).toEqual(triggers(layer));
      }
    }
  });

  it("광역 선로·관광선·정차점은 문자열 ID에 맞춰 강조하고 해제하면 기본 굵기와 농도로 돌아온다", () => {
    const normal = nativePaint();
    for (const line of ["GTXA", "L9", "GJ"]) {
      const selected = nativePaint(line);
      const muted = nativePaint("2");
      const track = line === "GJ" ? "capital-tourist-track" : "capital-regional-track";
      for (const zoom of [10, 17]) {
        expect(selected(track, "line-width", line, zoom)).toBeGreaterThan(normal(track, "line-width", line, zoom));
        expect(muted(track, "line-opacity", line, zoom)).toBeLessThan(normal(track, "line-opacity", line, zoom));
        expect(selected(REGIONAL_STOP, "circle-radius", line, zoom)).toBeGreaterThan(normal(REGIONAL_STOP, "circle-radius", line, zoom));
        for (const property of ["circle-opacity", "circle-stroke-opacity"]) {
          expect(muted(REGIONAL_STOP, property, line, zoom)).toBeLessThan(normal(REGIONAL_STOP, property, line, zoom));
        }
      }
      expect(selected(REGIONAL_LABEL, "text-opacity", line)).toBeGreaterThan(muted(REGIONAL_LABEL, "text-opacity", line));
      expect(nativePaint(undefined)(track, "line-opacity", line)).toBe(normal(track, "line-opacity", line));
    }
  });

  it("광역 선은 등록된 양 끝 승강장 층위에 따라 근거리에서만 농도가 달라진다", () => {
    const paint = nativePaint();
    const grades = new Set(regionalPaths.features.map(f => f.properties.platformPair));
    expect(grades).toEqual(new Set(["surface", "underground", "elevated", "unknown"]));
    const alpha = (grade: string, zoom: number) => paint("capital-regional-track", "line-opacity", "L9", zoom, grade);
    expect(alpha("underground", 9)).toBe(alpha("elevated", 9));
    expect(alpha("underground", 17)).toBeLessThan(alpha("unknown", 17));
    expect(alpha("unknown", 17)).toBeLessThan(alpha("elevated", 17));
  });
});
