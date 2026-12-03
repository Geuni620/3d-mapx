import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as MapLibreMap } from "maplibre-gl";
import { DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3, type Scene } from "three";
import { afterAll, describe, expect, it, vi } from "vitest";
import { visibleViaductSpans, type ViaductSection, type ViaductSpan } from "./line-2-viaduct";
import { attachLine2Viaduct } from "./line-2-viaduct-renderer";
import { createViaductGeometry, viaductOrigin } from "./line-2-viaduct-mesh";
import { getLine2CarPose, getScheduledFleet } from "./line-2-timetable";
import type { SubwayCoordinate } from "./osm-subway-network";
import { getSubwayCarElevation } from "./subway-elevation";
import { solidsForStation, stationById, STATION_DETAIL_ZOOM, type MapBounds } from "./station-map-geometry";

const draw = vi.hoisted(() => vi.fn<(_scene: Scene) => void>());
vi.mock("three", async original => ({
  ...await original<typeof import("three")>(),
  WebGLRenderer: class { render = draw; resetState() {} setViewport() {} dispose() {} },
}));

const eastSeoul: MapBounds = [127.05, 37.52, 127.10, 37.55];
const spans = visibleViaductSpans(eastSeoul, 20);
const material = new MeshBasicMaterial({ side: DoubleSide });
const meshes = spans.map(span => new Mesh(createViaductGeometry(span), material));
const origin = MercatorCoordinate.fromLngLat(viaductOrigin), scale = origin.meterInMercatorCoordinateUnits();
const stations = ["osm-node-5864568510", "osm-node-5933687362", "osm-node-5933687293", "osm-node-5933687059"];
const activeTrains = getScheduledFleet(Date.parse("2026-11-20T08:21:00+09:00"));
const loops = ["inner-loop", "outer-loop"].map(direction => activeTrains.find(train => train.direction === direction)!.sampler);
afterAll(() => { material.dispose(); for (const mesh of meshes) mesh.geometry.dispose(); });

function deckHeightAt(p: SubwayCoordinate) {
  const m = MercatorCoordinate.fromLngLat(p);
  const ray = new Raycaster(new Vector3((m.x - origin.x) / scale, 40, (m.y - origin.y) / scale), new Vector3(0, -1, 0));
  const hit = ray.intersectObjects(meshes, false)[0];
  return hit && hit.point.y * scale / m.meterInMercatorCoordinateUnits();
}

function center(row: ViaductSection): SubwayCoordinate {
  const a = row.edge[0], b = row.edge.at(-1)!;
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
const links: ViaductSpan[][] = [];
for (const span of spans) {
  if (span.sections[0].joint) links.push([]);
  links.at(-1)!.push(span);
}

describe("2호선 성수–강변 고가 본선", () => {
  it("여섯 단부가 기존 접근 상판의 꺾인 절단면을 같은 좌표·높이로 이어받는다", () => {
    expect(links).toHaveLength(3);
    for (const [i, link] of links.entries()) {
      const start = link[0].sections[0], end = link.at(-1)!.sections.at(-1)!;
      for (const [index, joint] of [start, end].entries()) {
        const station = stationById.get(stations[i + index])!;
        const aprons = solidsForStation(station, true).filter(f => f.properties.part === "approach-deck");
        const apron = aprons.find(f => f.geometry.coordinates[0].some(p => p[0] === joint.edge[0][0] && p[1] === joint.edge[0][1]));
        expect(apron, station.name).toBeDefined();
        expect(joint.joint).toBe(true);
        expect(joint.top).toBeCloseTo(apron!.properties.top, 8);
        expect(joint.top - .985).toBeCloseTo(apron!.properties.base, 8);
        const ring = apron!.geometry.coordinates[0];
        const actualEdges = ring.slice(1).map((p, j) => [p.join(","), ring[j].join(",")].sort().join("|"));
        expect(joint.edge.length).toBeGreaterThan(2);
        for (let j = 1; j < joint.edge.length; j++) {
          expect(actualEdges).toContain([joint.edge[j].join(","), joint.edge[j - 1].join(",")].sort().join("|"));
        }
      }
      for (let j = 1; j < link.length; j++) expect(link[j].sections[0]).toBe(link[j - 1].sections.at(-1));
    }
  });

  it("세 구간의 양쪽 연결부·중간·곡선에서 두 운행선의 차폭 전체가 실제 메시 위에 있다", () => {
    expect(loops).toHaveLength(2);
    for (const link of links) {
      const start = link[0].sections[0], end = link.at(-1)!.sections.at(-1)!;
      for (const loop of loops) {
        const a = loop.project(center(start)).distanceMeters, b = loop.project(center(end)).distanceMeters;
        const length = Math.abs(b - a);
        expect(length).toBeGreaterThan(600);
        for (const stationSide of [a - Math.sign(b - a), b + Math.sign(b - a)]) {
          expect(deckHeightAt(loop.sample(stationSide).coordinate)).toBeUndefined();
        }
        for (const step of [1, length / 2, length - 1, ...Array.from({ length: Math.floor(length / 7) }, (_, i) => i * 7 + 2)]) {
          const d = a + Math.sign(b - a) * step, pose = getLine2CarPose(loop, d, 0);
          expect(loop.trackPositionAt!(d)).toBe("surface");
          for (const side of [-1.55, 0, 1.55]) {
            const p: SubwayCoordinate = [pose.coordinate[0] + side * Math.cos(pose.headingRadians) / 88250,
              pose.coordinate[1] - side * Math.sin(pose.headingRadians) / 111320];
            const bed = deckHeightAt(p);
            expect(bed, p.join(",")).toBeDefined();
            const clearance = getSubwayCarElevation(loop, d).altitude - bed!;
            expect(clearance, p.join(",")).toBeGreaterThan(0);
            expect(clearance, p.join(",")).toBeLessThan(.25);
          }
        }
      }
    }
  });

  it("역사·지선·전체망 화면을 비우고 역이 없는 상세 화면에서는 보이는 조각만 재사용한다", () => {
    expect(visibleViaductSpans(eastSeoul, STATION_DETAIL_ZOOM - .01)).toHaveLength(0);
    for (const [x, y] of [[127.0692, 37.54042], [127.078, 37.541], [127.0531, 37.5494], [127.1, 37.526]]) {
      expect(visibleViaductSpans([x - .0001, y - .0001, x + .0001, y + .0001], 20)).toHaveLength(0);
    }
    const viewport: MapBounds = [127.0769, 37.5379, 127.0773, 37.5383];
    const visible = visibleViaductSpans(viewport, STATION_DETAIL_ZOOM);
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThanOrEqual(2);
    expect(visibleViaductSpans(viewport, 22)[0]).toBe(visible[0]);
    const piers = links.map(link => link.flatMap(span => span.sections.slice(0, -1)).filter(row => row.pier));
    for (const rows of piers) {
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(row.joint).toBe(false);
    }
  });

  it("상세 뷰포트가 그대로면 같은 메시로 다시 그리고 화면을 떠나면 GPU 자원을 해제한다", () => {
    let zoom = 13, installed: CustomLayerInterface | undefined;
    let west = 127.0769;
    const events = new Map<string, () => void>();
    const identity = new Matrix4().toArray(), gl = {} as WebGL2RenderingContext;
    const input = { defaultProjectionData: { mainMatrix: identity } } as CustomRenderMethodInput;
    const map = {
      getLayer: (id: string) => id === "background" || installed?.id === id,
      getZoom: () => zoom, getCanvas: () => ({}), transform: { getMatrixForModel: () => identity },
      getBounds: () => ({ getWest: () => west, getEast: () => west + .0004, getSouth: () => 37.5379, getNorth: () => 37.5383 }),
      on: (event: string, callback: () => void) => events.set(event, callback), off: (event: string) => events.delete(event),
      addLayer: vi.fn((layer: CustomLayerInterface) => { installed = layer; layer.onAdd!(map as unknown as MapLibreMap, gl); }),
      removeLayer: vi.fn(() => { installed!.onRemove!(map as unknown as MapLibreMap, gl); installed = undefined; }),
      triggerRepaint: vi.fn(),
    };
    const release = attachLine2Viaduct(map as unknown as MapLibreMap);
    expect(map.addLayer).not.toHaveBeenCalled();
    zoom = 19; events.get("moveend")!();
    installed!.render(gl, input);
    const scene = draw.mock.calls.at(-1)![0], resident = [...scene.children] as Mesh[];
    expect(resident.length).toBeGreaterThan(0);
    const disposed = resident.map(mesh => vi.spyOn(mesh.geometry, "dispose"));
    events.get("moveend")!(); installed!.render(gl, input);
    expect(scene.children.every((mesh, i) => mesh === resident[i])).toBe(true);
    expect(map.addLayer).toHaveBeenCalledOnce(); expect(map.triggerRepaint).toHaveBeenCalledOnce();
    west = 126.98; events.get("moveend")!();
    expect(map.removeLayer).toHaveBeenCalledOnce();
    for (const dispose of disposed) expect(dispose).toHaveBeenCalledOnce();
    release(); expect(events.size).toBe(0);
  });
});
