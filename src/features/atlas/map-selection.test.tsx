import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import type { LayerSpecification } from "maplibre-gl";
import { PathLayer } from "@deck.gl/layers";
import { expect, it, vi } from "vitest";
import { CapitalRailLayers } from "../../components/capital-rail-layers";
import { INTERCHANGE_STOP, InterchangeStationLayers } from "../../components/interchange-station-layers";
import { SeoulSubwayLayers } from "../../components/seoul-subway-layers";
import { operatingLineById } from "../subway/capital-network";
import { SUBWAY_LINES } from "../subway/subway-constants";
import { createInitialSubwayLayerVisibility } from "../subway/subway-layer-visibility";
import { createSubwayDeckLayers, createSubwayRoutePaths, createSubwayStationCircles, createSubwayVisualLevel } from "../subway/subway-paths";
import { AtlasLayers } from "./atlas-layers";
import FocusedLineStops from "./focused-line-stops";
import { focusStops, interchangeComplexes, interchangeLines, interchangeStationForComplex, interchangeTargets } from "./line-interchanges";
import { findMapEntries } from "./map-search-data";
import MapSearch from "./map-search";
import { MapViewSheet } from "../../components/map-view-sheet";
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

it("운행 노선 선택 중 장래 철도 레이어를 물리고 해제하면 원래 레이어를 복원한다", () => {
  const active = mapLayers(<AtlasLayers railId="" dark routeFocused/>);
  const overview = mapLayers(<AtlasLayers railId="" dark/>);
  expect(active.get("atlas-rail-path")?.paint).not.toEqual(overview.get("atlas-rail-path")?.paint);
  const rail = mapLayers(<AtlasLayers railId="gtxa-changneung" dark/>);
  expect(rail.get("atlas-rail-selected-stop")).toMatchObject({type: "circle", filter: ["==", ["get", "id"], "gtxa-changneung"]});
});

it("검색한 역의 운행선을 실제 렌더러에서 강조하고 다른 렌더러의 노선은 가늘게 그린다", () => {
  const numbered = focusedOperatingLine(findMapEntries("2호선 구의역", "station")[0])!.id;
  const regional = focusedOperatingLine(findMapEntries("GTX-A 성남역", "station")[0])!.id;
  const paths = createSubwayRoutePaths([2]);
  const route = paths[0];
  function numberedWidth(focusedLineId?: string) {
    const deckLayers = createSubwayDeckLayers(paths, [], createInitialSubwayLayerVisibility(), createSubwayVisualLevel(10), focusedLineId);
    const body = deckLayers.find(layer => layer instanceof PathLayer && layer.id === "seoul-subway-route-body");
    if (!(body instanceof PathLayer)) throw new Error("번호 노선 선형이 없습니다");
    const width = body.props.getWidth;
    return typeof width === "function" ? width(route, {index: 0, data: paths, target: []}) : width;
  }
  function regionalWidth(focusedLineId?: string) {
    const rendered = mapLayers(<CapitalRailLayers theme="dark" routes stations focusedLineId={focusedLineId}/>);
    const track = rendered.get("capital-regional-track");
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

it("낮 테마에서는 지도 위 노선·역·장래 철도 라벨이 밝은 바탕용 색으로 바뀐다", () => {
  const line = operatingLineById.get("GJ")!;
  const textColor = (rendered: Map<string, LayerSpecification>, id: string) =>
    (rendered.get(id) as {paint: Record<string, unknown>}).paint["text-color"];
  const night = mapLayers(<FocusedLineStops line={line} stationId="GJ:신촌" theme="dark"/>);
  const day = mapLayers(<FocusedLineStops line={line} stationId="GJ:신촌" theme="light"/>);
  expect(textColor(night, "focused-line-stop-label")).toBe("#e5f2eb");
  expect(textColor(day, "focused-line-stop-label")).toBe("#183327");
  const rails = (theme: "light" | "dark") => mapLayers(<CapitalRailLayers theme={theme} routes stations/>);
  expect([...rails("light").values()].map(l => JSON.stringify(l))).not.toEqual([...rails("dark").values()].map(l => JSON.stringify(l)));
  const plans = (dark: boolean) => JSON.stringify([...mapLayers(<AtlasLayers dark={dark} railId=""/>).values()]);
  expect(plans(false)).not.toBe(plans(true));
});

it("역에서 노선 전체를 보아도 선택역과 환승 노선, 역으로 복귀하는 동작을 남긴다", () => {
  const station = findMapEntries("GTX-A 성남역", "station")[0];
  const panel = renderToStaticMarkup(<StationMapFocus selection={station} reference="route" closeup={false} phase="정차"
    change={()=>{}} onClose={()=>{}}/>);
  expect(panel).toContain("성남");
  expect(panel).toContain("GTX-A");
  expect(panel).toContain("line-badge");
  expect(panel).toContain("경강선");
  expect(panel).toContain("선택역으로");
  expect(panel).not.toContain("열차 예시 · 정차");
  const targets = interchangeTargets.get("GTXA:성남")!;
  expect(targets).toEqual([expect.objectContaining({ stationId: "GG:성남", lineId: "GG", lineLabel: "경강선" })]);
});

it("검색 결과·환승 링·번호/광역 역 라벨에 노선색 뱃지와 통일 스타일을 적용한다", () => {
  const searchHtml = renderToStaticMarkup(<MapSearch choose={()=>{}}/>);
  expect(searchHtml).not.toContain("운행 노선");
  expect(searchHtml).toContain('placeholder="역·장래 철도 검색"');
  // 검색어와 범위가 비어 있을 때는 전체 825건 목록을 기본으로 펼치지 않는다.
  expect(searchHtml).not.toContain("map-search-results");
  const viewSheetHtml = renderToStaticMarkup(
    <MapViewSheet
      trains
      toggleTrains={() => {}}
      vehicles={false}
      toggleVehicles={() => {}}
      plans={false}
      togglePlans={() => {}}
      xray={false}
      toggleXray={() => {}}
    />,
  );
  expect(viewSheetHtml).toContain("장래 철도 계획선");
  expect(viewSheetHtml).toContain("지하 X-ray");
  expect(viewSheetHtml).not.toContain("지하 전체 보기");
  expect(findMapEntries("2호선 구의역", "station")[0].color).toBe("#00A84D");
  expect(findMapEntries("GTX-A", "operating")[0].color).toBe("#9A6292");

  const ringLayers = mapLayers(<InterchangeStationLayers theme="dark" visible focusedLineId="2"/>);
  expect(ringLayers.get(INTERCHANGE_STOP)).toMatchObject({ type: "symbol", minzoom: 10.5, maxzoom: 14.3 });
  const seongnam = interchangeComplexes.find(c => c.lines.some(l => l.stationId === "GTXA:성남"))!;
  expect(interchangeStationForComplex(seongnam.id, "GG")).toBe("GG:성남");
  expect(interchangeStationForComplex(seongnam.id, "GTXA")).toBe("GTXA:성남");

  const numberedLabels = mapLayers(<SeoulSubwayLayers stations={[]} theme="light" showRouteLabels={false} focusedLineId="2"/>);
  const regionalLabels = mapLayers(<CapitalRailLayers theme="light" routes stations focusedLineId="2"/>);
  expect((numberedLabels.get("subway-station-label") as { paint: Record<string, unknown> }).paint["text-color"])
    .toBe((regionalLabels.get("capital-regional-label") as { paint: Record<string, unknown> }).paint["text-color"]);

  const circles = createSubwayStationCircles([{ id: "guui-fixture", lineNumber: 2, sequence: 1, name: "구의", longitude: 127.085, latitude: 37.538 }]);
  const darkCore = createSubwayDeckLayers([], circles, createInitialSubwayLayerVisibility(), createSubwayVisualLevel(13), undefined, "dark")
    .find(l => l && typeof l === "object" && "id" in l && l.id === "seoul-subway-station-core");
  const lightCore = createSubwayDeckLayers([], circles, createInitialSubwayLayerVisibility(), createSubwayVisualLevel(13), undefined, "light")
    .find(l => l && typeof l === "object" && "id" in l && l.id === "seoul-subway-station-core");
  expect(darkCore && "props" in darkCore && darkCore.props.updateTriggers.getFillColor)
    .not.toEqual(lightCore && "props" in lightCore && lightCore.props.updateTriggers.getFillColor);
});

it("공유한 광역 시점은 일반 지도에만 적용하고 잘못된 좌표는 거른다", () => {
  expect(mapEntry("?vehicles=1&center=126.998,37.545&zoom=11").camera).toMatchObject({center:[126.998,37.545],zoom:11});
  expect(mapEntry("?center=127,95&zoom=11").camera).toBeUndefined();
  expect(mapEntry("?line=2&center=126.998,37.545&zoom=11").camera).toBeUndefined();
});
