import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import type { LayerSpecification } from "maplibre-gl";
import { PathLayer } from "@deck.gl/layers";
import { expect, it, vi } from "vitest";
import { CapitalRailLayers } from "../../components/capital-rail-layers";
import { operatingLineById } from "../subway/capital-network";
import { SUBWAY_LINES } from "../subway/subway-constants";
import { createInitialSubwayLayerVisibility } from "../subway/subway-layer-visibility";
import { createSubwayDeckLayers, createSubwayRoutePaths, createSubwayVisualLevel } from "../subway/subway-paths";
import { AtlasLayers } from "./atlas-layers";
import { districtLabels, plannedPopulationText } from "./atlas-data";
import FocusedLineStops from "./focused-line-stops";
import { focusStops, interchangeLines } from "./line-interchanges";
import { findMapEntries } from "./map-search-data";
import { focusedOperatingLine, mapEntry, mapTrainLines, selectionUrl } from "./map-navigation";
import StationMapFocus from "./station-map-focus";

const layers: LayerSpecification[] = [];
vi.mock("react-map-gl/maplibre", () => ({
  useMap: () => ({}),
  Source: ({children}: {children: ReactNode}) => children,
  Layer: ({beforeId: _beforeId, ...layer}: LayerSpecification & {beforeId?: string}) => { layers.push(layer); return null; },
}));
// 설치된 MapLibre와 같은 표현식 컴파일러로 실제 레이어 속성과 확대 단계의 결과를 검사한다.
const requireForMap = createRequire(createRequire(import.meta.url).resolve("maplibre-gl"));
const spec = requireForMap("@maplibre/maplibre-gl-style-spec");
function mapLayers(content: ReactNode) {
  layers.length = 0;
  renderToStaticMarkup(content);
  const errors = spec.validateStyleMin({
    version: 8, glyphs: "https://example.org/{fontstack}/{range}.pbf",
    sources: { fixture: {type: "geojson", data: {type: "FeatureCollection", features: []}} },
    layers: layers.map(layer => ({ ...layer, source: "fixture" })),
  });
  expect(errors.map((e: Error) => e.message)).toEqual([]);
  return new Map(layers.map(layer => [layer.id, layer]));
}

it("선택 지구는 작은 이름부터 정확한 인구까지 확대 단계에 맞춰 한 번 표시한다", () => {
  const district = findMapEntries("광명하안2", "district")[0];
  expect(district.populationText).toBe("계획인구 8,948명");
  const label = districtLabels.features.find(f => f.properties.id === district.id)!;
  const plans = mapLayers(<AtlasLayers districtId={district.id} railId="" dark/>);
  expect(plans.get("atlas-district-label")?.layout?.visibility).toBe("none");
  const selected = plans.get("atlas-district-selected-label");
  if (selected?.type !== "symbol") throw new Error("선택 지구 라벨이 없습니다");
  const compiled = spec.createPropertyExpression(selected.layout?.["text-field"], spec.latest.layout_symbol["text-field"]);
  expect(compiled.result).toBe("success");
  const at = (zoom: number) => compiled.value.evaluate({zoom}, {type: 1, properties: label.properties}).toString();
  expect(at(9)).toBe("광명하안2");
  expect(at(12)).toBe("광명하안2 · 8,948명");
  expect(at(14)).toBe("광명하안2\n계획인구 8,948명");
  const detail = renderToStaticMarkup(<StationMapFocus selection={district} reference="" closeup={false} phase="" change={()=>{}} onClose={()=>{}}/>);
  expect(detail).toContain("광명하안2 공공주택지구");
  expect(detail).toContain("계획인구 8,948명");
  expect(plannedPopulationText(0)).toBe("계획인구 0명");
  expect(plannedPopulationText(null)).toBe("계획인구 미기재");
  expect(districtLabels.features.find(f => f.properties.id === "41281KL2006002")?.properties.detail).toContain("미기재");
});

it.each([
  ["2호선", "operating", "2", [2]], ["GTX-A", "operating", "GTXA", []], ["9호선", "operating", "L9", []],
  ["2호선구의역", "station", "2", [2]], ["성남역 GTX-A", "station", "GTXA", []],
] as const)("%s 검색 결과에서 지도·열차·환승 표식을 같은 운행 노선에 맞추고 해제한다", (query, kind, lineId, lines) => {
  const result = findMapEntries(query, kind)[0];
  const selectedUrl = selectionUrl("https://example.org/?district=test&travel=1&lang=ko", result);
  const line = focusedOperatingLine(mapEntry(selectedUrl.search).selection)!;
  expect(line.id).toBe(lineId);
  expect(mapTrainLines(line.id)).toEqual(lines);
  expect(focusStops(line).features).toHaveLength(line.stations.length);
  const cleared = selectionUrl(selectedUrl.href, null);
  expect(cleared.search).toBe("?lang=ko");
  expect(focusedOperatingLine(mapEntry(cleared.search).selection)).toBeUndefined();
  expect(mapTrainLines()).toBe(SUBWAY_LINES);
});

it("운행 노선 선택 중 계획 라벨을 물리고 해제하면 원래 레이어를 복원한다", () => {
  const active = mapLayers(<AtlasLayers districtId="" railId="" dark routeFocused/>);
  const overview = mapLayers(<AtlasLayers districtId="" railId="" dark/>);
  expect(active.get("atlas-district-label")?.layout?.visibility).toBe("none");
  expect(overview.get("atlas-district-label")?.layout?.visibility).toBe("visible");
  expect(active.get("atlas-rail-path")?.paint).not.toEqual(overview.get("atlas-rail-path")?.paint);
  const rail = mapLayers(<AtlasLayers districtId="" railId="gtxa-changneung" dark/>);
  expect(rail.get("atlas-rail-selected-stop")).toMatchObject({type: "circle", filter: ["==", ["get", "id"], "gtxa-changneung"]});
});

it("검색한 역의 운행선을 실제 렌더러에서 강조하고 다른 렌더러의 노선은 가늘게 그린다", () => {
  const numbered = focusedOperatingLine(findMapEntries("2호선 구의역", "station")[0])!.id;
  const regional = focusedOperatingLine(findMapEntries("GTX-A 성남역", "station")[0])!.id;
  const paths = createSubwayRoutePaths([2]);
  const route = paths[0];
  function numberedWidth(focusedLineId?: string) {
    const layers = createSubwayDeckLayers(paths, [], createInitialSubwayLayerVisibility(), createSubwayVisualLevel(10), focusedLineId);
    const body = layers.find(layer => layer instanceof PathLayer && layer.id === "seoul-subway-route-body");
    if (!(body instanceof PathLayer)) throw new Error("번호 노선 선형이 없습니다");
    const width = body.props.getWidth;
    return typeof width === "function" ? width(route, {index: 0, data: paths, target: []}) : width;
  }
  function regionalWidth(focusedLineId?: string) {
    const layers = mapLayers(<CapitalRailLayers theme="dark" routes stations focusedLineId={focusedLineId}/>);
    const track = layers.get("capital-regional-track");
    if (track?.type !== "line") throw new Error("광역 노선 선형이 없습니다");
    const width = spec.createPropertyExpression(track.paint?.["line-width"], spec.latest.paint_line["line-width"]);
    return width.value.evaluate({zoom: 10}, {type: 2, properties: {line: regional}});
  }
  expect(numberedWidth(numbered)).toBeGreaterThan(numberedWidth());
  expect(numberedWidth(regional)).toBeLessThan(numberedWidth());
  expect(regionalWidth(regional)).toBeGreaterThan(regionalWidth());
  expect(regionalWidth(numbered)).toBeLessThan(regionalWidth());
});

it("동명이역을 분리하고 호선별 명칭이 다른 환승역도 같은 환승 단지로 표시한다", () => {
  const line = operatingLineById.get("GJ")!;
  expect(interchangeLines.get("GJ:신촌")).toBeUndefined();
  expect(interchangeLines.get("GTXA:성남")).toContain("경강선");
  const isu = operatingLineById.get("4")!.stations.find(s => s.name.includes("총신대입구"))!;
  expect(interchangeLines.get(isu.id)).toContain("7호선");
  const overlay = mapLayers(<FocusedLineStops line={line} stationId="GJ:신촌"/>);
  expect(overlay.get("focused-line-stop")).toMatchObject({type: "circle", maxzoom: 14.3});
  expect(overlay.get("focused-line-selected-station")).toMatchObject({filter: ["==", ["get", "id"], "GJ:신촌"]});
});

it("낮 테마에서는 지도 위 노선·역·개발계획 라벨이 밝은 바탕용 색으로 바뀐다", () => {
  const line = operatingLineById.get("GJ")!;
  const textColor = (layers: Map<string, LayerSpecification>, id: string) =>
    (layers.get(id) as {paint: Record<string, unknown>}).paint["text-color"];
  const night = mapLayers(<FocusedLineStops line={line} stationId="GJ:신촌" theme="dark"/>);
  const day = mapLayers(<FocusedLineStops line={line} stationId="GJ:신촌" theme="light"/>);
  expect(textColor(night, "focused-line-stop-label")).toBe("#e5f2eb");
  expect(textColor(day, "focused-line-stop-label")).toBe("#183327");
  const rails = (theme: "light" | "dark") => mapLayers(<CapitalRailLayers theme={theme} routes stations/>);
  expect([...rails("light").values()].map(l => JSON.stringify(l))).not.toEqual([...rails("dark").values()].map(l => JSON.stringify(l)));
  const plans = (dark: boolean) => JSON.stringify([...mapLayers(<AtlasLayers dark={dark} districtId="" railId=""/>).values()]);
  expect(plans(false)).not.toBe(plans(true));
});

it("역에서 노선 전체를 보아도 선택역과 환승 노선, 역으로 복귀하는 동작을 남긴다", () => {
  const station = findMapEntries("GTX-A 성남역", "station")[0];
  const panel = renderToStaticMarkup(<StationMapFocus selection={station} reference="route" closeup={false} phase="정차"
    change={()=>{}} onClose={()=>{}}/>);
  expect(panel).toContain("성남 · GTX-A");
  expect(panel).toContain("환승 · 경강선");
  expect(panel).toContain("선택역으로");
  expect(panel).not.toContain("열차 예시 · 정차");
});

it("공유한 광역 시점은 일반 지도에만 적용하고 잘못된 좌표는 거른다", () => {
  expect(mapEntry("?vehicles=1&center=126.998,37.545&zoom=11").camera).toMatchObject({center:[126.998,37.545],zoom:11});
  expect(mapEntry("?center=127,95&zoom=11").camera).toBeUndefined();
  expect(mapEntry("?line=2&center=126.998,37.545&zoom=11").camera).toBeUndefined();
});
