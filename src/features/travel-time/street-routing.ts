import { MinHeap } from "./min-heap";
import type { StreetMode } from "./street-data";
import type { Coordinate } from "./travel-time-data";

export type Bounds = [number, number, number, number];

export function streetBounds(from: Coordinate, to: Coordinate, margin: number): Bounds {
  return [Math.min(from[0], to[0]) - margin, Math.min(from[1], to[1]) - margin,
    Math.max(from[0], to[0]) + margin, Math.max(from[1], to[1]) + margin];
}

// 노드를 교차점 ID로 연결한다. 같은 좌표의 고가도로와 지상 도로는 별도로 유지한다.
export function streetPath(tiles: DataView[], bounds: Bounds, from: Coordinate, to: Coordinate, mode: StreetMode): Coordinate[] | null {
  const forward = mode === "walk" ? 1 : mode === "car" ? 2 : 8;
  const reverse = mode === "walk" ? 1 : forward * 2;
  const [west, south, east, north] = bounds.map(value => value * 100000);
  const xScale = Math.cos((from[1] + to[1]) * Math.PI / 360) * 1.112;
  const distance = (dx: number, dy: number) => Math.hypot(dx * xScale, dy * 1.112);
  const carWeights = [1, 1.4, 1.8, 2.6];
  // 타일에서 경로 주변의 도로만 남긴 뒤 연속 배열에 넣어 장거리 조회의 메모리를 제한한다.
  const segments: { tile: DataView; offsets: number[] }[] = [];
  let edgeCount = 0;
  for (const tile of tiles) {
    const offsets: number[] = [];
    for (let i = 0; i + 25 <= tile.byteLength; i += 25) {
      if (!(tile.getUint8(i + 24) & (forward | reverse))) continue;
      const ax = tile.getInt32(i + 4, true), ay = tile.getInt32(i + 8, true);
      const bx = tile.getInt32(i + 16, true), by = tile.getInt32(i + 20, true);
      if (Math.max(ax, bx) < west || Math.max(ay, by) < south || Math.min(ax, bx) > east || Math.min(ay, by) > north) continue;
      offsets.push(i);
    }
    segments.push({ tile, offsets });
    edgeCount += offsets.length;
  }
  if (!edgeCount) return null;
  const limit = edgeCount * 2, ids = new Map<number, number>();
  const x = new Int32Array(limit), y = new Int32Array(limit), head = new Int32Array(limit).fill(-1);
  const dest = new Int32Array(limit), next = new Int32Array(limit), weights = new Float32Array(limit);
  let edge = 0;
  function node(id: number, lon: number, lat: number) {
    const known = ids.get(id);
    if (known !== undefined) return known;
    const index = ids.size;
    ids.set(id, index);
    x[index] = lon;
    y[index] = lat;
    return index;
  }
  function connect(a: number, b: number, cost: number) {
    dest[edge] = b;
    weights[edge] = cost;
    next[edge] = head[a];
    head[a] = edge++;
  }
  for (const { tile, offsets } of segments) {
    for (const i of offsets) {
      const flags = tile.getUint8(i + 24);
      const a = node(tile.getInt32(i, true), tile.getInt32(i + 4, true), tile.getInt32(i + 8, true));
      const b = node(tile.getInt32(i + 12, true), tile.getInt32(i + 16, true), tile.getInt32(i + 20, true));
      const length = distance(x[a] - x[b], y[a] - y[b]);
      const cost = mode === "car" ? length * carWeights[flags >> 5] : length;
      if (flags & forward) connect(a, b, cost);
      if (flags & reverse) connect(b, a, cost);
    }
  }
  const count = ids.size;
  ids.clear();
  const offset = (i: number, point: Coordinate) => distance(x[i] - point[0] * 100000, y[i] - point[1] * 100000);
  function nearby(point: Coordinate) {
    const matches: { id: number; meters: number }[] = [];
    for (let i = 0; i < count; i++) {
      const meters = offset(i, point);
      if (meters <= 180) matches.push({ id: i, meters });
    }
    matches.sort((a, b) => a.meters - b.meters);
    return matches.filter(p => p.meters <= matches[0].meters + 22).slice(0, 6);
  }
  const starts = nearby(from), ends = nearby(to);
  if (!starts.length || !ends.length) return null;
  const goals = new Map(ends.map(p => [p.id, p.meters]));
  const queue = new MinHeap<{ id: number; cost: number; traveled: number }>();
  const costs = new Float64Array(count).fill(Infinity);
  const previous = new Int32Array(count).fill(-1);
  for (const start of starts) {
    costs[start.id] = start.meters;
    queue.push({ id: start.id, cost: start.meters + offset(start.id, to), traveled: start.meters });
  }
  let best = Infinity, last = -1;
  while (queue.size) {
    const item = queue.pop();
    if (item.cost >= best) break;
    if (item.traveled !== costs[item.id]) continue;
    const final = goals.get(item.id);
    if (final !== undefined && item.traveled + final < best) {
      best = item.traveled + final;
      last = item.id;
    }
    for (let i = head[item.id]; i !== -1; i = next[i]) {
      const id = dest[i], traveled = item.traveled + weights[i];
      if (traveled >= costs[id]) continue;
      costs[id] = traveled;
      previous[id] = item.id;
      queue.push({ id, traveled, cost: traveled + offset(id, to) });
    }
  }
  if (last === -1) return null;
  const path: Coordinate[] = [];
  while (last !== -1) {
    path.push([x[last] / 100000, y[last] / 100000]);
    last = previous[last];
  }
  return path.reverse();
}
