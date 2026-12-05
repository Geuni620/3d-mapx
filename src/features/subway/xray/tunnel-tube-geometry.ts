import { MercatorCoordinate } from "maplibre-gl";
import { Box3, BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from "three";
import { SEOUL_CENTER } from "../../../app/map-config";
import type { SubwayCoordinate } from "../osm-subway-network";
import type { SubwayLineNumber } from "../subway-constants";
import type { ElevatedSubwayCoordinate } from "../subway-elevation";
import type { TrackPosition } from "../track-position";

const origin = MercatorCoordinate.fromLngLat([SEOUL_CENTER.longitude, SEOUL_CENTER.latitude]);
const unit = origin.meterInMercatorCoordinateUnits();
export const tunnelToMercator = new Matrix4().makeScale(unit, unit, unit).setPosition(origin.x, origin.y, 0);

// 차량의 폭과 지붕 여유를 보이는 표현용 단면이다. 실제 터널의 측량 단면은 제공되지 않는다.
const AXIS_ABOVE_RAIL = 1.9;
const RADIUS = 3.4;
const SIDES = 16;
const BATCH_LENGTH = 480;
export const PORTAL_FADE_METERS = 8;

interface TrackSpan {
  lineNumber: SubwayLineNumber;
  position: TrackPosition;
  path: SubwayCoordinate[];
  elevatedPath: ElevatedSubwayCoordinate[];
}

interface Ring {
  center: Vector3;
  radius: number;
  along: number;
}

export interface TunnelBatch {
  line: SubwayLineNumber;
  rings: Ring[];
  start: number;
  end: number;
  fadeStart: boolean;
  fadeEnd: boolean;
  bounds: Box3;
}

export function indexTunnelBatches(spans: TrackSpan[]) {
  // 별도 OSM 선형으로 넘어가는 경계도 같은 호선의 끝 좌표로 연결한다.
  const portals = new Set<string>();
  const endpoint = (line: SubwayLineNumber, point: SubwayCoordinate) => line + "/" + point.join(",");
  for (const span of spans) {
    if (span.position === "surface" || span.position === "open") {
      portals.add(endpoint(span.lineNumber, span.path[0]));
      portals.add(endpoint(span.lineNumber, span.path[span.path.length - 1]));
    }
  }
  const batches: TunnelBatch[] = [];
  for (const span of spans) {
    if (span.position !== "underground") continue;
    const rings: Ring[] = [];
    for (const [lng, lat, rail] of span.elevatedPath) {
      const m = MercatorCoordinate.fromLngLat([lng, lat], rail + AXIS_ABOVE_RAIL);
      const center = new Vector3((m.x - origin.x) / unit, (m.y - origin.y) / unit, m.z / unit);
      const scale = m.meterInMercatorCoordinateUnits() / unit;
      const last = rings.at(-1);
      const step = last ? center.distanceTo(last.center) / scale : 0;
      if (last && step < 0.001) continue;
      rings.push({ center, radius: RADIUS * scale, along: (last?.along ?? 0) + step });
    }
    if (rings.length < 2) continue;
    const fadeStart = portals.has(endpoint(span.lineNumber, span.path[0]));
    const fadeEnd = portals.has(endpoint(span.lineNumber, span.path[span.path.length - 1]));
    let start = 0;
    let bounds = new Box3().expandByPoint(rings[0].center);
    let radius = rings[0].radius;
    for (let end = 1; end < rings.length; end++) {
      const ring = rings[end];
      bounds.expandByPoint(ring.center);
      radius = Math.max(radius, ring.radius);
      if (end < rings.length - 1 && ring.along - rings[start].along < BATCH_LENGTH) continue;
      batches.push({ line: span.lineNumber, rings, start, end, fadeStart, fadeEnd, bounds: bounds.expandByScalar(radius) });
      start = end;
      bounds = new Box3().expandByPoint(ring.center);
      radius = ring.radius;
    }
  }
  return batches;
}

export function createTunnelGeometry({ rings, start, end, fadeStart, fadeEnd }: TunnelBatch) {
  const positions: number[] = [], normals: number[] = [], distances: number[] = [], indices: number[] = [];
  const side = new Vector3(), up = new Vector3(), normal = new Vector3();
  const incoming = new Vector3(), outgoing = new Vector3();
  const length = rings[rings.length - 1].along;
  for (let i = start; i <= end; i++) {
    const { center, radius, along } = rings[i];
    // 배치 경계에서도 양쪽 원본 접선을 써서 같은 단면을 공유한다.
    incoming.subVectors(center, rings[Math.max(0, i - 1)].center).normalize();
    outgoing.subVectors(rings[Math.min(rings.length - 1, i + 1)].center, center).normalize();
    const tangent = incoming.add(outgoing).normalize();
    side.set(-tangent.y, tangent.x, 0).normalize();
    up.crossVectors(tangent, side);
    for (let j = 0; j < SIDES; j++) {
      const angle = 2 * Math.PI * j / SIDES;
      normal.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
      positions.push(center.x + radius * normal.x, center.y + radius * normal.y, center.z + radius * normal.z);
      normals.push(normal.x, normal.y, normal.z);
      distances.push(fadeStart ? along : PORTAL_FADE_METERS, fadeEnd ? length - along : PORTAL_FADE_METERS, along);
      if (i === end) continue;
      const a = (i - start) * SIDES + j, b = (i - start) * SIDES + (j + 1) % SIDES;
      indices.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("trackDistance", new Float32BufferAttribute(distances, 3));
  geometry.setIndex(indices);
  return geometry;
}
