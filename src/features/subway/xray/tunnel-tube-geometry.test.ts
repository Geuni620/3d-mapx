import { MercatorCoordinate } from "maplibre-gl";
import { Line3, Vector3 } from "three";
import { expect, it } from "vitest";
import { getScheduledFleet } from "../line-2-timetable";
import { SEOUL_SUBWAY_OSM_NETWORK, type SubwayCoordinate } from "../osm-subway-network";
import { getSubwayMapPaths } from "../subway-paths";
import type { TrackPosition } from "../track-position";
import { trackRanges } from "../track-position";
import { createTunnelGeometry, indexTunnelBatches, PORTAL_FADE_METERS, tunnelToMercator } from "./tunnel-tube-geometry";

const a: SubwayCoordinate = [127, 37.5], b: SubwayCoordinate = [127.003, 37.5];
const c: SubwayCoordinate = [127.007, 37.501], d: SubwayCoordinate = [127.011, 37.503];
function span(position: TrackPosition, path: SubwayCoordinate[]) {
  return { lineNumber: 2 as const, position, path,
    elevatedPath: path.map(([x, y], i): [number, number, number] => [x, y, -15 + 2 * i]) };
}

it("같은 음수 고도에서도 지하로 분류한 구간만 생성한다", () => {
  const other = (["surface", "open", "unknown"] as const).map(position => span(position, [a, b]));
  expect(indexTunnelBatches(other)).toEqual([]);
  const batches = indexTunnelBatches([...other, span("underground", [b, c])]);
  expect(batches).toHaveLength(1);
  expect(batches[0].rings).toHaveLength(2);
});

it("지상으로 나가는 포털은 경계 꼭짓점에서 열린 채 끝나고 미확인 구간을 포털로 간주하지 않는다", () => {
  const [batch] = indexTunnelBatches([
    span("open", [a, [...b]]), span("underground", [b, c]), span("unknown", [c, d]),
    { ...span("surface", [c, d]), lineNumber: 3 },
  ]);
  expect(batch.fadeStart).toBe(true);
  expect(batch.fadeEnd).toBe(false);
  const geometry = createTunnelGeometry(batch);
  const portals = geometry.getAttribute("trackDistance");
  const sides = portals.count / 2;
  for (let i = 0; i < sides; i++) {
    expect(portals.getX(i)).toBe(0);
    expect(portals.getX(i + sides)).toBeGreaterThan(PORTAL_FADE_METERS);
    expect(portals.getY(i + sides)).toBe(PORTAL_FADE_METERS);
  }
  // 옆면 두 삼각형뿐이며 모든 면은 서로 다른 두 링을 연결한다.
  const indices = geometry.getIndex()!;
  expect(indices.count).toBe(sides * 6);
  for (let i = 0; i < indices.count; i += 3) {
    const rings = [0, 1, 2].map(j => Math.floor(indices.getX(i + j) / sides));
    expect(new Set(rings).size).toBe(2);
  }
  geometry.dispose();
});

it("곡선과 고도 보정점을 보존하고 컬링 배치 경계에서 좌표와 법선이 이어진다", () => {
  const sample = span("underground", [a, b, c, d]);
  const batches = indexTunnelBatches([sample]);
  expect(batches).toHaveLength(2);
  const first = createTunnelGeometry(batches[0]), last = createTunnelGeometry(batches[1]);
  const sides = last.getAttribute("position").count / 2;
  for (const name of ["position", "normal", "trackDistance"]) {
    const x = first.getAttribute(name), y = last.getAttribute(name);
    expect(x.array.slice(-sides * x.itemSize)).toEqual(y.array.slice(0, sides * y.itemSize));
  }
  for (const [i, ring] of batches[0].rings.entries()) {
    const m = ring.center.clone().applyMatrix4(tunnelToMercator);
    const mercator = new MercatorCoordinate(m.x, m.y, m.z);
    expect(mercator.toAltitude()).toBeCloseTo(sample.elevatedPath[i][2] + 1.9, 5);
  }
  first.dispose(); last.dispose();
});

it("삼성에서 종합운동장까지 2001열차 10량이 실제 지하 튜브의 단면 안에 들어간다", () => {
  const departure = Date.parse("2026-11-20T05:30:00+09:00");
  const train = getScheduledFleet(departure).find(t => t.number === "2001")!;
  const batches = indexTunnelBatches(getSubwayMapPaths()).filter(batch => batch.line === 2);
  const inverse = tunnelToMercator.clone().invert();
  const edge = new Line3(), closest = new Vector3();
  for (const seconds of [0, 30, 60, 90]) {
    const poses = train.getState(departure + seconds * 1000).carPoses;
    expect(poses).toHaveLength(10);
    for (const pose of poses) {
      const rail = train.sampler.elevationAt!(pose.distanceMeters);
      expect(train.sampler.trackPositionAt!(pose.distanceMeters)).toBe("underground");
      const m = MercatorCoordinate.fromLngLat(pose.coordinate, rail + 1.9);
      const point = new Vector3(m.x, m.y, m.z).applyMatrix4(inverse);
      let clearance = -Infinity;
      for (const batch of batches) {
        if (!batch.bounds.containsPoint(point)) continue;
        for (let i = batch.start; i < batch.end; i++) {
          edge.set(batch.rings[i].center, batch.rings[i + 1].center).closestPointToPoint(point, true, closest);
          clearance = Math.max(clearance, batch.rings[i].radius - point.distanceTo(closest));
        }
      }
      // 단면 안에 차폭 절반과 축에서 차체 모서리까지의 높이 여유가 함께 들어간다.
      expect(clearance).toBeGreaterThan(Math.hypot(1.56, 1.9));
    }
  }
});

it("1~8호선에서 열린 터널 끝의 수평 좌표가 원본 지하 구간 경계와 일치한다", () => {
  const paths = getSubwayMapPaths();
  expect(getSubwayMapPaths()).toBe(paths);
  const batches = indexTunnelBatches(paths);
  const key = (line: number, lng: number, lat: number) => [line, lng.toFixed(7), lat.toFixed(7)].join("/");
  const fromData = new Set<string>();
  for (const route of SEOUL_SUBWAY_OSM_NETWORK.routes) {
    for (const [i, path] of route.pathSegments.entries()) {
      let start = 0;
      for (const [end, position] of trackRanges.network[route.lineNumber][i]) {
        if (position === "underground") {
          fromData.add(key(route.lineNumber, ...path[start]));
          fromData.add(key(route.lineNumber, ...path[end]));
        }
        start = end;
      }
    }
  }
  const fromGeometry = new Set<string>();
  for (const batch of batches) {
    for (const i of [batch.start, batch.end]) {
      if (i !== 0 && i !== batch.rings.length - 1) continue;
      const m = batch.rings[i].center.clone().applyMatrix4(tunnelToMercator);
      const { lng, lat } = new MercatorCoordinate(m.x, m.y, m.z).toLngLat();
      fromGeometry.add(key(batch.line, lng, lat));
    }
  }
  for (const endpoint of fromData) expect(fromGeometry.has(endpoint), endpoint).toBe(true);
});
