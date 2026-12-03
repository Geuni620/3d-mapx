import { createRequire } from "node:module";
import { classifyRings, VectorTile } from "@mapbox/vector-tile";
import type { FillExtrusionLayerSpecification, FilterSpecification } from "maplibre-gl";
import Pbf from "pbf";
import { expect, it } from "vitest";
import { BUILDING_LAYER_ID, SEOUL_TRANSIT_STYLES } from "../../app/map-style";
import { splitBuildings } from "./jayang-building-tile";
import { buildingTileTargets } from "./jayang-tile-protocol";
import { STATION_SHELL_PROPERTY } from "./station-building-footprints";
import { STATION_VOLUME_ZOOM } from "./station-map-geometry";

// OpenFreeMap 20261122_124456_pt에서 추출한 건대입구와 타일 경계 역사.
const konkuk = "Gr0DeAIKCGJ1aWxkaW5nKIAgElAIqKqLqQ0SBAAAAQEYAyJACYQC4A4qGgoNIlMjBA06Gg8JrgWwASLRAVcGEeoBZAUQDwl/QCIECWQsBxJjKQ8J5QXTAyouazIUH0oSCA0iDxKWAQiu5oG1FxIEAAABAhgDIoUBCVKSDooBGDmQAT4CBRwMGDciEBEqXCgEB7gChgEBCNIBWCdcOxsDCqsE7QEKFQ8J7AyUAhoSKyoSDyoPCdgiwAuaARVHGAcFEfwBTwYSrAJdBRHKAT8GEkQVFkZFFgYUxwE+BRGpAmAGEv0BUAURDwn7DdUQOikFIysPNwYtPAgFLC4GDxJRCM7mgbUXEgYAAAECAgMYAyI/CVKSDsoBGDmQAT4CBRwMGDciEBEqXCgEB7gChgEECeoBZAUQFwknXCgQBxJjKQQJqwTtAQMMUyMEDToaChMPEi8IuLKQqQ0SBAAEAQEYAyIfCc4C/AxaNhgLHLoBUAcUFAoRKhMHAwjjAWMgRQ0FDxoNcmVuZGVyX2hlaWdodBoRcmVuZGVyX21pbl9oZWlnaHQaB2hpZGVfM2QiAigLIgIoACICKAciAjgBIgIoRA==";
const clipped = "GnN4AgoIYnVpbGRpbmcogCASOAiAi4cbEgQAAAEBGAMiKQl/zCpSGGsTBRJRfBgJLBcFI6QBH4IBG2oPMg8JlAXbKBocCQ4oGQoPGg1yZW5kZXJfaGVpZ2h0GhFyZW5kZXJfbWluX2hlaWdodCICKAUiAigA";
const url = (x: number, y: number) => `https://tiles.openfreemap.org/planet/20261122_124456_pt/14/${x}/${y}.pbf`;

function decode(bytes: ArrayBuffer) {
  const layer = new VectorTile(new Pbf(new Uint8Array(bytes))).layers.building;
  return Array.from({ length: layer.length }, (_, i) => layer.feature(i));
}

function splitFixture(fixture: string, x: number, y: number) {
  const bytes = Uint8Array.from(Buffer.from(fixture, "base64")).buffer;
  const targets = buildingTileTargets(url(x, y))!;
  return { before: decode(bytes), after: decode(splitBuildings(bytes, x, y, targets.footprints)) };
}

it("건대입구의 역사와 부재 네 개만 분리하고 같은 feature의 구의역과 옆 한림타워를 보존한다", () => {
  const { before, after } = splitFixture(konkuk, 13975, 6346);
  const marked = after.filter(f => f.properties[STATION_SHELL_PROPERTY]);
  expect(marked).toHaveLength(5);
  expect(marked.map(f => f.properties.render_min_height).sort()).toEqual([0, 0, 0, 7, 7]);
  for (const [id, expected] of [[6285194030, [1, 2, 3]], [3575829800, [3]], [3575912760, [0]]] as const) {
    const original = before.find(f => f.id === id)!;
    const remaining = after.find(f => f.id === id)!;
    expect(remaining.properties).toEqual(original.properties);
    expect(remaining.loadGeometry()).toEqual(expected.flatMap(i => classifyRings(original.loadGeometry())[i]));
  }
});

it("타일 밖으로 잘린 역사 조각도 같은 feature의 이웃과 따로 분리한다", () => {
  const { before, after } = splitFixture(clipped, 13975, 6342);
  expect(after).toHaveLength(2);
  const rings = classifyRings(before[0].loadGeometry());
  expect(after[0].properties).toEqual(before[0].properties);
  expect(after[0].loadGeometry()).toEqual(rings[1]);
  expect(after[1].properties[STATION_SHELL_PROPERTY]).toBe(true);
  expect(after[1].loadGeometry()).toEqual(rings[0]);
  expect(buildingTileTargets(url(10, 10))).toBeUndefined();
  expect(buildingTileTargets(url(13975, 6342).replace("/14/", "/13/"))).toBeUndefined();
});

it.each(Object.values(SEOUL_TRANSIT_STYLES))("$name에서 역사 상세가 시작되는 줌과 사진 건물 필터를 함께 적용한다", style => {
  const spec = createRequire(createRequire(import.meta.url).resolve("maplibre-gl"))("@maplibre/maplibre-gl-style-spec");
  expect(spec.validateStyleMin(style)).toEqual([]);
  const native = style.layers.find((l): l is FillExtrusionLayerSpecification => l.id === BUILDING_LAYER_ID && l.type === "fill-extrusion")!;
  const overview = style.layers.find((l): l is FillExtrusionLayerSpecification => l.id === "building-station-overview" && l.type === "fill-extrusion")!;
  expect(overview).toMatchObject({ minzoom: 14, maxzoom: STATION_VOLUME_ZOOM, paint: native.paint });
  const visible = (layer: FillExtrusionLayerSpecification, zoom: number, properties: Record<string, boolean>) =>
    zoom >= (layer.minzoom ?? 0) && zoom < (layer.maxzoom ?? 24) &&
    spec.featureFilter(layer.filter).filter({ zoom }, { type: 3, properties });
  const photoFilter = { ...native, filter: ["all", native.filter!, ["!", ["has", "jayang_exterior"]]] as FilterSpecification };
  for (const zoom of [14.29, 14.3, 19, 14.1]) {
    const levels = [native, overview].filter(l => visible(l, zoom, { [STATION_SHELL_PROPERTY]: true }));
    expect(levels).toHaveLength(zoom < STATION_VOLUME_ZOOM ? 1 : 0);
    expect(visible(native, zoom, { jayang_exterior: true })).toBe(true);
    expect(visible(photoFilter, zoom, { jayang_exterior: true })).toBe(false);
    expect(visible(photoFilter, zoom, {})).toBe(true);
  }
});

it("운길산역 2번 출구의 돌출 차양 아래만 열고 역사 본체와 이웃 건물을 보존한다", () => {
  const fixture="Gnp4AgoIYnVpbGRpbmcogCASPwiYxezjExIEAAABARgDIi8J4AHSG2ITKhEHEjHjAXNUgwGIAUgODUQ4BgsOCAAQJgwPCegR2wwaDAkKCgsKDxoNcmVuZGVyX2hlaWdodBoRcmVuZGVyX21pbl9oZWlnaHQiAigFIgIoAA==";
  const {before,after}=splitFixture(fixture,13986,6345);
  const [station,neighbor]=before[0].loadGeometry();
  const body=after.find(f=>f.id===before[0].id)!;
  const roof=after.find(f=>f.properties["ungilsan-exit-two-portico_exterior"])!;
  expect(body.properties).toEqual(before[0].properties);
  expect(body.loadGeometry()[1]).toEqual(neighbor);
  expect(roof.properties).toMatchObject({render_min_height:2.96,render_height:3.39});
  expect(roof.loadGeometry()[0]).toHaveLength(5);
  const area=(ring:typeof station)=>Math.abs(ring.slice(1).reduce((sum,p,i)=>sum+ring[i].x*p.y-p.x*ring[i].y,0))/2;
  expect(area(body.loadGeometry()[0])+area(roof.loadGeometry()[0])).toBe(area(station));
});
