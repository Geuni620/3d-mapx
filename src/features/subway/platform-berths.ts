import raw from "./data/platform-berths.json?raw";
import { SEOUL_SUBWAY_OSM_NETWORK } from "./osm-subway-network";
import { schematicPlatformSize } from "./station-platform-span";
import { schematicAxisFor, schematicCurveFrame, schematicCurvePoint } from "./station-schematic-axis";
import { publicMetrics } from "./station-public-metrics";
import type { SubwayLineNumber } from "./subway-constants";
import { getSubwayCarElevation } from "./subway-elevation";
import { sampleSubwayRouteChordPose, type SubwayRouteSampler } from "./subway-route-sampler";
import { SUBWAY_TRAIN_BOGIE_OFFSET_METERS, SUBWAY_TRAIN_CAR_SPACING_METERS } from "./subway-train-dimensions";
import { getLine2CabVertices } from "./subway-train-model";

type Plane = [lng: number, lat: number, heading: number];
type Vertex = [right: number, forward: number, up: number];
type Span = [start: number, end: number, source: string, rearPlane: Plane, frontPlane: Plane];
type Schematic = [center: number, stationNode: number, heading: number];
type Stock = SubwayLineNumber | "line-2-main";

const data: {
  paths: Record<string, Record<string, Span | Schematic | undefined> | undefined>;
  cabEnvelopes: Record<string, Vertex[]>;
  joins: Record<string, [number, number] | undefined>;
  predecessors: Record<string, { path: number; first: number; origin: number; measure: number } | undefined>;
} = JSON.parse(raw);
const stations = new Map(SEOUL_SUBWAY_OSM_NETWORK.stations.map(s => [s.osmNodeId, s]));
const radians = Math.PI / 180;
const metersPerDegree = 6_371_008.8 * radians;

export function getTimetablePathJoin(previousLeg: number, nextLeg: number) {
  return data.joins[previousLeg + ":" + nextLeg];
}
export function getTimetablePredecessor(path: number) {
  return data.predecessors[path];
}

export interface PlatformBerth {
  source: string;
  start: number;
  end: number;
  /** 선두차 피벗의 원본 경로 누적거리. 개방 경로의 시·종착점 밖일 수 있다. */
  leadCenter: number;
  rearClearanceMeters: number;
  /** OSM에 그려진 승강장의 일부만 확인되면 선두 정렬과 후미 수용 여부를 따로 보존한다. */
  fits: boolean;
}

function relativeToPlane(coordinate: readonly [number, number], [lng, lat, heading]: Plane) {
  const dx = (coordinate[0] - lng) * metersPerDegree * Math.cos(lat * radians);
  const dy = (coordinate[1] - lat) * metersPerDegree;
  return {
    along: dx * Math.sin(heading) + dy * Math.cos(heading),
    across: dx * Math.cos(heading) - dy * Math.sin(heading),
  };
}

// 지도에는 원본 누적거리를 유지한 곡선을 그린다. 실제 위치에서 횡단면까지의 거리로 보정한다.
function atPlane(estimate: number, offset: (distance: number) => number) {
  let distance = estimate;
  for (let i = 0; i < 10; i++) {
    const error = offset(distance);
    if (Math.abs(error) < .0001) return distance;
    distance -= error;
    if (Math.abs(distance - estimate) > 45) return undefined;
  }
  return Math.abs(offset(distance)) < .001 ? distance : undefined;
}

function schematicSpan(sampler: SubwayRouteSampler, [center, node, heading]: Schematic): Span | undefined {
  const station = stations.get(node);
  if (!station) return;
  const { longitude, latitude } = station;
  const area = publicMetrics.stations[station.id]?.platformArea;
  const { length } = schematicPlatformSize({ ...station, line: String(station.lineNumber) }, area);
  const axis = schematicAxisFor(station.id);
  function planeAt(offset: number): Plane {
    if (axis?.points) {
      const forward = Math.cos(heading - axis.bearing * radians) > 0;
      const frame = schematicCurveFrame(axis.points, forward ? offset : -offset);
      return [...schematicCurvePoint({ longitude, latitude }, frame), frame.heading + (forward ? 0 : Math.PI)];
    }
    return [
      longitude + offset * Math.sin(heading) / (111320 * Math.cos(latitude * radians)),
      latitude + offset * Math.cos(heading) / 111320,
      heading,
    ];
  }
  function endAt(offset: number) {
    const plane = planeAt(offset);
    const measure = atPlane(center + offset, d => relativeToPlane(sampler.sample(d).coordinate, plane).along);
    if (measure === undefined) return;
    const pose = sampler.sample(measure);
    if (Math.cos(pose.headingRadians - plane[2]) < .85 || Math.abs(relativeToPlane(pose.coordinate, plane).across) > 32) return;
    return { measure, plane };
  }
  const rear = endAt(-length / 2);
  const front = endAt(length / 2);
  if (rear && front && front.measure > rear.measure) {
    return [rear.measure, front.measure, "representative", rear.plane, front.plane];
  }
}

function cabOffset(sampler: SubwayRouteSampler, center: number, plane: Plane, vertices: Vertex[], tail = false) {
  const pose = sampleSubwayRouteChordPose(sampler, center, SUBWAY_TRAIN_BOGIE_OFFSET_METERS);
  const direction = tail ? -1 : 1;
  const pitch = direction * getSubwayCarElevation(sampler, center).pitch;
  // 후미 운전실은 진행축·피치가 반전된다. 각 모형의 실제 꼭짓점을 정차면 법선에 투영한다.
  const yaw = plane[2] - pose.headingRadians;
  const forward = Math.cos(yaw) * Math.cos(pitch);
  const right = Math.sin(yaw);
  const up = -Math.cos(yaw) * Math.sin(pitch);
  let reach = -Infinity;
  for (const [x, y, z] of vertices) reach = Math.max(reach, right * x + forward * y + up * z);
  return relativeToPlane(pose.coordinate, plane).along + direction * reach;
}

const cache = new WeakMap<SubwayRouteSampler, Map<string, PlatformBerth | undefined>>();

export function getPlatformBerth(
  path: string, nominal: number, cars: number, stock: Stock, sampler: SubwayRouteSampler,
): PlatformBerth | undefined {
  const key = nominal.toFixed(2);
  const entry = data.paths[path]?.[key];
  if (!entry) return;
  let resolved = cache.get(sampler);
  if (!resolved) {
    resolved = new Map();
    cache.set(sampler, resolved);
  }
  const id = `${path}:${key}:${stock}:${cars}`;
  if (resolved.has(id)) return resolved.get(id);
  const span = entry.length === 3 ? schematicSpan(sampler, entry) : entry;
  let berth: PlatformBerth | undefined;
  if (span) {
    const [start, end, source, rear, front] = span;
    const vertices = stock === "line-2-main" ? getLine2CabVertices() : data.cabEnvelopes[stock];
    const overhang = vertices.reduce((max, p) => Math.max(max, p[1]), 0);
    const leadCenter = atPlane(end - overhang, d => cabOffset(sampler, d, front, vertices));
    if (leadCenter !== undefined) {
      const lastCenter = leadCenter - (cars - 1) * SUBWAY_TRAIN_CAR_SPACING_METERS;
      const rearClearanceMeters = cabOffset(sampler, lastCenter, rear, vertices, true);
      berth = { source, start, end, leadCenter, rearClearanceMeters, fits: rearClearanceMeters >= -.001 };
    }
  }
  resolved.set(id, berth);
  return berth;
}
