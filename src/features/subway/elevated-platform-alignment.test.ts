import { describe, expect, it } from "vitest";
import { geographic, pointOnBridge } from "../dangsan/bridge-alignment";
import { railHeightAt } from "../dangsan/bridge-location";
import profiles from "./data/elevated-platform-profiles.json";
import source from "./data/subway-station-elevations.json";
import { getScheduledServiceFleet, type Direction } from "./line-2-timetable";
import { SEOUL_SUBWAY_OSM_NETWORK as network, type SubwayCoordinate } from "./osm-subway-network";
import { stationFacilities } from "./station-facilities";
import { stationMapLevel } from "./station-map-level";
import { createElevatedSubwayPath, createElevatedSubwayRoute, getSubwayCarElevation, getSubwayStationAltitude } from "./subway-elevation";
import { createSubwayDeckView } from "./subway-paths";
import type { SubwayRouteSampler } from "./subway-route-sampler";
import { createCarBody, createRunningGear } from "./subway-train-equipment";
import { SUBWAY_TRAIN_CAR_SPACING_METERS } from "./subway-train-dimensions";
import { doorCenters } from "./subway-train-shell";
import { getScheduledSubwayTrips, getSubwayTripJourney, sampleSubwayTrip } from "./subway-timetable";

const weekday = Date.parse("2026-11-23T08:30:00+09:00");
const examples = [{ name: "건대입구", id: "osm-node-5933687362" }, { name: "구의", id: "osm-node-5933687293" }];
const directions: Direction[] = ["inner-loop", "outer-loop"];

function footprint(id: string, sampler: SubwayRouteSampler) {
  const points = stationFacilities(id).flatMap(f =>
    f.properties.kind === "platform" && f.properties.basis !== "nearby" && f.geometry.type === "Polygon"
      ? f.geometry.coordinates[0].map(p => sampler.project(p as SubwayCoordinate).distanceMeters) : []);
  return [Math.min(...points), Math.max(...points)];
}

function modelHeights() {
  const gear = createRunningGear(), body = createCarBody(true, false);
  gear.computeBoundingBox();
  const wheel = gear.boundingBox!.min.z;
  const vertices = body.getAttribute("position");
  let sill = -Infinity;
  for (let i = 0; i < vertices.count; i++) {
    if (Math.abs(vertices.getX(i) - 1.48) < .06 && Math.abs(vertices.getY(i) - doorCenters(true)[0]) < .66
        && vertices.getZ(i) < 1.25) sill = Math.max(sill, vertices.getZ(i));
  }
  gear.dispose();
  body.dispose();
  return { wheel, sill };
}

describe("고가 정거장의 수직 정렬", () => {
  it("원자료의 공통 지반 환산값을 보존하고 고가 모형만 해당 승강장의 지반에 맞춘다", () => {
    expect(source.stations["osm-node-5933687362"]).toBe(11.3);
    expect(getSubwayStationAltitude("osm-node-5933687362")).toBe(13.56);
    expect(getSubwayStationAltitude("osm-node-6033314426")).toBe(17.45);
    expect(getSubwayStationAltitude("osm-node-6046634585")).toBe(-9.48);
    expect(getSubwayStationAltitude("osm-node-6048953573")).toBe(-17.12);
    for (const id of Object.keys(profiles)) {
      expect(getSubwayStationAltitude(id), id).toBeCloseTo(stationMapLevel(id).rail, 8);
    }
    // 4호선 산본은 등록 층과 OSM 고가교가 일치한다. 지하 선로인 3호선 백석은 층수만으로 올리지 않는다.
    expect(getSubwayStationAltitude("osm-node-5347811351")).toBe(9.4);
    expect(getSubwayStationAltitude("osm-node-5991942749")).toBeUndefined();
  });

  it("확인된 고가 승강장의 실제 양 끝과 접속 상판을 해당 노선의 표시 선로가 수평으로 통과한다", () => {
    const misses: string[] = [];
    for (const route of network.routes) {
      const paths = route.pathSegments.filter(p => p.length > 2).map(path =>
        createElevatedSubwayRoute(route.lineNumber, path, path[0].join() === path.at(-1)!.join())!);
      for (const station of network.stations.filter(s => s.lineNumber === route.lineNumber && s.id in profiles)) {
        // 당산 북단에서는 바로 이어지는 철교의 별도 고정점이 우선한다.
        if (station.name === "당산") continue;
        const rail = stationMapLevel(station.id).rail;
        for (const path of paths) {
          const center = path.project([station.longitude, station.latitude]);
          if (center.offsetMeters > 35) continue;
          const [a, b] = footprint(station.id, path);
          if (!Number.isFinite(a)) continue;
          if (b - a < 20 || b - a > 550) continue;
          const from = Math.max(0, a - 30), to = Math.min(path.totalDistanceMeters, b + 30);
          const error = Math.max(...[from, a, (a + b) / 2, b, to].map(d => Math.abs(path.elevationAt(d) - rail)));
          if (error > .001) misses.push(station.name + " " + error.toFixed(3) + "m");
        }
      }
    }
    expect(misses).toEqual([]);
  });

  for (const { name, id } of examples) it.each(directions)(name + " %s 시간표 열차의 열 칸이 두 접속부와 승강장을 차례로 통과한다", direction => {
    const train = getScheduledServiceFleet(weekday).find(t => t.direction === direction &&
      t.scheduledStops.some(s => s.station === name && s.arrivalMs && s.departureMs))!;
    const stop = train.scheduledStops.find(s => s.station === name && s.arrivalMs && s.departureMs)!;
    const { sampler } = train, { rail, top } = stationMapLevel(id);
    const [start, end] = footprint(id, sampler);
    expect(end - start).toBeGreaterThan(190);
    const { wheel, sill } = modelHeights();
    const entries = new Set<number>(), exits = new Set<number>();
    let heightError = 0, wheelError = 0, thresholdError = 0;
    for (let t = stop.arrivalMs! - 60_000; t <= stop.departureMs! + 60_000; t += 500) {
      const state = train.getState(t);
      for (const pose of state.carPoses) {
        const d = pose.distanceMeters;
        if (d < start - 30 || d > end + 30) continue;
        if (d < start) entries.add(pose.carIndex);
        if (d > end) exits.add(pose.carIndex);
        const { altitude, pitch } = getSubwayCarElevation(sampler, d);
        heightError = Math.max(heightError, Math.abs(altitude - rail));
        expect(pitch).toBeCloseTo(0, 8);
        if (d < start || d > end) continue;
        wheelError = Math.max(wheelError, Math.abs(altitude + wheel - rail));
        thresholdError = Math.max(thresholdError, Math.abs(altitude + sill - top));
      }
    }
    expect(entries.size).toBe(10);
    expect(exits.size).toBe(10);
    expect(heightError).toBeLessThan(.001);
    expect(wheelError).toBeLessThan(.001);
    expect(thresholdError).toBeLessThan(.01);

    const path = network.serviceRoutes.find(r => r.direction === direction)!.path;
    const { vertices } = createElevatedSubwayPath(2, path);
    const station = network.stations.find(s => s.id === id)!;
    const local = vertices.filter(([x, y]) => Math.abs(x - station.longitude) < .007 && Math.abs(y - station.latitude) < .007)
      .map(([x, y, z]) => ({ d: sampler.project([x, y]).distanceMeters, z }));
    for (const d of [start - 30, start, (start + end) / 2, end, end + 30]) {
      const i = local.findIndex(p => p.d > d);
      const a = local[i - 1], b = local[i];
      expect(a.z + (b.z - a.z) * (d - a.d) / (b.d - a.d)).toBeCloseTo(rail, 7);
    }
  });

  it("건대입구와 구의를 잇는 양방향 선로도 두 고가역의 레일 기준면 사이에서만 변한다", () => {
    for (const direction of directions) {
      const sampler = getScheduledServiceFleet(weekday).find(t => t.direction === direction)!.sampler;
      const [a, b] = examples.map(s => {
        const [from, to] = footprint(s.id, sampler);
        return (from + to) / 2;
      }).sort((x, y) => x - y);
      for (let d = a; d <= b; d += 5) {
        expect(sampler.elevationAt!(d)).toBeGreaterThanOrEqual(13.5);
        expect(sampler.elevationAt!(d)).toBeLessThanOrEqual(13.56);
      }
    }
  });

  it.each([
    [1, "양주", "osm-node-5050088099"], [4, "불암산", "osm-node-6036160373"], [7, "도봉산", "osm-node-4520130246"],
  ] as const)("%i호선 %s의 실제 시·종착 경로가 승강장 안에서 잘려도 바깥으로 연장된 차량까지 수평이다", (line, name, id) => {
    for (const endpoint of ["origin", "destination"] as const) {
      const trip = getScheduledSubwayTrips(weekday).find(t => t[0] === line && getSubwayTripJourney(t)[endpoint] === name)!;
      const train = sampleSubwayTrip(trip, endpoint === "origin" ? trip[1] : trip[2])!;
      const { rail } = stationMapLevel(id);
      for (let i = 0; i < train.carCount; i++) {
        const d = train.frontDistanceMeters - i * SUBWAY_TRAIN_CAR_SPACING_METERS;
        expect(getSubwayCarElevation(train.sampler, d).altitude).toBeCloseTo(rail, 6);
      }
    }
  });

  it("고가역 카메라의 지상·승강장 전환에서 동일 위치의 열차 바퀴와 지도 선로가 함께 이동한다", () => {
    const sampler = getScheduledServiceFleet(weekday)[0].sampler;
    const { rail, top } = stationMapLevel(examples[0].id);
    const [start, end] = footprint(examples[0].id, sampler);
    const d = (start + end) / 2, [lng, lat] = sampler.sample(d).coordinate;
    let elevation = 0;
    const view = createSubwayDeckView({ getCenterElevation: () => elevation });
    const camera = { width: 500, height: 350, viewState: { longitude: lng, latitude: lat, zoom: 17.5, pitch: 55 } };
    const positions = [0, top, 0].map(center => {
      elevation = center;
      const viewport = view.makeViewport(camera)!;
      const y = (z: number) => viewport.project([lng, lat, z])[1];
      expect(y(getSubwayCarElevation(sampler, d).altitude)).toBeCloseTo(y(rail), 7);
      expect(y(top)).toBeLessThan(y(rail));
      return y(rail);
    });
    expect(positions[1]).toBeGreaterThan(positions[0] + 10);
    expect(positions[2]).toBe(positions[0]);
  });

  it("당산 승강장에 접한 철교의 원래 고정점과 미측정 구간의 지면을 유지한다", () => {
    for (const direction of directions) {
      const sampler = getScheduledServiceFleet(weekday).find(t => t.direction === direction)!.sampler;
      for (const along of [0, 290]) {
        const p = pointOnBridge(along);
        const d = sampler.project(geographic(p.east, p.south)).distanceMeters;
        if (along === 0 && process.env.PRINT_DANGSAN_JOINS) {
          const station = network.stations.find(s => s.lineNumber === 2 && s.name === "당산")!;
          const center = sampler.project([station.longitude, station.latitude]).distanceMeters;
          const [a, b] = footprint(station.id, sampler);
          const path = network.serviceRoutes.find(r => r.direction === direction)!.path;
          const controls = createElevatedSubwayRoute(2, path, true)!.controls
            .filter(c => Math.abs(d - c.distance) < 70).map(c => [c.distance, c.altitude]);
          console.log(JSON.stringify({ direction, center, ends: [a, b], bridge: d, audited: direction === "outer-loop" ? sampler.elevationAt!(7801.513786867415) : null, controls }));
        }
        expect(sampler.elevationAt!(d)).toBeCloseTo(railHeightAt(along), 8);
      }
    }
    const path = network.routes.find(r => r.lineNumber === 4)!.pathSegments[0];
    const route = createElevatedSubwayRoute(4, path, false)!;
    const [from, to] = footprint("osm-node-5347811351", route);
    expect(route.elevationAt((from + to) / 2)).toBeCloseTo(9.4);
    expect(route.elevationAt(from - 350)).toBe(0);
    expect(route.elevationAt(to + 350)).toBe(0);
  });
});
