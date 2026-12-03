import { elevatedTracksFor } from "./elevated-platform-tracks";
import { TRACK_BED_DEPTH } from "./station-rail-surface";
import { SEOUL_SUBWAY_OSM_NETWORK, type SubwayCoordinate } from "./osm-subway-network";
import { createElevatedSubwayRoute } from "./subway-elevation";
import { stationMapLevel } from "./station-map-level";
import { trackRanges } from "./track-position";
import { STATION_DETAIL_ZOOM, type MapBounds } from "./station-map-geometry";

type Point = SubwayCoordinate;
type Loop = NonNullable<ReturnType<typeof createElevatedSubwayRoute>>;
export interface ViaductSection {
  edge: Point[];
  top: number;
  joint: boolean;
  pier: boolean;
}
export interface ViaductSpan {
  sections: ViaductSection[];
  bounds: MapBounds;
}

// 두 순환 운행선의 bridge=viaduct 원본. 성수지선과 강변 남쪽 잠실철교는 이 구간에 속하지 않는다.
// https://www.openstreetmap.org/way/625534094 · https://www.openstreetmap.org/way/625534097
const stationIds = ["osm-node-5864568510", "osm-node-5933687362", "osm-node-5933687293", "osm-node-5933687059"];
const corridor: MapBounds = [127.057, 37.5358, 127.0944, 37.5446];
const halfBed = 2.52; // 기존 역사 접근 상판의 단선 반폭
const north = 111320;
const east = north * Math.cos(37.54 * Math.PI / 180);

// OSM 지상 도로 외곽을 차로 수로 근사해 횡단로·차로와 간섭하지 않는 구간만 골랐다.
// 교각 위치·간격과 상판 단면은 표시용이다. 역사 기준고는 서울교통공사 역사심도정보를 따른다.
// https://www.data.go.kr/data/15071319/fileData.do
const supportWindows = [
  [127.0576, 127.0589], [127.0591, 127.0601], [127.06055, 127.06175], [127.062, 127.06365],
  [127.07275, 127.0742], [127.0747, 127.0756],
  [127.08927, 127.08934], [127.09108, 127.09118], [127.09143, 127.09253],
  [127.09288, 127.09298], [127.09342, 127.09349],
];

function betweenEnds(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function overlap(a: MapBounds, b: MapBounds) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/** 합쳐진 두 접근 상판의 바깥 끝에는 단차가 있다. 잘린 모서리와 그 사이 짧은 변까지 그대로 잇는다. */
function approachEnd(id: string, loop: Loop, sign: number) {
  const aprons = elevatedTracksFor(id)!.approaches.map(([ring]) => ring.slice(0, -1) as Point[]);
  // 이 동쪽 세 구간에서 내선 누적거리는 성수에서 강변 쪽으로 증가한다.
  const ends = aprons.map(ring => ({ ring, ...loop.project(ring[0]) }))
    .sort((a, b) => sign * (b.distanceMeters - a.distanceMeters));
  const { ring, headingRadians: heading } = ends[0];
  function components(a: Point, b: Point) {
    const dx = (b[0] - a[0]) * east, dy = (b[1] - a[1]) * north;
    return [sign * (dx * Math.sin(heading) + dy * Math.cos(heading)), dx * Math.cos(heading) - dy * Math.sin(heading)];
  }
  const along = ring.map(p => components(ring[0], p)[0]);
  const rear = Math.min(...along), front = Math.max(...along);
  const cut = along.indexOf(rear);
  const ordered = [...ring.slice(cut), ...ring.slice(0, cut + 1)];
  let first = -1, last = -1;
  for (let i = 0; i < ordered.length - 1; i++) {
    const a = ordered[i], b = ordered[i + 1];
    const [length, width] = components(a, b);
    if (components(ring[0], a)[0] < (rear + front) / 2 || Math.abs(width) < Math.max(.2, 2 * Math.abs(length))) continue;
    if (first < 0) first = i;
    last = i + 1;
  }
  if (first < 0) throw new Error("고가 접근 상판의 단부를 찾지 못했습니다: " + id);
  const edge = ordered.slice(first, last + 1);
  return components(edge[0], edge.at(-1)!)[1] < 0 ? edge.reverse() : edge;
}

function outside(point: Point, heading: number, offset: number): Point {
  return [point[0] + Math.cos(heading) * offset / east, point[1] - Math.sin(heading) * offset / north];
}

function linkSections(from: string, to: string, inner: Loop, outer: Loop) {
  const start = approachEnd(from, inner, 1), end = approachEnd(to, inner, -1);
  const center = (edge: Point[]) => betweenEnds(edge[0], edge.at(-1)!, .5);
  const begin = center(start), finish = center(end);
  const interval = (loop: Loop) => [loop.project(begin).distanceMeters, loop.project(finish).distanceMeters];
  const [i0, i1] = interval(inner), [o0, o1] = interval(outer);
  const count = Math.ceil((i1 - i0) / 8);
  const sections: ViaductSection[] = [];
  for (let i = 0; i <= count; i++) {
    if (i === 0 || i === count) {
      const atStart = i === 0;
      sections.push({ edge: atStart ? start : end, top: stationMapLevel(atStart ? from : to).rail - TRACK_BED_DEPTH, joint: true, pier: false });
      continue;
    }
    const innerDistance = i0 + (i1 - i0) * i / count, outerDistance = o0 + (o1 - o0) * i / count;
    const a = inner.sample(innerDistance), b = outer.sample(outerDistance);
    // 내선은 이 구간에서 진행 방향 오른쪽에 있다. 상판 하나가 두 선로 전체를 받친다.
    const left = outside(b.coordinate, b.headingRadians, halfBed);
    const right = outside(a.coordinate, a.headingRadians, halfBed);
    const lng = (left[0] + right[0]) / 2;
    const pier = i % 5 === 0 && i >= 4 && count - i >= 4 && supportWindows.some(([w, e]) => w <= lng && lng <= e);
    sections.push({ edge: [left, right], top: Math.min(inner.elevationAt(innerDistance), outer.elevationAt(outerDistance)) - .12, joint: false, pier });
  }
  return sections;
}

function buildSpans() {
  function loop(direction: "inner-loop" | "outer-loop") {
    const route = SEOUL_SUBWAY_OSM_NETWORK.serviceRoutes.find(r => r.lineNumber === 2 && r.direction === direction)!;
    return createElevatedSubwayRoute(2, route.path, true, trackRanges.service[route.id])!;
  }
  const inner = loop("inner-loop"), outer = loop("outer-loop");
  const spans: ViaductSpan[] = [];
  for (let i = 1; i < stationIds.length; i++) {
    const rows = linkSections(stationIds[i - 1], stationIds[i], inner, outer);
    for (let start = 0; start < rows.length - 1; start += 16) {
      const sections = rows.slice(start, start + 17);
      const bounds: MapBounds = [Infinity, Infinity, -Infinity, -Infinity];
      for (const row of sections) for (const [x, y] of row.edge) {
        bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y);
        bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y);
      }
      spans.push({ sections, bounds });
    }
  }
  return spans;
}

let spans: ViaductSpan[] | undefined;
const none: ViaductSpan[] = [];
export function visibleViaductSpans(bounds: MapBounds, zoom: number) {
  if (zoom < STATION_DETAIL_ZOOM || !overlap(corridor, bounds)) return none;
  spans ??= buildSpans();
  return spans.filter(span => overlap(span.bounds, bounds));
}
