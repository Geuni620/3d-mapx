import { motionMeter, motionOrigin, type BusPose } from "../travel-time/bus-motion";
import { LANE_OVERLAP, LANE_TILE_ZOOM, stretchCovers, stretchPoint, type LanePose, type LaneSource, type LaneTile } from "./bus-lane-codec";
import type { BusLaneRequest, BusLaneResult } from "./bus-lane-worker";
import { groundTilesUrl } from "./ground-cells";

// 바닥을 실제 차도로 그린 동안 버스를 차로 위로 옮긴다. 기관이 준 노선 모양은 길 가운데나 보도 쪽으로 몇 m씩 어긋나 있어
// 그대로 두면 버스가 보도나 중앙선 위를 달린다. 노선마다 차로를 따라가는 선을 미리 만들어 둔 자료(scripts/generate-bus-lanes.mjs)를
// 조각으로 받아, 버스가 노선을 따라온 거리로 그 선 위의 자리를 찾는다. 조각이 아직 없는 곳의 버스는 받은 자리 그대로 둔다.

/** 들고 있는 조각의 상한. 도심의 조각 하나가 풀면 1MB 안팎이다. */
const KEPT = 32;
/** 조각이 도착한 뒤 버스를 차로로 옮기는 시간(ms). 한 번에 옮기면 버스가 튄다. */
const EASE_MS = 420;
/** 차로 위 자리가 받은 자리에서 이보다(m) 멀면 쓰지 않는다. 맞춘 선이 받은 모양에서 이만큼 벗어나는 일은 없다. */
const FARTHEST = 80;
const SCALE = 2 ** LANE_TILE_ZOOM;
/** 조각 한 변에 대한 LANE_OVERLAP의 비. 경계에서 이 안쪽에 있는 버스는 이웃 조각의 선도 탈 수 있다. */
const EDGE = LANE_OVERLAP * motionMeter * SCALE;

interface Held {
  /** 그 칸을 지나는 노선이 없으면 null, 아직 받는 중이면 undefined. */
  lanes?: LaneTile | null;
  /** 노선 번호 → 그 노선의 토막 번호들. */
  stretches: Map<number, number[]>;
  readyAt: number;
}

const tiles = new Map<number, Held>(), listeners = new Set<() => void>(), spot: LanePose = { x: 0, y: 0, dx: 0, dy: 0, pass: 0 };
let worker: Worker | undefined, base = "", source: LaneSource | undefined, settlingUntil = 0;
/** 개발 중 점검용 집계. 켜 둔 동안 본 버스 수와 그 가운데 차로로 옮긴 수를 센다. */
let audit: { buses: number; settled: number } | undefined;
let found: Held | undefined, foundStretch = 0, foundAge = 0;

function arrived({ x, y, lanes, error }: BusLaneResult) {
  const tile = tiles.get(x * 65536 + y);
  if (error) console.error("ground-bus-lanes", error);
  if (!tile) return;
  tile.lanes = lanes; tile.readyAt = performance.now();
  if (lanes) {
    lanes.patterns.forEach((pattern, k) => {
      const list = tile.stretches.get(pattern);
      if (list) list.push(k); else tile.stretches.set(pattern, [k]);
    });
    settlingUntil = tile.readyAt + EASE_MS;
  }
  for (const listener of listeners) listener();
}

function tileAt(x: number, y: number) {
  const key = x * 65536 + y;
  let tile = tiles.get(key);
  if (tile) {
    // 최근에 쓴 조각을 뒤로 보낸다. 앞에서부터 버린다.
    if (tile.lanes !== undefined) { tiles.delete(key); tiles.set(key, tile); }
    return tile;
  }
  tile = { stretches: new Map(), readyAt: 0 };
  tiles.set(key, tile);
  if (!worker) {
    worker = new Worker(new URL("./bus-lane-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<BusLaneResult>) => arrived(event.data);
    base = `${groundTilesUrl()}bus-lanes/`;
  }
  const request: BusLaneRequest = { x, y, base, source: source!, originX: motionOrigin.x, originY: motionOrigin.y, meter: motionMeter };
  worker.postMessage(request);
  if (tiles.size > KEPT) {
    for (const [old, held] of tiles) { if (held.lanes !== undefined) { tiles.delete(old); break; } }
  }
  return tile;
}

/** 조각 (x, y)에 이 노선의 이 거리를 덮는 토막이 있으면 후보로 삼는다. 오래 들고 있던 조각을 먼저 쓴다. */
function consider(x: number, y: number, pattern: number, distance: number, now: number) {
  const tile = tileAt(x, y), list = tile.lanes ? tile.stretches.get(pattern) : undefined;
  if (!tile.lanes || !list) return;
  const age = Math.min(1, (now - tile.readyAt) / EASE_MS);
  if (found && age <= foundAge) return;
  for (const k of list) {
    if (stretchCovers(tile.lanes, k, distance)) { found = tile; foundStretch = k; foundAge = age; return; }
  }
}

/** 버스 레이어가 쓰는 노선 모양의 신원을 알린다. 차로 자료가 같은 모양으로 만들어진 것인지 견주는 데 쓴다. 모르면 버스를 옮기지 않는다. */
export function setBusLaneSource(next: LaneSource | undefined) {
  if (source && next && (source.network !== next.network || source.shapes !== next.shapes || source.vertices !== next.vertices)) {
    // 버스망을 바꿔 읽었다. 워커가 이미 견준 결과와 들고 있던 조각을 버린다.
    worker?.terminate(); worker = undefined; tiles.clear();
  }
  source = next;
}

/**
 * 노선 pattern을 distance(m)만큼 따라와 pose에 있는 버스를 차로 위로 옮긴다. 좌표는 버스 레이어의 좌표(bus-motion.ts)다.
 * strength(0~1)는 옮기는 정도다. 옮겼으면 out에 새 자리와 방향, 그 자리에서 앞지르기를 시작해도 되는 쪽을 적고 true를 돌려준다.
 * 그 자리의 차로 자료가 아직 없거나 그 노선의 선이 없으면 false다.
 */
export function settleOnBusLane(pattern: number, distance: number, pose: BusPose, strength: number, out: LanePose) {
  if (!source) return false;
  if (audit) audit.buses++;
  const fx = (motionOrigin.x + pose.x * motionMeter) * SCALE, fy = (motionOrigin.y + pose.y * motionMeter) * SCALE;
  const x = Math.floor(fx), y = Math.floor(fy), now = performance.now();
  // 경계 근처에서는 이웃 조각도 본다. 버스가 넘어갈 조각을 미리 받아 두고, 새 조각이 도착하기 전에는 지나온 조각의 선을 그대로 탄다.
  const side = fx - x < EDGE ? -1 : fx - x > 1 - EDGE ? 1 : 0, lift = fy - y < EDGE ? -1 : fy - y > 1 - EDGE ? 1 : 0;
  found = undefined; foundAge = -1;
  consider(x, y, pattern, distance, now);
  if (side) consider(x + side, y, pattern, distance, now);
  if (lift) consider(x, y + lift, pattern, distance, now);
  if (side && lift) consider(x + side, y + lift, pattern, distance, now);
  const tile = found as Held | undefined;
  if (!tile?.lanes || !stretchPoint(tile.lanes, foundStretch, distance, spot)) return false;
  if (Math.abs(spot.x - pose.x) > FARTHEST || Math.abs(spot.y - pose.y) > FARTHEST) return false;
  // 갓 도착한 조각은 서서히 먹인다.
  const weight = strength * foundAge * foundAge * (3 - 2 * foundAge), length = Math.hypot(pose.dx, pose.dy) || 1;
  out.x = pose.x + (spot.x - pose.x) * weight; out.y = pose.y + (spot.y - pose.y) * weight;
  out.dx = pose.dx / length + (spot.dx - pose.dx / length) * weight; out.dy = pose.dy / length + (spot.dy - pose.dy / length) * weight;
  out.pass = spot.pass;
  if (audit) audit.settled++;
  return true;
}

/** 조각이 막 도착해 버스가 차로로 옮겨 가는 중인지. 그동안은 멈춘 화면도 계속 그려야 한다. */
export function busLanesSettling() {
  return performance.now() < settlingUntil;
}

/** 조각이 도착할 때마다 부른다. 멈춘 화면을 다시 그리는 데 쓴다. */
export function onBusLanes(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 개발 중 점검용. 집계를 켜거나 끄고, 그때까지 센 값을 돌려준다. */
export function auditBusLanes(on: boolean) {
  const counted = audit;
  audit = on ? { buses: 0, settled: 0 } : undefined;
  return counted;
}
