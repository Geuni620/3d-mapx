import { readFileSync } from "node:fs";
import { MercatorCoordinate, type Map as MapLibreMap } from "maplibre-gl";
import { Box3, InstancedMesh, Matrix4, Scene, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describe, expect, it, vi } from "vitest";
import { createGltfLoader } from "../../app/gltf-loader";
import { createSubwayRollingStock } from "./subway-rolling-stock";
import { getScheduledSubwayTrips, getSubwayTripJourney, getSubwayTripLegs, sampleSubwayTrip } from "./subway-timetable";
import { solidsForStation, stationById, stationBearing } from "./station-map-geometry";
import type { RenderedTrains } from "./subway-train-custom-layer";
import { SUBWAY_TRAIN_CAR_SPACING_METERS } from "./subway-train-dimensions";
import { SUBWAY_LINES } from "./subway-constants";
import { calculateCoordinateDistanceMeters, sampleSubwayRouteChordPose } from "./subway-route-sampler";
import { getScheduledServiceFleet } from "./line-2-timetable";
import type { PlatformBerth } from "./platform-berths";
import timetableRaw from "./data/subway-timetable.json?raw";
import { createElevatedSubwayRoute } from "./subway-elevation";
import { trackRanges } from "./track-position";
import type { SubwayCoordinate } from "./osm-subway-network";

const midnight = Date.parse("2026-11-23T00:00:00+09:00");
const trips = getScheduledSubwayTrips(midnight + 8 * 3600_000);
function branch(origin: string, destination: string) {
  return trips.find(trip => trip[0] === 2 && getSubwayTripJourney(trip).origin === origin &&
    getSubwayTripJourney(trip).destination === destination)!;
}

async function readStock(line: number) {
  const file = readFileSync(`public/rolling-stock/line-${line}.glb`);
  const length = file.readUInt32LE(12);
  const header = JSON.parse(file.toString("utf8", 20, 20 + length));
  // 정점·노드·축·문 정보는 배포본 그대로 읽고, Node에서 이미지 디코딩만 생략한다.
  for (const material of header.materials) delete material.pbrMetallicRoughness.baseColorTexture;
  file.write(JSON.stringify(header).padEnd(length, " "), 20);
  return createGltfLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, "");
}

describe("시간표 GLB 편성의 종방향 정차 위치", () => {
  it("모든 영업일 운행 패턴의 대표 승강장에 선두를 맞춰도 후미가 들어간다", { timeout: 20_000 }, () => {
    const misses = new Set<string>();
    const patterns = new Set<string>();
    function check(berth: PlatformBerth | undefined, key: string) {
      if (berth?.source === "representative" && !berth.fits) misses.add(key);
    }
    for (const date of ["2026-11-20", "2026-11-21", "2026-11-22"]) {
      const day = Date.parse(date + "T08:00:00+09:00");
      for (const trip of getScheduledSubwayTrips(day)) {
        const key = [trip[0], trip[3], trip[4]].join("/");
        if (patterns.has(key)) continue;
        patterns.add(key);
        let clock = trip[1];
        check(sampleSubwayTrip(trip, clock)?.platformBerth, key);
        for (const [leg, travel, dwell, passes] of getSubwayTripLegs(trip)) {
          clock += travel;
          if (!passes) check(sampleSubwayTrip(trip, clock)?.platformBerth, key + "/" + leg);
          clock += dwell;
        }
      }
      for (const train of getScheduledServiceFleet(day)) {
        for (const stop of train.scheduledStops) {
          const key = train.direction + "/" + stop.station;
          if (patterns.has(key)) continue;
          patterns.add(key);
          check(train.getMotion(stop.arrivalMs ?? stop.departureMs!).platformBerth, key);
        }
      }
    }
    expect([...misses]).toEqual([]);
  });

  it("1~8호선 배포 GLB의 운전실·중간차 외형은 19m이고 차량 중심은 19.5m 간격이다", async () => {
    expect(SUBWAY_TRAIN_CAR_SPACING_METERS).toBe(19.5);
    for (const line of SUBWAY_LINES) {
      const asset = await readStock(line);
      for (const part of ["cab", "trailer"]) {
        const bounds = new Box3().setFromObject(asset.scene.getObjectByName(part)!, true);
        expect(bounds.min.z).toBe(-9.5);
        expect(bounds.max.z).toBe(9.5);
      }
    }
  });

  it("관계 시작점 뒤에서 성수 지선의 네 칸을 모두 그리고 실제 GLB의 앞끝을 승강장에 댄다", async () => {
    const trip = branch("성수", "신설동");
    const train = sampleSubwayTrip(trip, trip[1])!;
    const berth = train.platformBerth!;
    expect(berth).toMatchObject({ fits: true, source: "way/625534087" });
    expect(train.frontDistanceMeters).toBe(berth.leadCenter);
    expect(train.frontDistanceMeters).toBeLessThan(0);

    const scene = new Scene(), drawn: RenderedTrains = new Set();
    const asset = await readStock(2);
    const load = vi.spyOn(GLTFLoader.prototype, "load").mockImplementation((_url, done) => { done(asset); });
    const layer = createSubwayRollingStock(scene, { triggerRepaint() {} } as MapLibreMap, () => [2], new Set(), drawn);
    const [lng, lat] = train.front;
    const bounds = { west: lng - .000001, east: lng + .000001, south: lat - .000001, north: lat + .000001 };
    const origin = MercatorCoordinate.fromLngLat(train.sampler.sample(berth.end).coordinate);
    const unit = origin.meterInMercatorCoordinateUnits();
    const at = midnight + trip[1] * 1000;
    try {
      layer.update(at, origin, bounds);
      expect(layer.update(at, origin, bounds)).toBe(true);
      expect([...drawn]).toEqual([trip]);
      const heading = train.sampler.sample(berth.end).headingRadians;
      const axis = new Vector3(Math.sin(heading), Math.cos(heading), 0);
      const ranges = { lead: -Infinity, tail: Infinity };
      const matrix = new Matrix4(), vertex = new Vector3();
      for (const part of scene.children) {
        if (!(part instanceof InstancedMesh) || !part.name.startsWith("cab-")) continue;
        expect(part.count).toBe(2);
        const position = part.geometry.getAttribute("position");
        for (const instance of [0, 1]) {
          part.getMatrixAt(instance, matrix);
          for (let i = 0; i < position.count; i++) {
            const along = vertex.fromBufferAttribute(position, i).applyMatrix4(matrix).dot(axis) / unit;
            if (!instance) ranges.lead = Math.max(ranges.lead, along);
            else ranges.tail = Math.min(ranges.tail, along);
          }
        }
      }
      expect(scene.children.filter(p => p.name.startsWith("trailer-")).length).toBeGreaterThan(0);
      for (const part of scene.children.filter(p => p.name.startsWith("trailer-"))) expect((part as InstancedMesh).count).toBe(2);
      expect(ranges.lead).toBeCloseTo(0, 2);
      expect(ranges.tail).toBeCloseTo(-77.5, 1);
    } finally {
      load.mockRestore();
      layer.dispose();
    }
  });

  it("까치산의 양방향 시·종착 GLB가 지도 도식의 서로 반대 끝에서 정차한다", () => {
    const station = stationById.get("osm-node-6033364443")!;
    const platform = solidsForStation(station, true).find(f => f.properties.part === "platform")!;
    const axis = stationBearing(station) * Math.PI / 180;
    const center = MercatorCoordinate.fromLngLat([station.longitude, station.latitude]);
    const along = (p: number[]) => {
      const v = MercatorCoordinate.fromLngLat([p[0], p[1]]);
      return ((v.x - center.x) * Math.sin(axis) + (center.y - v.y) * Math.cos(axis)) / center.meterInMercatorCoordinateUnits();
    };
    const limits = platform.geometry.coordinates[0].map(along);
    for (const outbound of [true, false]) {
      const trip = outbound ? branch("까치산", "신도림") : branch("신도림", "까치산");
      const t = outbound ? trip[1] : trip[2];
      const train = sampleSubwayTrip(trip, t)!;
      const berth = train.platformBerth!;
      expect(berth).toMatchObject({ source: "representative", fits: true });
      expect(train.speedMetersPerSecond).toBe(0);
      expect(train.frontDistanceMeters).toBe(berth.leadCenter);
      const forward = Math.cos(train.sampler.sample(berth.end).headingRadians - axis) > 0;
      expect(along(train.sampler.sample(berth.end).coordinate)).toBeCloseTo(forward ? Math.max(...limits) : Math.min(...limits), 2);
      if (!outbound) {
        expect(berth.end).toBeGreaterThan(train.sampler.totalDistanceMeters);
        expect(sampleSubwayTrip(trip, t + .001)).toBeUndefined();
      }
    }
  });

  it("양천구청의 짧은 OSM 외곽 끝에 정렬하고 6량 전부가 수용된다고 기록하지 않는다", () => {
    const trip = branch("까치산", "신도림");
    const arrival = trip[1] + 150 + 30 + 180;
    const train = sampleSubwayTrip(trip, arrival)!;
    const berth = train.platformBerth!;
    expect(berth).toMatchObject({ source: "way/625723162", fits: false });
    expect(berth.rearClearanceMeters).toBeLessThan(-39);
    expect(berth.end - berth.start).toBeCloseTo(77.06, 2);
    expect(train.frontDistanceMeters).toBe(berth.leadCenter);
    expect(train.frontDistanceMeters + 9.5).toBeCloseTo(berth.end, 1);
    expect(sampleSubwayTrip(trip, arrival + 29.999)?.front).toEqual(train.front);
    expect(sampleSubwayTrip(trip, arrival + 30.001)?.dwelling).toBe(false);
  });

  it("서울역 시발 10량의 실제 GLB 앞끝·후미가 같은 선로를 통과하는 t32 편성과 일치한다", async () => {
    const table: { paths: SubwayCoordinate[][]; legs: [number, number, number][] } = JSON.parse(timetableRaw);
    const berths = JSON.parse(readFileSync("src/features/subway/data/platform-berths.json", "utf8"));
    // 시간표를 다시 생성하면 경로 번호가 바뀌므로 서울역 시발 경로를 선행 경로 기록에서 찾는다.
    const originPath = Number(Object.keys(berths.predecessors)[0]);
    const original = trips.find(t => table.legs[getSubwayTripLegs(t)[0][0]][0] === originPath)!;
    const regular = trips.find(t => t[0] === 1 && getSubwayTripLegs(t).some(([leg, , dwell]) =>
      table.legs[leg][0] === 32 && table.legs[leg][2] === 38678.66 && dwell > 0))!;
    let arrival = regular[1];
    for (const [leg, travel, dwell] of getSubwayTripLegs(regular)) {
      arrival += travel;
      if (table.legs[leg][2] === 38678.66) break;
      arrival += dwell;
    }
    const origin = sampleSubwayTrip(original, original[1])!, through = sampleSubwayTrip(regular, arrival)!;
    expect(origin.platformBerth).toMatchObject({ source: "way/1300439434", start: -279.5, end: 6.44, fits: true });
    expect(through.platformBerth?.source).toBe(origin.platformBerth!.source);
    expect(origin.frontDistanceMeters).toBeLessThan(0);
    const raw = createElevatedSubwayRoute(1, table.paths[originPath], false, trackRanges.timetable[originPath], 650)!;
    for (const d of [0, 5, 100, raw.totalDistanceMeters]) expect(origin.sampler.sample(d)).toEqual(raw.sample(d));
    expect(calculateCoordinateDistanceMeters(origin.sampler.sample(-.001).coordinate, table.paths[originPath][0])).toBeLessThan(.002);
    expect(calculateCoordinateDistanceMeters(origin.sampler.sample(-180).coordinate, raw.sample(-180).coordinate)).toBeGreaterThan(10);

    const scene = new Scene(), drawn: RenderedTrains = new Set(), output = new Set<1>();
    const asset = await readStock(1);
    const load = vi.spyOn(GLTFLoader.prototype, "load").mockImplementation((_url, done) => { done(asset); });
    const layer = createSubwayRollingStock(scene, { triggerRepaint() {} } as MapLibreMap, () => [1], output, drawn);
    const ref = MercatorCoordinate.fromLngLat(through.front), unit = ref.meterInMercatorCoordinateUnits();
    function matrices(train: typeof origin, trip: typeof original, at: number) {
      const [lng, lat] = train.front;
      const bounds = { west: lng - 1e-8, east: lng + 1e-8, south: lat - 1e-8, north: lat + 1e-8 };
      drawn.clear();
      layer.update(midnight + at * 1000, ref, bounds);
      layer.update(midnight + at * 1000, ref, bounds);
      expect([...drawn]).toEqual([trip]);
      return scene.children.filter((p): p is InstancedMesh => p instanceof InstancedMesh && /^(cab|trailer)-/.test(p.name))
        .map(mesh => {
          expect(mesh.count).toBe(mesh.name.startsWith("cab-") ? 2 : 8);
          return Array.from({ length: mesh.count }, (_, i) => {
            const m = new Matrix4(); mesh.getMatrixAt(i, m); return m;
          });
        });
    }
    try {
      const a = matrices(origin, original, original[1]), b = matrices(through, regular, arrival);
      const p = new Vector3(), q = new Vector3();
      const parts = scene.children.filter((part): part is InstancedMesh => part instanceof InstancedMesh && /^(cab|trailer)-/.test(part.name));
      expect(parts.some(part => part.name.startsWith("cab-"))).toBe(true);
      expect(parts.some(part => part.name.startsWith("trailer-"))).toBe(true);
      const [, , , , end] = berths.paths[`t${originPath}`]["0.00"];
      const cap = MercatorCoordinate.fromLngLat([end[0], end[1]]);
      let maxFront = 0, maxOther = 0, forwardEnd = -Infinity;
      parts.forEach((part, j) => {
        const vertices = part.geometry.getAttribute("position");
        for (let i = 0; i < part.count; i++) {
          for (let v = 0; v < vertices.count; v++) {
            p.fromBufferAttribute(vertices, v); q.copy(p);
            const delta = p.applyMatrix4(a[j][i]).distanceTo(q.applyMatrix4(b[j][i])) / unit;
            if (part.name.startsWith("cab-") && i === 0) {
              maxFront = Math.max(maxFront, delta);
              const along = ((p.x + ref.x - cap.x) * Math.sin(end[2]) + (p.y + cap.y - ref.y) * Math.cos(end[2])) / unit;
              forwardEnd = Math.max(forwardEnd, along);
            }
            else maxOther = Math.max(maxOther, delta);
          }
        }
      });
      // 시발 경로는 0m 원점을 고정하고 통과 경로는 같은 꼭짓점의 모서리를 둥글게 그린다.
      expect(maxFront).toBeLessThan(.07);
      expect(maxOther).toBeLessThan(.001);
      expect(Math.abs(forwardEnd)).toBeLessThan(.001);
    } finally {
      load.mockRestore();
      layer.dispose();
    }
  });

  it("광명셔틀은 4량으로 광명 5번 승강장에 도착하고 반대 방향은 6번 승강장에서 출발한다", () => {
    for (const [origin, source] of [["영등포", "way/167713999"], ["광명", "way/168405060"]]) {
      const trip = trips.find(t => t[0] === 1 && t[4] === 4 && getSubwayTripJourney(t).origin === origin)!;
      const train = sampleSubwayTrip(trip, origin === "광명" ? trip[1] : trip[2])!;
      expect(train.platformBerth).toMatchObject({ source, fits: true });
      expect(train.platformBerth!.end - train.platformBerth!.start).toBeGreaterThan(440);
      expect(train.frontDistanceMeters).toBeCloseTo(train.platformBerth!.leadCenter, 6);
    }
  });

  it("오이도→진접 열차가 산본에서 출발할 때 열 칸 모두 도착한 승강장에 이어진다", () => {
    const trip = trips.find(t => t[0] === 4 && getSubwayTripJourney(t).origin === "오이도" &&
      getSubwayTripJourney(t).destination === "진접")!;
    let departure = trip[1];
    for (const [, travel, dwell] of getSubwayTripLegs(trip)) {
      departure += travel + dwell;
      if (sampleSubwayTrip(trip, departure - .001)?.platformBerth?.source === "way/626510492") break;
    }
    const parked = sampleSubwayTrip(trip, departure - .001)!;
    const leaving = sampleSubwayTrip(trip, departure)!;
    expect(parked.platformBerth?.source).toBe("way/626510492");
    expect(leaving.platformBerth?.source).toBe(parked.platformBerth?.source);
    for (let i = 0; i < trip[4]; i++) {
      const a = sampleSubwayRouteChordPose(parked.sampler, parked.frontDistanceMeters - i * 19.5, 6.9);
      const b = sampleSubwayRouteChordPose(leaving.sampler, leaving.frontDistanceMeters - i * 19.5, 6.9);
      expect(calculateCoordinateDistanceMeters(a.coordinate, b.coordinate)).toBeLessThan(.001);
      expect(a.headingRadians).toBeCloseTo(b.headingRadians, 6);
    }
  });
});
