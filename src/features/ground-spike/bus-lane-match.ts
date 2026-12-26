// 버스 노선 모양을 도로의 차로에 맞춘다. 기관이 준 노선 모양은 길 가운데나 보도 쪽으로 몇 m씩 어긋나 있어, 바닥을 실제 차도와 보도로 그린
// 화면에서는 그대로 두면 버스가 보도나 중앙선 위를 달린다. 노선 하나를 처음부터 끝까지 놓고 어느 길을 지나는지 먼저 정한 뒤
// (자리마다 따로 고르면 나란한 길 사이를 오간다), 그 길의 버스가 탈 차로를 따라 새 선을 만든다.
// 스크립트(scripts/generate-bus-lanes.mjs)가 Node에서 이 파일을 그대로 불러 쓰므로 다른 모듈을 들이지 않는다.
// 좌표는 평면 m다. 동쪽이 +x, 남쪽이 +y.

export interface MatchWay {
  /** 길을 따라가는 점 [x0, y0, x1, y1, …]. */
  points: ArrayLike<number>;
  /** 점마다의 고유 번호. 같은 번호를 가진 길끼리는 그 점에서 이어진다. */
  nodes: ArrayLike<number>;
  /** 그린 방향으로 가는 버스가 탈 차로의 가로 자리(m, 그린 방향의 오른쪽이 +). 그 방향으로 못 가는 길이면 NaN. */
  forward: number;
  /** 거꾸로 가는 버스가 탈 차로의 가로 자리. 부호 기준은 forward와 같다. */
  backward: number;
  /** 가운데 버스 차로를 달리는 구간에서 탈 차로의 가로 자리. 길가 차로만 있는 길은 forward·backward와 같다. */
  forwardInner: number; backwardInner: number;
  /** 앞 버스를 앞지를 때 넘어갈 수 있는 같은 방향 옆 차로의 수. 양수면 가는 방향의 왼쪽, 음수면 오른쪽이다. 차례는 위의 네 자리와 같다. */
  forwardPass: number; backwardPass: number; forwardInnerPass: number; backwardInnerPass: number;
  /** 차도의 반폭(m). */
  half: number;
  /** 이 길의 모퉁이에서 보도를 둥글린 반경(m). 둥글리지 않으면 0. */
  fillet: number;
  /** 노선 모양이 두 길 사이에 있을 때 이 길을 고르게 하는 덤(m). 큰길에 준다. */
  bonus: number;
  /** 가운데 버스 차로(따로 그려진 버스 전용 길). 이 길을 지나는 노선은 가까운 다음 토막까지 가운데 차로를 달린다. */
  median: boolean;
}

export interface RoadIndex {
  ax: Float64Array; ay: Float64Array; ux: Float32Array; uy: Float32Array; length: Float32Array;
  /** 선분 시작까지 길을 따라온 거리(m)와 그 선분이 속한 길. */
  from: Float32Array; way: Uint32Array;
  forward: Float32Array; backward: Float32Array; forwardInner: Float32Array; backwardInner: Float32Array; half: Float32Array; fillet: Float32Array; bonus: Float32Array;
  forwardPass: Int8Array; backwardPass: Int8Array; forwardInnerPass: Int8Array; backwardInnerPass: Int8Array;
  median: Uint8Array;
  /** 길 w와 이어진 길은 joined[joinStarts[w]]부터 joined[joinStarts[w + 1] - 1]까지다(오름차순). */
  joinStarts: Uint32Array; joined: Uint32Array;
  /** 격자 칸 k에 걸친 선분은 ids[starts[k]]부터 ids[starts[k + 1] - 1]까지다. */
  starts: Uint32Array; ids: Uint32Array;
  west: number; north: number; columns: number; rows: number;
}

/** 표본 간격(m). */
const STEP = 3;
/** 버스가 가는 방향은 앞뒤로 이 거리(m)만큼 떨어진 두 자리를 이은 선으로 잰다. 노선 모양의 잔떨림과 모퉁이의 꺾임이 그 사이에 퍼진다. */
const CHORD = 12;
/** 차도 가장자리에서 이 거리(m) 안에 노선 모양이 지나는 길만 후보로 본다. */
const REACH = 30;
/** 선분 끝을 이 거리(m)까지 지난 자리도 그 선분의 후보로 본다. */
const PAST = 10;
/** 진행 방향과 이 각(55°)보다 벌어진 길은 보지 않는다. */
const ALIGN = 0.5736;
/** 방향이 어긋난 만큼의 벌점. 1 - cos에 곱한다(20°면 1.5m, 45°면 7m 떨어진 것과 같다). */
const ANGLE_COST = 25;
/** 어느 길에도 맞추지 않고 받은 모양 그대로 두는 값. 차고지나 자료에 없는 길을 지날 때 쓴다. */
const OFF_COST = 22;
/** 길을 바꾸는 값: 이어진 길로, 이어지지 않은 길로, 길 밖으로(또는 길 밖에서), 같은 길에서 되돌아갈 때. */
const SWITCH_JOINED = 1.5, SWITCH_APART = 14, SWITCH_OFF = 8, SWITCH_BACK = 8;
/** 가운데 버스 차로 토막 사이가 노선을 따라 이 거리(m) 안이고 그 사이를 큰길로만 지나면 가운데 차로를 달리는 것으로 본다. */
const MEDIAN_GAP = 500;
/** 가운데 차로 구간의 앞뒤에서 이 거리(m)에 걸쳐 길가 차로와 가운데 차로 사이를 옮겨 간다. */
const MEDIAN_RAMP = 60;
/** 자리마다 남기는 후보 수. */
const KEPT = 6;
/** 차로로 옮긴 자리를 앞뒤 이 표본 수만큼 세모꼴로 평균한다(±12m). 길이 바뀌는 곳의 건너뜀이 완만한 곡선이 된다. */
const SMOOTH = 4;
/** 표본 간격의 이 배보다 멀리 뛰거나 이 각(cos 35°)보다 크게 꺾이는 곳은 이웃 점과 더 편다. 최대 EASE_PASSES번. */
const FAST = 1.35, TIGHT = 0.819, EASE_PASSES = 80;
/** 노선을 따라 SPUR(m) 안에서 제자리(NEARBY m 안)로 돌아오는 구간은 나갔다 오지 않고 그 자리에서 기다리는 것으로 본다. */
const SPUR = 45, NEARBY = 5;
/**
 * 꺾이는 곳은 두 차로 선에 닿는 원호로 잇는다. 반경은 안쪽 모퉁이에 버스 옆구리가 닿지 않는 가장 큰 값으로 잡되 TURN_TIGHT(m)보다 작게 두지 않고,
 * 우회전은 TURN_RIGHT, 좌회전은 TURN_LEFT(m)를 넘기지 않는다. 큰길의 모퉁이는 보도가 둥글려 있어(fillet) 넉넉히 돌고, 골목 모퉁이에서는 차로가 만나는 점 가까이에서 꺾는다.
 */
const TURN_TIGHT = 1.5, TURN_RIGHT = 7, TURN_LEFT = 12;
/** 원호가 차로 선에 닿는 점을 두 선이 만나는 점에서 이보다(m) 멀리 두지 않는다. */
const TURN_REACH = 12;
/** 길을 바꾼 자리가 두 차로 선이 만나는 점에서 이보다(m) 멀면 건드리지 않는다. 노선 모양이 길에서 떨어진 만큼 그 점을 지나치거나 못 미친 자리에서 길이 바뀐다. */
const TURN_NEAR = 36;
/** 모퉁이와 띄울 버스 반폭과 여유(m). */
const TURN_BODY = 1.4;
/** 꺾임으로 보는 범위(sin 30° 이상), 원호를 놓으려고 앞뒤로 훑는 표본 수, 차로 선에서 벗어나도 되는 거리(m). */
const TURN_SINE = 0.5, TURN_SCAN = 28, TURN_DRIFT = 1.5;
/** 꺾이는 자리에서 길에 맞추지 못한 표본이 이 수까지 끼어 있어도 앞뒤 차로를 잇는다. */
const TURN_GAP = 3;
/** 원호로 이은 구간이 받은 거리의 이 배보다 길면 앞뒤 곧은 구간을 더 끌어들여 나눈다. */
const TURN_PACE = 1.15;
/** 점을 덜어낼 때 허용하는 어긋남(m). */
const TOLERANCE = 0.2;
/** 앞지르기를 시작해도 되는 자리는 거기서 이 거리(m) 앞까지 같은 쪽 옆 차로가 이어진 곳이다. 앞지르는 동안 차로가 없어지지 않게 한다. */
const PASS_AHEAD = 120;
const GRID = 40;

export function buildRoadIndex(ways: MatchWay[]): RoadIndex {
  let count = 0, west = Infinity, north = Infinity, east = -Infinity, south = -Infinity;
  for (const way of ways) {
    count += Math.max(0, way.points.length / 2 - 1);
    for (let i = 0; i < way.points.length; i += 2) {
      const x = way.points[i], y = way.points[i + 1];
      if (x < west) west = x;
      if (x > east) east = x;
      if (y < north) north = y;
      if (y > south) south = y;
    }
  }
  if (!ways.length) { west = north = 0; east = south = 0; }
  const margin = REACH + 40;
  west -= margin; north -= margin;
  const columns = Math.ceil((east + margin - west) / GRID), rows = Math.ceil((south + margin - north) / GRID);
  const index: RoadIndex = {
    ax: new Float64Array(count), ay: new Float64Array(count), ux: new Float32Array(count), uy: new Float32Array(count), length: new Float32Array(count),
    from: new Float32Array(count), way: new Uint32Array(count),
    forward: new Float32Array(ways.length), backward: new Float32Array(ways.length), forwardInner: new Float32Array(ways.length), backwardInner: new Float32Array(ways.length),
    half: new Float32Array(ways.length), fillet: new Float32Array(ways.length), bonus: new Float32Array(ways.length), median: new Uint8Array(ways.length),
    forwardPass: new Int8Array(ways.length), backwardPass: new Int8Array(ways.length), forwardInnerPass: new Int8Array(ways.length), backwardInnerPass: new Int8Array(ways.length),
    joinStarts: new Uint32Array(ways.length + 1), joined: new Uint32Array(0),
    starts: new Uint32Array(columns * rows + 1), ids: new Uint32Array(0), west, north, columns, rows,
  };
  let at = 0;
  ways.forEach((way, w) => {
    index.forward[w] = way.forward; index.backward[w] = way.backward; index.forwardInner[w] = way.forwardInner; index.backwardInner[w] = way.backwardInner;
    index.half[w] = way.half; index.fillet[w] = way.fillet; index.bonus[w] = way.bonus; index.median[w] = Number(way.median);
    index.forwardPass[w] = way.forwardPass; index.backwardPass[w] = way.backwardPass; index.forwardInnerPass[w] = way.forwardInnerPass; index.backwardInnerPass[w] = way.backwardInnerPass;
    let run = 0;
    for (let i = 2; i < way.points.length; i += 2) {
      const x0 = way.points[i - 2], y0 = way.points[i - 1], dx = way.points[i] - x0, dy = way.points[i + 1] - y0, length = Math.hypot(dx, dy);
      index.ax[at] = x0; index.ay[at] = y0; index.length[at] = length; index.from[at] = run; index.way[at] = w;
      // 길이가 0인 선분은 방향이 없다. 후보에서 빠지도록 방향을 0으로 둔다.
      index.ux[at] = length > 0 ? dx / length : 0; index.uy[at] = length > 0 ? dy / length : 0;
      run += length; at++;
    }
  });

  // 같은 점을 지나는 길끼리 이어진 것으로 적는다.
  const first = new Map<number, number>(), pairs: number[] = [];
  ways.forEach((way, w) => {
    for (let i = 0; i < way.nodes.length; i++) {
      const node = way.nodes[i], seen = first.get(node);
      if (seen === undefined) first.set(node, w);
      else if (seen !== w) pairs.push(seen, w, w, seen);
    }
  });
  const degree = new Uint32Array(ways.length + 1);
  for (let i = 0; i < pairs.length; i += 2) degree[pairs[i] + 1]++;
  for (let w = 0; w < ways.length; w++) degree[w + 1] += degree[w];
  const joined = new Uint32Array(pairs.length / 2), next = degree.slice(0, ways.length);
  for (let i = 0; i < pairs.length; i += 2) joined[next[pairs[i]]++] = pairs[i + 1];
  for (let w = 0; w < ways.length; w++) joined.subarray(degree[w], degree[w + 1]).sort();
  index.joinStarts = degree; index.joined = joined;

  // 선분이 후보가 될 수 있는 칸마다 적어 둔다. 자리 하나를 볼 때는 그 자리의 칸 하나만 훑는다.
  const visit = (s: number, mark: (cell: number) => void) => {
    const reach = REACH + index.half[index.way[s]], bx = index.ax[s] + index.ux[s] * index.length[s], by = index.ay[s] + index.uy[s] * index.length[s];
    const x0 = Math.max(0, Math.floor((Math.min(index.ax[s], bx) - reach - west) / GRID)), x1 = Math.min(columns - 1, Math.floor((Math.max(index.ax[s], bx) + reach - west) / GRID));
    const y0 = Math.max(0, Math.floor((Math.min(index.ay[s], by) - reach - north) / GRID)), y1 = Math.min(rows - 1, Math.floor((Math.max(index.ay[s], by) + reach - north) / GRID));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) mark(y * columns + x);
  };
  const starts = index.starts;
  for (let s = 0; s < count; s++) visit(s, cell => { starts[cell + 1]++; });
  for (let cell = 0; cell < columns * rows; cell++) starts[cell + 1] += starts[cell];
  const ids = new Uint32Array(starts[columns * rows]), fill = starts.slice(0, columns * rows);
  for (let s = 0; s < count; s++) visit(s, cell => { ids[fill[cell]++] = s; });
  index.ids = ids;
  return index;
}

function linked(index: RoadIndex, a: number, b: number) {
  let low = index.joinStarts[a], high = index.joinStarts[a + 1] - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1, value = index.joined[mid];
    if (value === b) return true;
    if (value < b) low = mid + 1; else high = mid - 1;
  }
  return false;
}

export interface MatchedPath {
  /** 남긴 점마다: 받은 모양을 따라온 거리(받은 along과 같은 단위), 차로로 옮긴 자리, 그 거리에서의 받은 모양 위 자리. */
  stamps: Float64Array; points: Float64Array; raw: Float64Array;
  /** 남긴 점마다: 그 점부터 다음 점까지 앞지르기를 시작해도 되는 쪽. 1이면 왼쪽, -1이면 오른쪽 옆 차로가 넉넉히 이어져 있고, 0이면 없다. */
  pass: Int8Array;
  /** 표본 수와 그 가운데 길에 맞춘 수, 길을 바꾼 횟수. */
  samples: number; matched: number; switches: number;
}

/**
 * 받은 모양(points: [x0, y0, …], along: 점마다 처음부터 온 거리)을 도로의 차로에 맞춘다.
 * keep은 표본 자리의 구역 번호를 돌려준다. 번호가 바뀌는 표본은 덜어내지 않는다(조각 경계에서 선을 나누는 데 쓴다).
 */
export function matchPath(index: RoadIndex, points: ArrayLike<number>, along: ArrayLike<number>, keep?: (x: number, y: number) => number): MatchedPath {
  const vertices = points.length / 2;
  if (vertices < 2) return { stamps: Float64Array.from(along), points: Float64Array.from(points), raw: Float64Array.from(points), pass: new Int8Array(vertices), samples: 0, matched: 0, switches: 0 };
  // 받은 모양을 평면 위 길이로 고르게 다시 찍는다.
  const run = new Float64Array(vertices);
  for (let i = 1; i < vertices; i++) run[i] = run[i - 1] + Math.hypot(points[i * 2] - points[i * 2 - 2], points[i * 2 + 1] - points[i * 2 - 1]);
  const total = run[vertices - 1] || 0, n = Math.max(2, Math.ceil(total / STEP) + 1);
  const sx = new Float64Array(n), sy = new Float64Array(n), stamp = new Float64Array(n);
  for (let i = 0, v = 0; i < n; i++) {
    const at = Math.min(total, i * (total / (n - 1)));
    while (v < vertices - 2 && run[v + 1] < at) v++;
    const span = run[v + 1] - run[v], t = span > 0 ? Math.min(1, Math.max(0, (at - run[v]) / span)) : 0;
    sx[i] = points[v * 2] + (points[v * 2 + 2] - points[v * 2]) * t; sy[i] = points[v * 2 + 1] + (points[v * 2 + 3] - points[v * 2 + 1]) * t;
    stamp[i] = along[v] + (along[v + 1] - along[v]) * t;
  }
  const gap = total / (n - 1) || STEP, reach = Math.max(1, Math.round(CHORD / gap));

  // 받은 모양에는 모퉁이를 지나쳤다 돌아오거나 제자리에서 꼬인 곳이 흔하다. 그대로 맞추면 버스가 몇 m를 나갔다 되돌아오며 제자리에서 돈다.
  // 그런 구간은 나가지 않고 들어선 자리에서 나올 자리까지 천천히 옮겨 가는 것으로 편다. 거리는 그대로 두므로 버스는 그동안 서 있는 셈이다.
  const rawX = sx.slice(), rawY = sy.slice();
  /** 표본마다 방향을 잴 때 넘어가지 않을 범위의 양 끝. 편 구간 안쪽의 표본에는 가까운 쪽 끝 표본의 번호를 음수(-번호 - 1)로 적는다. */
  const low = new Int32Array(n), high = new Int32Array(n).fill(n - 1);
  const span = Math.max(1, Math.round(SPUR / gap)), least = Math.max(2, Math.ceil(3 * NEARBY / gap));
  for (let i = 0, from = 0; i < n; ) {
    let j = -1;
    for (let k = Math.min(n - 1, i + span); k >= i + least; k--) {
      if ((sx[k] - sx[i]) ** 2 + (sy[k] - sy[i]) ** 2 < NEARBY * NEARBY) { j = k; break; }
    }
    if (j < 0) { low[i] = from; i++; continue; }
    for (let k = from; k <= i; k++) high[k] = i;
    low[i] = from;
    for (let k = i + 1; k < j; k++) {
      const t = (k - i) / (j - i);
      sx[k] = sx[i] + (sx[j] - sx[i]) * t; sy[k] = sy[i] + (sy[j] - sy[i]) * t;
      low[k] = high[k] = -(k - i <= j - k ? i : j) - 1;
    }
    from = j; i = j;
  }

  // 자리마다 후보를 모은다. 길 하나(방향별)에서 가장 싼 선분 하나만 남긴다.
  const slots = KEPT + 1, OFF = KEPT;
  const candidate = new Int32Array(n * KEPT).fill(-1), emit = new Float32Array(n * KEPT), tx = new Float64Array(n * KEPT), ty = new Float64Array(n * KEPT), progress = new Float32Array(n * KEPT);
  /** 가운데 차로를 달릴 때 길가 차로의 자리에서 더 옮기는 양. */
  const ix = new Float32Array(n * KEPT), iy = new Float32Array(n * KEPT);
  /** 그 후보의 차로가 뻗은 방향(버스가 가는 쪽). */
  const wx = new Float32Array(n * KEPT), wy = new Float32Array(n * KEPT);
  const { ax, ay, ux, uy, length, from, way, starts, ids, west, north, columns, rows } = index;
  for (let i = 0; i < n; i++) {
    // 편 구간을 사이에 두고 방향을 재면 들어설 때와 나올 때의 방향이 섞인다. 구간 앞쪽 표본은 뒤만, 뒤쪽 표본은 앞만 본다.
    // 편 구간 안쪽의 표본은 가까운 쪽 끝 표본의 방향을 따른다.
    const at = low[i] < 0 ? -low[i] - 1 : i, lo = low[at], hi = high[at];
    let a = Math.max(lo, at - reach), b = Math.min(hi, at + reach);
    if (b - a < 2 * reach) { a = Math.max(lo, b - 2 * reach); b = Math.min(hi, a + 2 * reach); }
    // 편 구간이 맞붙어 볼 범위가 없으면 양쪽을 다 본다.
    if (b <= a) { a = Math.max(0, at - reach); b = Math.min(n - 1, at + reach); }
    let hx = sx[b] - sx[a], hy = sy[b] - sy[a];
    const chord = Math.hypot(hx, hy);
    if (chord < 1e-6) continue;
    hx /= chord; hy /= chord;
    const cx = Math.floor((sx[i] - west) / GRID), cy = Math.floor((sy[i] - north) / GRID);
    if (cx < 0 || cy < 0 || cx >= columns || cy >= rows) continue;
    const base = i * KEPT;
    let held = 0;
    for (let k = starts[cy * columns + cx], end = starts[cy * columns + cx + 1]; k < end; k++) {
      const s = ids[k], dx = sx[i] - ax[s], dy = sy[i] - ay[s], t = dx * ux[s] + dy * uy[s], past = t < 0 ? -t : t > length[s] ? t - length[s] : 0;
      if (past > PAST) continue;
      const w = way[s], lateral = dy * ux[s] - dx * uy[s], band = Math.max(0, Math.abs(lateral) - index.half[w]);
      if (band > REACH) continue;
      const facing = hx * ux[s] + hy * uy[s], cos = facing < 0 ? -facing : facing;
      if (cos < ALIGN) continue;
      const lane = facing >= 0 ? index.forward[w] : index.backward[w];
      if (lane !== lane) continue;
      const cost = band + past + ANGLE_COST * (1 - cos) - index.bonus[w], key = w * 2 + (facing >= 0 ? 0 : 1);
      // 같은 길의 다른 선분이 이미 있으면 싼 쪽으로 바꾸고, 없으면 가장 비싼 후보 자리에 넣는다.
      let slot = -1, worst = -1;
      for (let c = 0; c < held; c++) {
        if (candidate[base + c] === key) { slot = c; break; }
        if (worst < 0 || emit[base + c] > emit[base + worst]) worst = c;
      }
      if (slot >= 0) { if (emit[base + slot] <= cost) continue; }
      else if (held < KEPT) slot = held++;
      else if (emit[base + worst] > cost) slot = worst;
      else continue;
      const tc = t < 0 ? 0 : t > length[s] ? length[s] : t;
      candidate[base + slot] = key; emit[base + slot] = cost; progress[base + slot] = facing >= 0 ? from[s] + tc : -(from[s] + tc);
      tx[base + slot] = ax[s] + ux[s] * tc - uy[s] * lane; ty[base + slot] = ay[s] + uy[s] * tc + ux[s] * lane;
      const inner = (facing >= 0 ? index.forwardInner[w] : index.backwardInner[w]) - lane;
      ix[base + slot] = -uy[s] * inner; iy[base + slot] = ux[s] * inner;
      wx[base + slot] = facing >= 0 ? ux[s] : -ux[s]; wy[base + slot] = facing >= 0 ? uy[s] : -uy[s];
    }
  }

  // 처음부터 끝까지 드는 값이 가장 작은 길의 순서를 고른다.
  const cost = new Float64Array(n * slots).fill(Infinity), back = new Int8Array(n * slots).fill(-1);
  for (let c = 0; c < KEPT; c++) if (candidate[c] >= 0) cost[c] = emit[c];
  cost[OFF] = OFF_COST;
  for (let i = 1; i < n; i++) {
    const here = i * slots, before = here - slots, hc = i * KEPT, bc = hc - KEPT;
    for (let c = 0; c <= KEPT; c++) {
      if (c < KEPT && candidate[hc + c] < 0) continue;
      let best = Infinity, via = -1;
      for (let p = 0; p <= KEPT; p++) {
        const prior = cost[before + p];
        if (prior === Infinity) continue;
        let step = 0;
        if (c === OFF || p === OFF) step = c === p ? 0 : SWITCH_OFF;
        else {
          const kc = candidate[hc + c], kp = candidate[bc + p];
          if (kc === kp) step = progress[hc + c] - progress[bc + p] < -2 ? SWITCH_BACK : 0;
          else if (kc >> 1 === kp >> 1) step = SWITCH_BACK;
          else if (linked(index, kc >> 1, kp >> 1)) step = SWITCH_JOINED;
          else step = SWITCH_APART + 0.3 * Math.max(0, Math.hypot(tx[hc + c] - tx[bc + p], ty[hc + c] - ty[bc + p]) - gap);
        }
        if (prior + step < best) { best = prior + step; via = p; }
      }
      if (via < 0) continue;
      cost[here + c] = best + (c === OFF ? OFF_COST : emit[hc + c]); back[here + c] = via;
    }
  }
  const chosen = new Int8Array(n);
  let last = OFF;
  for (let c = 0; c < KEPT; c++) if (cost[(n - 1) * slots + c] < cost[(n - 1) * slots + last]) last = c;
  for (let i = n - 1; i >= 0; i--) { chosen[i] = last; if (i > 0) last = back[i * slots + last]; }

  // 가운데 버스 차로를 달리는 구간을 정한다. 버스 전용 길 토막과, 가까운 다음 토막까지 큰길로만 이어진 사이가 그 구간이다.
  const inner = new Float32Array(n), big = (i: number) => chosen[i] !== OFF && index.bonus[candidate[i * KEPT + chosen[i]] >> 1] > 0;
  const onMedian = (i: number) => chosen[i] !== OFF && index.median[candidate[i * KEPT + chosen[i]] >> 1] === 1;
  for (let i = 0, lastMedian = -1, clear = false; i < n; i++) {
    if (onMedian(i)) {
      if (lastMedian >= 0 && clear && (i - lastMedian) * gap <= MEDIAN_GAP) inner.fill(1, lastMedian, i);
      inner[i] = 1; lastMedian = i; clear = true;
    } else if (!big(i)) clear = false;
  }
  // 구간 앞뒤로는 서서히 옮겨 간다.
  const ramp = Math.max(1, Math.round(MEDIAN_RAMP / gap));
  for (let i = 1; i < n; i++) if (inner[i] < inner[i - 1] - 1 / ramp) inner[i] = inner[i - 1] - 1 / ramp;
  for (let i = n - 2; i >= 0; i--) if (inner[i] < inner[i + 1] - 1 / ramp) inner[i] = inner[i + 1] - 1 / ramp;

  // 고른 길의 차로 위 자리. 길에 맞추지 못한 자리는 받은 모양 그대로다.
  const px = new Float64Array(n), py = new Float64Array(n);
  let matched = 0, switches = 0;
  for (let i = 0; i < n; i++) {
    const c = chosen[i];
    if (c === OFF) { px[i] = sx[i]; py[i] = sy[i]; }
    else { const t = inner[i] <= 0 ? 0 : inner[i] * inner[i] * (3 - 2 * inner[i]); px[i] = tx[i * KEPT + c] + ix[i * KEPT + c] * t; py[i] = ty[i * KEPT + c] + iy[i * KEPT + c] * t; matched++; }
    if (i > 0) {
      const p = chosen[i - 1], kc = c === OFF ? -1 : candidate[i * KEPT + c], kp = p === OFF ? -1 : candidate[(i - 1) * KEPT + p];
      if (kc !== kp) switches++;
    }
  }
  // 길이 바뀌는 곳에서는 앞 길의 차로에서 다음 길의 차로로 건너뛴다. 앞뒤 자리를 평균해 그 사이를 곡선으로 잇는다.
  const qx = new Float64Array(n), qy = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // 끝에서는 평균하는 폭을 줄인다. 한쪽으로만 평균하면 노선의 첫 자리와 끝 자리가 안쪽으로 끌려간다.
    const wide = Math.min(SMOOTH, i, n - 1 - i);
    let weight = 0, x = 0, y = 0;
    for (let k = -wide; k <= wide; k++) {
      const w = wide + 1 - (k < 0 ? -k : k);
      weight += w; x += w * px[i + k]; y += w * py[i + k];
    }
    qx[i] = x / weight; qy[i] = y / weight;
  }

  // 꺾이는 곳에서는 앞 길의 차로가 다음 길의 차로와 만나는 점을 지나치거나 못 미친 자리에서 다음 길로 넘어간다(노선 모양은 길 가운데에서,
  // 때로는 옆길에서 꺾이므로). 평균만으로는 그 자리에 고리나 뾰족한 되돌이가 남아 버스가 멈칫하며 돈다. 두 차로 선에 닿는 원호로 바꿔 놓는다.
  const held = new Uint8Array(n), curve = new Float64Array(38), lengths = new Float64Array(19);
  /** 표본 i가 고른 차로에서 차도 가장자리까지의 거리. side가 1이면 가는 방향의 오른쪽, -1이면 왼쪽 가장자리다. */
  const room = (i: number, side: number) => {
    const key = candidate[i * KEPT + chosen[i]], w = key >> 1;
    return index.half[w] - side * (key & 1 ? -index.backward[w] : index.forward[w]);
  };
  for (let i = 4; i < n - 6 - TURN_GAP; i++) {
    if (chosen[i] === OFF) continue;
    // 꺾이는 끝자리에서는 방향이 모호해 표본 몇 개가 길에 맞지 않기도 한다. 그 뒤의 첫 자리와 견준다.
    let j = i + 1;
    while (j <= i + TURN_GAP && chosen[j] === OFF) j++;
    if (chosen[j] === OFF) continue;
    const ca = chosen[i], cb = chosen[j];
    // 길이 바뀌는 곳뿐 아니라 한 길이 모퉁이에서 꺾이는 곳도 본다. 차로는 길 가운데에서 옆으로 떨어져 있어 꺾인 안쪽에서는 자리가 겹쳐 되돌아간다.
    let ax0 = wx[i * KEPT + ca], ay0 = wy[i * KEPT + ca], bx0 = wx[j * KEPT + cb], by0 = wy[j * KEPT + cb], sine = ax0 * by0 - ay0 * bx0;
    if (sine > -TURN_SINE && sine < TURN_SINE) continue;
    // 남쪽이 +y라서 오른쪽으로 꺾이면 양수다.
    const side = sine > 0 ? 1 : -1, lower = Math.max(0, i - TURN_SCAN), upper = Math.min(n - 1, j + TURN_SCAN);
    // 두 차로 선이 만나는 점.
    let ex = px[j] - px[i], ey = py[j] - py[i], meet = (ex * by0 - ey * bx0) / sine, mx = px[i] + ax0 * meet, my = py[i] + ay0 * meet;
    if (Math.abs(meet) > TURN_NEAR || Math.hypot(px[j] - mx, py[j] - my) > TURN_NEAR) continue;
    // 그 점을 지나친 자리와 못 미친 자리의 차로는 건너편 길이나 잠깐 걸친 다른 길의 것일 수 있다(차로 수가 바뀌면 선이 옆으로 어긋난다).
    // 만나는 점 바로 앞과 바로 뒤의 자리에서 두 선을 다시 잡는다.
    let ka = i, kb = j;
    while (ka > lower && chosen[ka] !== OFF && !held[ka] && (px[ka] - mx) * ax0 + (py[ka] - my) * ay0 > 0) ka--;
    while (kb < upper && chosen[kb] !== OFF && (px[kb] - mx) * bx0 + (py[kb] - my) * by0 < 0) kb++;
    if (chosen[ka] === OFF || held[ka] || chosen[kb] === OFF) continue;
    if (ka < i || kb > j) {
      ax0 = wx[ka * KEPT + chosen[ka]]; ay0 = wy[ka * KEPT + chosen[ka]]; bx0 = wx[kb * KEPT + chosen[kb]]; by0 = wy[kb * KEPT + chosen[kb]]; sine = ax0 * by0 - ay0 * bx0;
      if (sine * side < TURN_SINE) continue;
      ex = px[kb] - px[ka]; ey = py[kb] - py[ka]; meet = (ex * by0 - ey * bx0) / sine; mx = px[ka] + ax0 * meet; my = py[ka] + ay0 * meet;
      if (Math.abs(meet) > TURN_NEAR || Math.hypot(px[kb] - mx, py[kb] - my) > TURN_NEAR) continue;
    }
    const cosine = ax0 * bx0 + ay0 * by0, halfTan = Math.sqrt((1 - cosine) / (1 + cosine));
    // 안쪽 모퉁이는 두 차로 선에서 각각 차도 가장자리까지의 거리만큼 떨어져 있다. 우회전이면 보도를 둥글린 만큼 더 비어 있다.
    const fillet = side > 0 ? Math.min(index.fillet[candidate[ka * KEPT + chosen[ka]] >> 1], index.fillet[candidate[kb * KEPT + chosen[kb]] >> 1]) : 0;
    const clear = Math.SQRT2 * Math.min(room(ka, side), room(kb, side)) + (Math.SQRT2 - 1) * fillet - TURN_BODY;
    const radius = Math.min(side > 0 ? TURN_RIGHT : TURN_LEFT, Math.max(TURN_TIGHT, clear / (Math.SQRT2 - 1)));
    const tangent = Math.min(TURN_REACH, radius * halfTan);
    // 평균은 차로 선을 벗어난 자리의 앞뒤 4개 표본까지 번져 있다. 그 바깥이면서 원호가 닿는 점보다 먼 표본 사이를 다시 놓는다.
    // 거기까지의 차로 자리는 모두 두 차로 선 위에 있어야 한다(길이 휘거나 다른 길을 거치면 건드리지 않는다).
    let la = ka, lb = kb, start = -1, end = -1;
    while (la < i && chosen[la + 1] !== OFF && Math.abs((px[la + 1] - mx) * ay0 - (py[la + 1] - my) * ax0) <= TURN_DRIFT) la++;
    while (lb > j && chosen[lb - 1] !== OFF && Math.abs((px[lb - 1] - mx) * by0 - (py[lb - 1] - my) * bx0) <= TURN_DRIFT) lb--;
    for (let k = ka; k >= lower; k--) {
      if (chosen[k] === OFF || held[k] || Math.abs((px[k] - mx) * ay0 - (py[k] - my) * ax0) > TURN_DRIFT) break;
      if (k <= la - 4 && (qx[k] - mx) * ax0 + (qy[k] - my) * ay0 <= -tangent) { start = k; break; }
    }
    if (start < 0) continue;
    for (let k = kb; k <= upper; k++) {
      if (chosen[k] === OFF || Math.abs((px[k] - mx) * by0 - (py[k] - my) * bx0) > TURN_DRIFT) break;
      if (k >= lb + 4 && (qx[k] - mx) * bx0 + (qy[k] - my) * by0 >= tangent) { end = k; break; }
    }
    if (end < 0) continue;
    // 원호를 3차 곡선으로 그린다: 닿는 점에서 차로 방향으로 뻗는 손잡이의 길이는 (4/3)·tan(각/4)·반경이다.
    const quarter = Math.tan(Math.atan(halfTan) / 2), handle = 4 / 3 * quarter * tangent / halfTan;
    const p0x = mx - ax0 * tangent, p0y = my - ay0 * tangent, p3x = mx + bx0 * tangent, p3y = my + by0 * tangent;
    const c1x = p0x + ax0 * handle, c1y = p0y + ay0 * handle, c2x = p3x - bx0 * handle, c2y = p3y - by0 * handle;
    for (let k = 0; k <= 16; k++) {
      const t = k / 16, u = 1 - t, w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
      curve[k * 2 + 2] = w0 * p0x + w1 * c1x + w2 * c2x + w3 * p3x; curve[k * 2 + 3] = w0 * p0y + w1 * c1y + w2 * c2y + w3 * p3y;
    }
    // 노선 모양이 모퉁이를 질러 갔거나 좌회전처럼 차로가 바깥으로 도는 곳에서는 이은 길이 받은 거리보다 길어 버스가 그만큼 빨라진다.
    // 앞뒤 곧은 구간을 더 끌어들여 여러 표본에 나눈다. 그래도 빠르면 원호를 놓지 않고 아래의 펴기에 맡긴다.
    for (;;) {
      curve[0] = qx[start]; curve[1] = qy[start]; curve[36] = qx[end]; curve[37] = qy[end];
      for (let k = 1; k < 19; k++) lengths[k] = lengths[k - 1] + Math.hypot(curve[k * 2] - curve[k * 2 - 2], curve[k * 2 + 1] - curve[k * 2 - 1]);
      if (lengths[18] <= TURN_PACE * (stamp[end] - stamp[start])) break;
      const earlier = start > lower && chosen[start - 1] !== OFF && !held[start - 1] && Math.abs((px[start - 1] - mx) * ay0 - (py[start - 1] - my) * ax0) <= TURN_DRIFT;
      const later = end < upper && chosen[end + 1] !== OFF && Math.abs((px[end + 1] - mx) * by0 - (py[end + 1] - my) * bx0) <= TURN_DRIFT;
      if (!earlier && !later) break;
      if (earlier) start--;
      if (later) end++;
    }
    if (lengths[18] > FAST * (stamp[end] - stamp[start])) continue;
    // 같은 빠르기로 지나가게 길이로 나눠 놓는다.
    for (let k = start + 1, step = 0; k < end; k++) {
      const want = lengths[18] * (k - start) / (end - start);
      while (step < 17 && lengths[step + 1] < want) step++;
      const part = lengths[step + 1] - lengths[step], t = part > 0 ? (want - lengths[step]) / part : 0;
      qx[k] = curve[step * 2] + (curve[step * 2 + 2] - curve[step * 2]) * t; qy[k] = curve[step * 2 + 1] + (curve[step * 2 + 3] - curve[step * 2 + 1]) * t;
      held[k] = 1;
    }
    i = end - 1;
  }

  // 원호로 잇지 못한 곳(유턴, 여러 길을 거쳐 도는 넓은 교차로)은 위의 평균만으로는 버스가 순간적으로 빨라지거나 제자리에서 꺾인다.
  // 그런 곳만 이웃 점과 더 고르게 편다. 곧은 구간과 원호로 이은 구간의 점은 움직이지 않는다.
  const rough = new Uint8Array(n);
  for (let pass = 0; pass < EASE_PASSES; pass++) {
    let found = false;
    rough.fill(0);
    for (let i = 1; i < n - 1; i++) {
      if (held[i]) continue;
      const inX = qx[i] - qx[i - 1], inY = qy[i] - qy[i - 1], outX = qx[i + 1] - qx[i], outY = qy[i + 1] - qy[i], inLength = Math.hypot(inX, inY), outLength = Math.hypot(outX, outY);
      if (inLength > FAST * gap || outLength > FAST * gap || (inLength > 0.3 && outLength > 0.3 && inX * outX + inY * outY < TIGHT * inLength * outLength)) {
        found = true;
        for (let k = Math.max(1, i - 2); k <= Math.min(n - 2, i + 2); k++) rough[k] = 1;
      }
    }
    if (!found) break;
    let beforeX = qx[0], beforeY = qy[0];
    for (let i = 1; i < n - 1; i++) {
      const x = qx[i], y = qy[i];
      if (rough[i] && !held[i]) { qx[i] = (beforeX + 2 * x + qx[i + 1]) / 4; qy[i] = (beforeY + 2 * y + qy[i + 1]) / 4; }
      beforeX = x; beforeY = y;
    }
  }

  // 앞 버스를 앞지를 수 있는 자리를 적는다. 같은 방향 옆 차로가 있는 길을 곧게 달리는 곳이고, 꺾이는 원호와 차로를 옮겨 가는 구간은 뺀다.
  const pass = new Int8Array(n), ahead = Math.max(1, Math.round(PASS_AHEAD / gap));
  for (let i = n - 1, roomy = 0, side = 0; i >= 0; i--) {
    const c = chosen[i];
    let here = 0;
    if (c !== OFF && !held[i] && (inner[i] <= 0 || inner[i] >= 1)) {
      const key = candidate[i * KEPT + c], w = key >> 1;
      here = Math.sign(inner[i] >= 1 ? (key & 1 ? index.backwardInnerPass[w] : index.forwardInnerPass[w]) : (key & 1 ? index.backwardPass[w] : index.forwardPass[w]));
    }
    roomy = here !== 0 && here === side ? roomy + 1 : here !== 0 ? 1 : 0;
    side = here;
    if (roomy > ahead) pass[i] = here;
  }

  // 곧은 구간의 점을 덜어낸다. 거리와 자리가 함께 맞아야 하므로 (자리, 그려진 길이와 받은 거리의 차이)를 한꺼번에 본다.
  const drift = new Float64Array(n);
  for (let i = 1, drawn = 0; i < n; i++) { drawn += Math.hypot(qx[i] - qx[i - 1], qy[i] - qy[i - 1]); drift[i] = drawn - (stamp[i] - stamp[0]); }
  const kept = new Uint8Array(n);
  kept[0] = kept[n - 1] = 1;
  // 앞지르기 표시가 바뀌는 자리의 앞뒤 점은 남긴다. 표시는 남긴 점에서 다음 점까지에 걸린다.
  for (let i = 1; i < n; i++) if (pass[i] !== pass[i - 1]) kept[i] = kept[i - 1] = 1;
  if (keep) {
    let zone = keep(rawX[0], rawY[0]);
    for (let i = 1; i < n; i++) { const here = keep(rawX[i], rawY[i]); if (here !== zone) { kept[i] = kept[i - 1] = 1; zone = here; } }
  }
  const stack: number[] = [];
  for (let i = 0, prev = 0; i < n; i++) if (kept[i] && i > 0) { stack.push(prev, i); prev = i; }
  while (stack.length) {
    const b = stack.pop()!, a = stack.pop()!;
    if (b - a < 2) continue;
    const dx = qx[b] - qx[a], dy = qy[b] - qy[a], dz = drift[b] - drift[a], squared = dx * dx + dy * dy + dz * dz;
    let far = -1, most = TOLERANCE * TOLERANCE;
    for (let i = a + 1; i < b; i++) {
      const ex = qx[i] - qx[a], ey = qy[i] - qy[a], ez = drift[i] - drift[a];
      const t = squared > 0 ? Math.max(0, Math.min(1, (ex * dx + ey * dy + ez * dz) / squared)) : 0;
      const off = (ex - dx * t) ** 2 + (ey - dy * t) ** 2 + (ez - dz * t) ** 2;
      if (off > most) { most = off; far = i; }
    }
    if (far >= 0) { kept[far] = 1; stack.push(a, far, far, b); }
  }
  let size = 0;
  for (let i = 0; i < n; i++) size += kept[i];
  const out: MatchedPath = { stamps: new Float64Array(size), points: new Float64Array(size * 2), raw: new Float64Array(size * 2), pass: new Int8Array(size), samples: n, matched, switches };
  for (let i = 0, k = 0; i < n; i++) {
    if (!kept[i]) continue;
    out.stamps[k] = stamp[i]; out.points[k * 2] = qx[i]; out.points[k * 2 + 1] = qy[i]; out.raw[k * 2] = rawX[i]; out.raw[k * 2 + 1] = rawY[i]; out.pass[k] = pass[i];
    k++;
  }
  return out;
}

/** (x, y)가 차도 안인지. margin(m)만큼 차도 가장자리에서 안쪽이어야 한다. 차 옆면이 보도에 걸치는지 볼 때는 차 반폭을 준다. */
export function onCarriageway(index: RoadIndex, x: number, y: number, margin = 0) {
  const cx = Math.floor((x - index.west) / GRID), cy = Math.floor((y - index.north) / GRID);
  if (cx < 0 || cy < 0 || cx >= index.columns || cy >= index.rows) return false;
  for (let k = index.starts[cy * index.columns + cx], end = index.starts[cy * index.columns + cx + 1]; k < end; k++) {
    const s = index.ids[k], dx = x - index.ax[s], dy = y - index.ay[s], t = Math.max(0, Math.min(index.length[s], dx * index.ux[s] + dy * index.uy[s]));
    if (Math.hypot(dx - index.ux[s] * t, dy - index.uy[s] * t) <= index.half[index.way[s]] - margin) return true;
  }
  return false;
}
