// OSM 도로 중심선을 바닥 셰이더가 읽는 거리장으로 굽는다. 지도·렌더러에 의존하지 않아 Node에서도 돌려 볼 수 있다.
// 한 텍셀은 0.5m다. 가장자리와 차선은 셰이더가 보간한 거리에서 다시 계산하므로 텍셀보다 선명하다.

interface OsmPoint { lat: number; lon: number }
export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  geometry?: OsmPoint[];
  members?: { role: string; geometry?: OsmPoint[] }[];
  tags?: Record<string, string>;
}

/** 경위도를 기준점 로컬 미터(동쪽 +x, 남쪽 +z)로 옮긴다. */
type Project = (lon: number, lat: number) => [number, number];

export const FIELD_SIZE = 1152;
const FIELD_TEXEL = 0.5;
export const FIELD_HALF_SPAN = FIELD_SIZE * FIELD_TEXEL / 2;
export const LANE_WIDTH = 3.1;
/** 차선 점선(3m+5m)과 보도블록 줄눈이 이음매 없이 반복되는 진행 방향 주기. */
export const ALONG_PERIOD = 48;
/** 셰이더가 쓰는 범위까지만 거리를 잰다. 그 밖은 같은 상한값이라 보간이 끊기지 않는다. */
const FIELD_CAP = { major: 8, minor: 3, side: 3, walk: 2, cycle: 2, crossing: 8, zone: 30, seam: 4, plaza: 2, bus: 3, island: 3 } as const;
/** 차로 정보 채널의 자리값: 차로 수, 반대 방향 차로 수, 일방통행, 넓은 횡단보도, 차가 다가오는 쪽. ground.frag.glsl이 같은 값으로 푼다. */
const FIELD_META = { back: 16, oneway: 256, wide: 512, upstream: 1024 } as const;
/** 차선 종류 채널의 자리값: 마주 보는 차도 사이(중앙선), 가장 가까운 횡단보도가 이 길과 나란함(정지선 없음), 맨 왼쪽·맨 오른쪽 차로가 버스전용. */
const FIELD_KIND = { opposing: 1, alongside: 2, busLeft: 4, busRight: 8 } as const;

const GUTTER = 0.45;
const CELL = 8;
const TAPER = 20;
const FILLET = 5;
const BUS_HALF = 1.75;
const PLATFORM_HALF = 1.6;
/** 나란한 차도 사이의 이 폭(m) 이하 틈은 포장으로 메운다. 방향별·버스차로별로 따로 그린 길은 중심선 위치가 조금씩 어긋난다. */
const GAP = 6;
/** 마주 보는 차도 사이와 버스 길 옆은 이 폭(m)까지 메운다. 서울 큰길의 가운데는 대개 화단이 아니라 중앙버스차로와 정류장이다. */
const MEDIAN = 13;
/** 고가 선로 중심선에서 이 거리(m) 안의 틈은 교각이 선 중앙분리대로 보고 메우지 않는다. */
const VIADUCT_REACH = 7;
/** 차도에 둘러싸인 이 넓이(㎡) 이하의 땅은 교통섬으로 보고 보도블록으로 채운다. */
const ISLAND_AREA = 900;
/** 마주 보는 짝 차도와의 간격이 표기 차로 폭 합의 이 비율에 못 미치면 양방향 합계를 적은 것으로 본다. */
const TWIN_FIT = 2 / 3;
/** 짝 차도를 찾는 거리(m). 서울에서 가장 넓은 길도 방향별 중심선은 이보다 가깝다. */
const TWIN_REACH = 45;
/** 버스 길 토막이 곁의 일반 차도와 이만큼(사인값, 약 7.5도) 넘게 틀어져 있으면 차로를 가로질러 중앙으로 드나드는 구간으로 본다. */
const BUS_SKEW = 0.13;
/** 마주 보는 차도 경계의 부호를 정하는 축. 이 축과 직각으로 놓인 길에서만 부호가 흔들린다. */
const SEAM_AXIS = [Math.cos(0.58), Math.sin(0.58)] as const;
const MAJOR = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "busway"]);
const MINOR = new Set(["residential", "unclassified", "living_street", "service", "road"]);
const WALK = new Set(["footway", "pedestrian", "path", "steps"]);

type Point = [number, number];
interface Line { ax: number; az: number; dx: number; dz: number; len: number }
interface Segment extends Line {
  /** 길 시작부터 이 선분 시작까지의 거리와 길 전체 길이. */
  s0: number; total: number;
  half: number;
  /** 같은 방향으로 이어지거나 갈라지는 길이 더 넓으면 양 끝 TAPER 구간에서 그 폭까지 넓힌다. */
  grow0: number; grow1: number;
  /** 교차로에서 끝나는 길은 둥근 끝이 건너편 차도 밖으로 튀어나오지 않게 평평하게 자른다. */
  flat0: boolean; flat1: boolean;
  road: number;
}
interface Road {
  lanes: number; back: number; oneway: boolean; band: number; fillet: number;
  /** 중앙버스전용차로처럼 따로 그려진 버스 길. */
  bus: boolean;
  busLeft: boolean; busRight: boolean;
  /** 이어진 길 묶음의 번호. 같은 묶음끼리는 경계선을 긋지 않는다. */
  chain: number;
}
interface MajorWay {
  points: Point[]; first: number; last: number; half: number; road: Road;
  prev?: MajorWay; next?: MajorWay; v0: number; visited: boolean;
}
interface Crossing extends Line { s0: number; wide: boolean }

function grounded(tags: Record<string, string>) {
  // 역사 건물 아래를 지나는 building_passage는 지표 도로다.
  return tags.tunnel !== "yes" && !tags.bridge && !tags.indoor
    && Number(tags.layer ?? 0) === 0 && Number(tags.level ?? 0) === 0;
}

function length(points: Point[]) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return total;
}

function direction(points: Point[], atEnd: boolean): Point {
  const a = atEnd ? points[points.length - 2] : points[0], b = atEnd ? points[points.length - 1] : points[1];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
}

function segments(points: Point[], road: number, half: number, ends = { grow0: 0, grow1: 0, flat0: false, flat1: false }) {
  const out: Segment[] = [], total = length(points);
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-3) continue;
    out.push({ ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, s0: s, total, half,
      grow0: ends.grow0, grow1: ends.grow1, flat0: false, flat1: false, road });
    s += len;
  }
  if (out.length) { out[0].flat0 = ends.flat0; out[out.length - 1].flat1 = ends.flat1; }
  return out;
}

function grid<T extends Line>(items: T[], reach: (item: T) => number) {
  const n = Math.ceil(FIELD_HALF_SPAN * 2 / CELL), cells: number[][] = Array.from({ length: n * n }, () => []);
  const cell = (v: number) => Math.max(0, Math.min(n - 1, Math.floor((v + FIELD_HALF_SPAN) / CELL)));
  items.forEach((item, index) => {
    const bx = item.ax + item.dx * item.len, bz = item.az + item.dz * item.len, r = reach(item);
    const west = Math.min(item.ax, bx) - r, east = Math.max(item.ax, bx) + r;
    const north = Math.min(item.az, bz) - r, south = Math.max(item.az, bz) + r;
    if (east < -FIELD_HALF_SPAN || west > FIELD_HALF_SPAN || south < -FIELD_HALF_SPAN || north > FIELD_HALF_SPAN) return;
    for (let z = cell(north); z <= cell(south); z++) for (let x = cell(west); x <= cell(east); x++) cells[z * n + x].push(index);
  });
  return (x: number, z: number) => cells[cell(z) * n + cell(x)];
}

// 텍셀마다 수십 번 부르므로 객체를 만들지 않고 마지막 결과를 여기에 둔다. hitPast는 길의 양 끝을 지나친 자리인지다.
let hitLateral = 0, hitAlong = 0, hitPast = false;

/** 캡슐 합집합의 부호 거리. 선분 끝이 평평하면 끝면 너머를 잘라 낸다. */
function ribbon(s: Segment, px: number, pz: number) {
  const rx = px - s.ax, rz = pz - s.az, t = rx * s.dx + rz * s.dz, lateral = rz * s.dx - rx * s.dz;
  const along = t < 0 ? 0 : t > s.len ? s.len : t, over = t - along, at = s.s0 + along;
  let half = s.half;
  if (s.grow0 > 0 && at < TAPER) half += s.grow0 * (1 - at / TAPER);
  if (s.grow1 > 0 && s.total - at < TAPER) half += s.grow1 * (1 - (s.total - at) / TAPER);
  hitLateral = lateral; hitAlong = at; hitPast = over < 0 ? at <= 1e-3 : over > 0 && at >= s.total - 1e-3;
  const side = lateral < 0 ? -lateral : lateral;
  if (over === 0) return side - half;
  if (over < 0 ? s.flat0 : s.flat1) return Math.max(side - half, over < 0 ? -over : over);
  return Math.sqrt(over * over + lateral * lateral) - half;
}

/** 모서리 반경 r로 두 도형을 둥글게 합친다. 차도 교차부의 연석 곡선이 된다. */
function roundUnion(a: number, b: number, r: number) {
  const ua = Math.max(r - a, 0), ub = Math.max(r - b, 0);
  return Math.max(r, Math.min(a, b)) - Math.sqrt(ua * ua + ub * ub);
}

/** 마스크까지의 거리(텍셀). 표시선을 끊거나 틈을 메우는 데만 쓰므로 2회 훑는 근사로 충분하다. */
function distanceTo(mask: Uint8Array, n: number) {
  const d = new Float32Array(n * n);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 0 : 1e6;
  const diagonal = Math.SQRT2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) {
      v = Math.min(v, d[i - n] + 1);
      if (x > 0) v = Math.min(v, d[i - n - 1] + diagonal);
      if (x < n - 1) v = Math.min(v, d[i - n + 1] + diagonal);
    }
    d[i] = v;
  }
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) {
    const i = y * n + x;
    let v = d[i];
    if (x < n - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < n - 1) {
      v = Math.min(v, d[i + n] + 1);
      if (x < n - 1) v = Math.min(v, d[i + n + 1] + diagonal);
      if (x > 0) v = Math.min(v, d[i + n - 1] + diagonal);
    }
    d[i] = v;
  }
  return d;
}

/** 마스크의 틈을 반경(텍셀)만큼 메운다. 부풀렸다가 같은 만큼 깎는다. */
function close(mask: Uint8Array, n: number, radius: number) {
  const grown = distanceTo(mask, n), outside = new Uint8Array(n * n);
  for (let i = 0; i < outside.length; i++) outside[i] = grown[i] > radius ? 1 : 0;
  const shrunk = distanceTo(outside, n), closed = new Uint8Array(n * n);
  for (let i = 0; i < closed.length; i++) closed[i] = mask[i] || shrunk[i] > radius ? 1 : 0;
  return closed;
}

/** 여러 조각으로 나뉜 길을 끝점끼리 이어 닫힌 고리로 만든다. 다중 폴리곤의 고리는 여러 길에 걸쳐 있기도 하다. */
function closeRings(parts: Point[][]) {
  const rings: Point[][] = [], open = parts.map(part => [...part]);
  const same = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05;
  while (open.length) {
    const ring = open.pop()!;
    for (let joined = true; joined && !same(ring[0], ring[ring.length - 1]);) {
      joined = false;
      for (let i = 0; i < open.length; i++) {
        const part = open[i], tail = ring[ring.length - 1];
        if (same(part[0], tail)) ring.push(...part.slice(1));
        else if (same(part[part.length - 1], tail)) ring.push(...part.reverse().slice(1));
        else continue;
        open.splice(i, 1); joined = true;
        break;
      }
    }
    if (ring.length >= 4 && same(ring[0], ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

/** 고리 묶음이 둘러싼 면의 부호 거리를 텍셀마다 넘긴다. 고리가 겹친 곳은 짝수-홀수 규칙으로 구멍이 된다. */
function stampArea(rings: Point[][], cap: number, write: (index: number, distance: number) => void) {
  const n = FIELD_SIZE, texel = FIELD_TEXEL, half = FIELD_HALF_SPAN;
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
  for (const ring of rings) for (const [x, z] of ring) {
    west = Math.min(west, x); east = Math.max(east, x); north = Math.min(north, z); south = Math.max(south, z);
  }
  const index = (v: number) => Math.max(0, Math.min(n - 1, Math.floor((v + half) / texel)));
  const x0 = index(west - cap), x1 = index(east + cap), z0 = index(north - cap), z1 = index(south + cap);
  if (east + cap < -half || west - cap > half || south + cap < -half || north - cap > half) return;
  const width = x1 - x0 + 1, height = z1 - z0 + 1;
  const edge = new Float32Array(width * height).fill(cap), inside = new Uint8Array(width * height);
  const crossings: number[] = [];
  for (let row = 0; row < height; row++) {
    const pz = -half + (z0 + row + 0.5) * texel;
    crossings.length = 0;
    for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const [ax, az] = ring[i - 1], [bx, bz] = ring[i];
      if ((az <= pz) !== (bz <= pz)) crossings.push(ax + (pz - az) / (bz - az) * (bx - ax));
    }
    crossings.sort((p, q) => p - q);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(0, Math.ceil((crossings[k] + half) / texel - 0.5) - x0);
      const to = Math.min(width - 1, Math.floor((crossings[k + 1] + half) / texel - 0.5) - x0);
      for (let column = from; column <= to; column++) inside[row * width + column] = 1;
    }
  }
  for (const ring of rings) for (let i = 1; i < ring.length; i++) {
    const [ax, az] = ring[i - 1], [bx, bz] = ring[i], ex = bx - ax, ez = bz - az, lengthSq = ex * ex + ez * ez || 1;
    const c0 = Math.max(x0, index(Math.min(ax, bx) - cap)), c1 = Math.min(x1, index(Math.max(ax, bx) + cap));
    const r0 = Math.max(z0, index(Math.min(az, bz) - cap)), r1 = Math.min(z1, index(Math.max(az, bz) + cap));
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      const px = -half + (column + 0.5) * texel, pz = -half + (row + 0.5) * texel;
      const t = Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / lengthSq));
      const distance = Math.hypot(px - ax - ex * t, pz - az - ez * t), at = (row - z0) * width + column - x0;
      if (distance < edge[at]) edge[at] = distance;
    }
  }
  for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
    const at = row * width + column;
    if (inside[at] || edge[at] < cap) write((z0 + row) * n + x0 + column, inside[at] ? -edge[at] : edge[at]);
  }
}

/** 차로 수 표기. 일방 차도에 7차로 이상이면 양방향 합계를 적은 것으로 보고 절반으로 줄인다. */
function taggedLanes(tags: Record<string, string>, oneway: boolean) {
  const lanes = Number.parseInt(tags.lanes ?? "") || 0;
  return Math.min(15, oneway && lanes > 6 ? Math.ceil(lanes / 2) : lanes);
}

interface Draft { tags: Record<string, string>; kind: string; line: Point[]; nodes: number[]; lanes: number; oneway: boolean; key: string }

/**
 * 방향별로 나눠 그린 큰길인데 차로 수는 양방향 합계로 적힌 길을 찾아 절반으로 줄인다(노원 동일로의 lanes=6).
 * 표기대로라면 두 차도의 중심선은 차로 폭 합만큼 떨어져 있어야 하는데, 합계를 적은 길은 그 절반쯤만 떨어져 있다.
 * 교차로 어귀처럼 두 선이 잠깐 붙는 토막에 휘둘리지 않게, 이름과 표기가 같은 길을 묶어 길이로 가중한 중앙값으로 판단한다.
 */
function halveSharedTotals(drafts: Draft[]) {
  const twins = drafts.filter(draft => draft.oneway && draft.tags.name && !draft.kind.endsWith("_link") && !draft.kind.startsWith("busway"));
  const groups = new Map<string, { ratio: number; weight: number }[]>();
  for (const draft of twins) {
    if (draft.lanes < 2) continue;
    for (let i = 1; i < draft.line.length; i++) {
      const [ax, az] = draft.line[i - 1], [bx, bz] = draft.line[i], len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len, steps = Math.max(1, Math.round(len / 5));
      for (let step = 0; step < steps; step++) {
        const t = (step + 0.5) / steps * len, px = ax + dx * t, pz = az + dz * t;
        let gap = TWIN_REACH, lanes = 0;
        for (const other of twins) {
          if (other === draft || other.tags.name !== draft.tags.name) continue;
          for (let j = 1; j < other.line.length; j++) {
            const [cx, cz] = other.line[j - 1], [ex, ez] = other.line[j], span = Math.hypot(ex - cx, ez - cz);
            if (span < 1e-3) continue;
            const ox = (ex - cx) / span, oz = (ez - cz) / span, u = (px - cx) * ox + (pz - cz) * oz;
            // 마주 보는 방향이고 이 점이 그 선분 곁에 있어야 짝이다.
            if (dx * ox + dz * oz > -0.7 || u < 0 || u > span) continue;
            const qx = cx + ox * u - px, qz = cz + oz * u - pz, distance = Math.hypot(qx, qz);
            // 우측통행이라 짝 차도는 진행 방향 왼쪽에 있다.
            if (distance < gap && qx * dz - qz * dx > 0) { gap = distance; lanes = other.lanes; }
          }
        }
        if (gap >= TWIN_REACH) continue;
        const key = `${draft.tags.name}|${draft.lanes}`, list = groups.get(key);
        const entry = { ratio: gap / ((draft.lanes + (lanes || draft.lanes)) / 2 * LANE_WIDTH), weight: len / steps };
        if (list) list.push(entry); else groups.set(key, [entry]);
      }
    }
  }
  const shared = new Set<string>();
  for (const [key, list] of groups) {
    list.sort((p, q) => p.ratio - q.ratio);
    const middle = list.reduce((sum, entry) => sum + entry.weight, 0) / 2;
    let run = 0;
    for (const entry of list) {
      run += entry.weight;
      if (run >= middle) { if (entry.ratio < TWIN_FIT) shared.add(key); break; }
    }
  }
  let halved = 0;
  for (const draft of twins) {
    if (!shared.has(`${draft.tags.name}|${draft.lanes}`)) continue;
    draft.lanes = Math.ceil(draft.lanes / 2); halved++;
  }
  return halved;
}

function minorHalf(kind: string, tags: Record<string, string>) {
  if (kind === "service") return tags.service === "parking_aisle" || tags.service === "driveway" ? 1.7 : 2.1;
  return Number.parseInt(tags.lanes ?? "") >= 2 ? 3.3 : 2.7;
}

/** 이어지는 길을 사슬로 묶어 진행 거리와 폭을 잇는다. 길마다 따로 두면 이음매에서 차선이 끊기고 폭 차이가 혹처럼 튀어나온다. */
function chain(ways: MajorWay[]) {
  const heads = new Map<number, MajorWay[]>(), tails = new Map<number, MajorWay[]>();
  const index = (map: Map<number, MajorWay[]>, node: number, way: MajorWay) => {
    const list = map.get(node);
    if (list) list.push(way); else map.set(node, [way]);
  };
  for (const way of ways) { index(heads, way.first, way); index(tails, way.last, way); }
  const reverse = (way: MajorWay) => {
    tails.set(way.last, tails.get(way.last)!.filter(w => w !== way));
    heads.set(way.first, heads.get(way.first)!.filter(w => w !== way));
    way.points.reverse(); [way.first, way.last] = [way.last, way.first];
    way.road = { ...way.road, back: way.road.lanes - way.road.back };
    index(heads, way.first, way); index(tails, way.last, way);
  };
  // 뒤집힌 길은 꼬리가 바뀌므로 다음 길을 다시 찾는다.
  for (let pass = 0; pass < 3; pass++) for (const way of ways) {
    if (way.next) continue;
    const [tx, tz] = direction(way.points, true);
    let best: MajorWay | undefined, bestDot = Math.cos(40 * Math.PI / 180), flip = false;
    const consider = (candidate: MajorWay, reversed: boolean) => {
      // 버스 길과 일반 차도는 한 점에서 갈라져도 서로 다른 길이다.
      if (candidate === way || candidate.road.bus !== way.road.bus) return;
      if (reversed ? candidate.next || candidate.prev || candidate.road.oneway : candidate.prev) return;
      const [cx, cz] = direction(candidate.points, reversed);
      const dot = (reversed ? -1 : 1) * (tx * cx + tz * cz);
      if (dot > bestDot) { best = candidate; bestDot = dot; flip = reversed; }
    };
    for (const candidate of heads.get(way.last) ?? []) consider(candidate, false);
    // 양방향 길은 그린 방향이 반대일 수 있다. 차선 좌우가 뒤집히지 않게 방향을 맞춘다.
    if (!way.road.oneway) for (const candidate of tails.get(way.last) ?? []) consider(candidate, true);
    if (!best) continue;
    if (flip) reverse(best);
    way.next = best; best.prev = way;
  }
  let chains = 0;
  for (const start of [...ways.filter(way => !way.prev), ...ways]) {
    if (start.visited) continue;
    let v = 0;
    for (let way: MajorWay | undefined = start; way && !way.visited; way = way.next) {
      way.visited = true; way.v0 = v; way.road = { ...way.road, chain: chains }; v += length(way.points);
    }
    chains++;
  }
}

export interface GroundField {
  size: number;
  halfSpan: number;
  /** 큰길 차도 거리, 차도 중심선에서의 좌우 위치, 진행 거리의 cos·sin. */
  a: Float32Array;
  /** 골목 차도, 보도 띠, 보행로, 자전거길 거리. */
  b: Float32Array;
  /** 횡단보도 선에 수직인 거리, 선 끝 너머 거리, 횡단 방향 위치, 차로 정보(FIELD_META). */
  c: Float32Array;
  /** 차선을 끊는 구간(교차로와 횡단보도 주변)까지, 교차로 안쪽까지, 마주 보는 차도 경계까지의 거리, 차선 종류(FIELD_KIND). */
  d: Float32Array;
  /** 채널 둘: 광장, 버스 길까지의 거리. */
  e: Float32Array;
  /** 큰길이 주로 놓인 방향(라디안, 90도 주기). 보도블록 줄눈을 이 방향에 맞춘다. */
  grain: number;
  /** 보도·계단 길의 꼭짓점(로컬 미터). 도로 가운데 출입구가 어느 길로 승강장과 이어지는지 찾는 데 쓴다. */
  footpaths: [number, number][][];
  stats: Record<string, number>;
}

export function bakeGroundField(elements: OsmElement[], project: Project): GroundField {
  const n = FIELD_SIZE, texel = FIELD_TEXEL, half = FIELD_HALF_SPAN;
  const vehicleNodes = new Map<number, number>(), crossingNodes = new Set<number>();
  const majors: MajorWay[] = [], minorSegments: Segment[] = [], walkSegments: Segment[] = [], cycleSegments: Segment[] = [];
  const islandSegments: Segment[] = [], islandAreas: Point[][][] = [], plazas: Point[][][] = [], viaductSegments: Segment[] = [];
  const crossings: Crossing[] = [], crossingWays: Point[][] = [];
  /** half는 골목 차도의 반폭. 큰길은 0으로 두고 포장이 끝나는 곳까지 잰다. */
  const vehicleWays: { nodes: number[]; points: Point[]; half: number }[] = [];
  const drafts: Draft[] = [], footpaths: Point[][] = [];
  const toPoints = (geometry: OsmPoint[]) => geometry.map(({ lon, lat }): Point => project(lon, lat));
  const marked = (tags: Record<string, string>) =>
    tags.crossing !== "unmarked" && tags.crossing !== "no" && tags["crossing:markings"] !== "no";

  for (const element of elements) {
    const tags = element.tags ?? {}, kind = tags.highway;
    if (element.type === "way" && tags.railway && tags.bridge && element.geometry && element.geometry.length > 1) {
      viaductSegments.push(...segments(toPoints(element.geometry), -1, 0));
    }
    if (!kind || !grounded(tags)) continue;
    if (element.type === "relation") {
      if (kind !== "pedestrian" || tags.type !== "multipolygon") continue;
      const rings = closeRings((element.members ?? []).filter(member => (member.geometry?.length ?? 0) > 1).map(member => toPoints(member.geometry!)));
      if (rings.length) plazas.push(rings);
      continue;
    }
    if (element.type !== "way" || !element.nodes || !element.geometry || element.geometry.length < 2) continue;
    const line = toPoints(element.geometry), base = kind.replace("_link", "");
    const ring = element.nodes[0] === element.nodes[element.nodes.length - 1] && line.length >= 4;
    if (MAJOR.has(base)) {
      const nodes = [...element.nodes];
      if (tags.oneway === "-1") { line.reverse(); nodes.reverse(); }
      const oneway = tags.oneway === "yes" || tags.oneway === "-1" || tags.junction === "roundabout";
      const lanes = base === "busway" ? (oneway ? 1 : 2) : taggedLanes(tags, oneway);
      drafts.push({ tags, kind, line, nodes, lanes, oneway, key: `${base}|${tags.name ?? ""}|${oneway}` });
    } else if (MINOR.has(kind)) {
      minorSegments.push(...segments(line, -1, minorHalf(kind, tags)));
      vehicleWays.push({ nodes: element.nodes, points: line, half: minorHalf(kind, tags) });
      for (const node of element.nodes) vehicleNodes.set(node, (vehicleNodes.get(node) ?? 0) + 1);
    } else if (kind === "cycleway") {
      if (tags.cycleway !== "crossing") cycleSegments.push(...segments(line, -1, 1.2));
    } else if (kind === "platform") {
      // 도로 가운데 놓인 버스 승강장. 차도에서 도려내 연석과 보도블록이 드러나게 한다.
      if (ring) islandAreas.push([line]); else islandSegments.push(...segments(line, -1, PLATFORM_HALF));
    } else if (WALK.has(kind)) {
      if (tags.footway === "crossing" || tags.crossing) {
        for (const node of element.nodes) crossingNodes.add(node);
        if (marked(tags)) crossingWays.push(line);
      } else if (ring && kind === "pedestrian" && tags.area === "yes") {
        plazas.push([line]);
      } else {
        walkSegments.push(...segments(line, -1, kind === "pedestrian" ? 2.5 : kind === "steps" ? 1.2 : 1.5));
        footpaths.push(line);
      }
    }
  }

  const halvedWays = halveSharedTotals(drafts);
  // 차로 수가 없는 길은 같은 이름·같은 방향 구성인 길의 값을 길이로 가중한 중앙값으로 채우고, 그것도 없으면 등급별 기본값을 쓴다.
  const known = new Map<string, { lanes: number; len: number }[]>();
  for (const draft of drafts) {
    if (!draft.lanes || !draft.tags.name) continue;
    const list = known.get(draft.key), entry = { lanes: draft.lanes, len: length(draft.line) };
    if (list) list.push(entry); else known.set(draft.key, [entry]);
  }
  const inferred = (key: string) => {
    const list = known.get(key);
    if (!list) return 0;
    list.sort((p, q) => p.lanes - q.lanes);
    let run = 0;
    const middle = list.reduce((sum, entry) => sum + entry.len, 0) / 2;
    for (const entry of list) { run += entry.len; if (run >= middle) return entry.lanes; }
    return 0;
  };
  let inferredWays = 0;
  for (const draft of drafts) {
    const { tags, kind, oneway } = draft, link = kind.endsWith("_link"), base = kind.replace("_link", ""), bus = base === "busway";
    let lanes = draft.lanes;
    if (!lanes) {
      lanes = inferred(draft.key);
      if (lanes) inferredWays++;
      else lanes = link ? 1 : base === "tertiary" ? 2 : oneway ? (base === "secondary" ? 2 : 3) : 4;
    }
    const back = oneway ? 0 : Math.min(lanes, Number.parseInt(tags["lanes:backward"] ?? "") || Math.floor(lanes / 2));
    // 보도 폭은 OSM에 없어 등급별 가정값이다. 건물 레이어가 위에 그려져 실제 건물선에서 잘린다.
    const band = bus || base === "motorway" ? 0 : link ? 2.5 : base === "primary" || base === "trunk" ? 5 : base === "secondary" ? 4.5 : 3.5;
    const busLanes = oneway && !bus ? (tags["bus:lanes"] ?? "").split("|") : [];
    majors.push({
      points: draft.line, first: draft.nodes[0], last: draft.nodes[draft.nodes.length - 1],
      half: bus ? BUS_HALF * (oneway ? 1 : 2) : lanes * LANE_WIDTH / 2 + GUTTER,
      road: { lanes, back, oneway, band, fillet: link ? 3 : FILLET, bus, chain: 0,
        busLeft: busLanes.length > 1 && busLanes[0] === "designated", busRight: busLanes.length > 1 && busLanes[busLanes.length - 1] === "designated" },
      v0: 0, visited: false,
    });
    vehicleWays.push({ nodes: draft.nodes, points: [...draft.line], half: 0 });
    for (const node of draft.nodes) vehicleNodes.set(node, (vehicleNodes.get(node) ?? 0) + 1);
  }

  chain(majors);
  const ends = new Map<number, { way: MajorWay; atEnd: boolean }[]>();
  for (const way of majors) for (const atEnd of [false, true]) {
    const node = atEnd ? way.last : way.first, list = ends.get(node);
    if (list) list.push({ way, atEnd }); else ends.set(node, [{ way, atEnd }]);
  }
  // 한 점에서 나란히 이어지거나 갈라지는 길 가운데 가장 넓은 폭. OSM은 갈림길을 중심선 한 점에서 벌리므로
  // 각자 폭만 쓰면 갈라지는 자리에서 차도가 잘록해진다.
  const joint = (way: MajorWay, atEnd: boolean) => {
    const [dx, dz] = direction(way.points, atEnd);
    let widest = 0, aligned = false;
    for (const other of ends.get(atEnd ? way.last : way.first) ?? []) {
      if (other.way === way) continue;
      const [ox, oz] = direction(other.way.points, other.atEnd);
      if (Math.abs(dx * ox + dz * oz) < Math.cos(40 * Math.PI / 180)) continue;
      aligned = true; widest = Math.max(widest, other.way.half);
    }
    return { grow: Math.max(0, widest - way.half), aligned };
  };
  const majorSegments: Segment[] = [], roads: Road[] = [], roadStart: number[] = [];
  for (const way of majors) {
    const head = joint(way, false), tail = joint(way, true);
    roads.push(way.road); roadStart.push(way.v0);
    majorSegments.push(...segments(way.points, roads.length - 1, way.half, {
      // 버스 길은 일반 차도에서 갈라져 나와도 제 폭을 지킨다.
      grow0: way.road.bus ? 0 : head.grow, grow1: way.road.bus ? 0 : tail.grow,
      flat0: !head.aligned && (vehicleNodes.get(way.first) ?? 0) > 1,
      flat1: !tail.aligned && (vehicleNodes.get(way.last) ?? 0) > 1,
    }));
  }

  const onMajor = (px: number, pz: number) => majorSegments.some(segment => ribbon(segment, px, pz) < 0);
  const onMinor = (px: number, pz: number) => minorSegments.some(segment => ribbon(segment, px, pz) < 0);
  /** (x, z)에서 (dx, dz) 방향으로 포장이 이어지는 거리. bridge(m) 이하의 틈 너머에 큰길 차도가 다시 나오면 이어서 잰다. */
  const pavedRun = (x: number, z: number, dx: number, dz: number, limit: number, bridge: number) => {
    let r = 0, gap = 0;
    while (r + gap < limit) {
      const px = x + dx * (r + gap + 0.5), pz = z + dz * (r + gap + 0.5);
      if (onMajor(px, pz) || (gap === 0 && onMinor(px, pz))) { r += gap + 0.5; gap = 0; }
      else if ((gap += 0.5) > bridge) break;
    }
    return r;
  };
  // 횡단보도 길은 보도가 아니라 차도 안에서 끝나기도 한다. 띠가 차도 중간에서 끊기지 않게 포장이 끝나는 곳까지 늘린다.
  for (const line of crossingWays) {
    for (const atEnd of [false, true]) {
      const [dx, dz] = direction(line, atEnd), sign = atEnd ? 1 : -1, [x, z] = line[atEnd ? line.length - 1 : 0];
      const run = pavedRun(x, z, dx * sign, dz * sign, 6, 0);
      if (run > 0) line[atEnd ? line.length - 1 : 0] = [x + dx * sign * (run + 0.4), z + dz * sign * (run + 0.4)];
    }
    const wide = length(line) > 14;
    let s = 0;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], [bx, bz] = line[i], len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      crossings.push({ ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, s0: s, wide });
      s += len;
    }
  }
  // 길로 그려지지 않은 횡단보도 노드는 그 지점에서 차도를 가로지르는 선으로 만든다.
  // 차로마다 따로 그려진 길도 있어 길 하나의 폭이 아니라 포장이 끝나는 곳까지 늘린다.
  const covered = (x: number, z: number) => crossings.some(line => {
    const rx = x - line.ax, rz = z - line.az, t = rx * line.dx + rz * line.dz;
    return Math.abs(rz * line.dx - rx * line.dz) < 4 && t > -2 && t < line.len + 2;
  });
  for (const node of elements) {
    if (node.type !== "node" || node.tags?.highway !== "crossing" || crossingNodes.has(node.id) || !marked(node.tags)) continue;
    const way = vehicleWays.find(candidate => candidate.nodes.includes(node.id));
    if (!way) continue;
    const at = way.nodes.indexOf(node.id), from = way.points[Math.max(0, at - 1)], to = way.points[Math.min(way.points.length - 1, at + 1)];
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1, nx = -(to[1] - from[1]) / len, nz = (to[0] - from[0]) / len;
    const [cx, cz] = way.points[at];
    // 방향별 차도마다 같은 횡단보도 노드가 하나씩 있다. 이미 그 자리를 지나는 선이 있으면 겹쳐 만들지 않는다.
    if (covered(cx, cz)) continue;
    // 골목 어귀의 횡단보도는 그 골목 폭만큼만 긋는다. 포장을 따라 늘리면 맞닿은 큰길 차로를 타고 수십 미터를 달린다.
    const left = (way.half || pavedRun(cx, cz, -nx, -nz, 40, MEDIAN)) + 0.4, right = (way.half || pavedRun(cx, cz, nx, nz, 40, MEDIAN)) + 0.4;
    crossings.push({ ax: cx - nx * left, az: cz - nz * left, dx: nx, dz: nz, len: left + right, s0: 0, wide: left + right > 14 });
  }

  const majorAt = grid(majorSegments, s => s.half + Math.max(s.grow0, s.grow1) + FIELD_CAP.major + 1), minorAt = grid(minorSegments, s => s.half + FIELD_CAP.minor + 1);
  const walkAt = grid(walkSegments, s => s.half + FIELD_CAP.walk + 1), cycleAt = grid(cycleSegments, s => s.half + FIELD_CAP.cycle + 1);
  const crossingAt = grid(crossings, () => FIELD_CAP.crossing + 1), islandAt = grid(islandSegments, s => s.half + FIELD_CAP.island + 1);
  const viaductAt = grid(viaductSegments, () => VIADUCT_REACH + 1);
  // 일반 차로를 비스듬히 가로지르는 버스 길 토막에는 붉은 포장과 파란 선을 두지 않는다. 실제로도 그 구간은 전용차로 표시 없이 차로만 바꾼다.
  const weaving = new Uint8Array(majorSegments.length);
  majorSegments.forEach((segment, index) => {
    if (!roads[segment.road].bus) return;
    const mx = segment.ax + segment.dx * segment.len / 2, mz = segment.az + segment.dz * segment.len / 2;
    let closest = 4, skew = 0;
    for (const k of majorAt(mx, mz)) {
      const other = majorSegments[k];
      if (roads[other.road].bus) continue;
      const distance = ribbon(other, mx, mz);
      if (distance < closest) { closest = distance; skew = Math.abs(segment.dx * other.dz - segment.dz * other.dx); }
    }
    if (skew > BUS_SKEW) weaving[index] = 1;
  });
  const a = new Float32Array(n * n * 4), b = new Float32Array(n * n * 4), c = new Float32Array(n * n * 4);
  const d = new Float32Array(n * n * 4), e = new Float32Array(n * n * 2), island = new Float32Array(n * n).fill(FIELD_CAP.island);
  const zone = new Uint8Array(n * n), inside = new Uint8Array(n * n);
  const distances = new Float32Array(256), laterals = new Float32Array(256), pasts = new Uint8Array(256);
  const roadOf = new Int16Array(n * n).fill(-1), tarmac = new Uint8Array(n * n), reserved = new Uint8Array(n * n);
  const nearest = (list: Segment[], cells: number[], px: number, pz: number, cap: number) => {
    let best = cap;
    for (let k = 0; k < cells.length; k++) {
      const distance = ribbon(list[cells[k]], px, pz);
      if (distance < best) best = distance;
    }
    return best;
  };

  for (let row = 0; row < n; row++) {
    const pz = -half + (row + 0.5) * texel;
    for (let column = 0; column < n; column++) {
      const px = -half + (column + 0.5) * texel, i = row * n + column, o = i * 4;
      let major: number = FIELD_CAP.major, side: number = FIELD_CAP.side, bus: number = FIELD_CAP.bus;
      let lateral = 0, along = 0, best: Segment | undefined, past = false;
      const candidates = majorAt(px, pz), count = Math.min(candidates.length, distances.length);
      for (let k = 0; k < count; k++) {
        const segment = majorSegments[candidates[k]], road = roads[segment.road], distance = distances[k] = ribbon(segment, px, pz);
        laterals[k] = hitLateral; pasts[k] = hitPast ? 1 : 0;
        if (distance - road.band < side) side = distance - road.band;
        if (road.bus && !weaving[candidates[k]] && distance < bus) bus = distance;
        if (distance < major) { major = distance; lateral = hitLateral; along = roadStart[segment.road] + hitAlong; best = segment; past = hitPast; }
      }
      let lanes = 0, back = 0, oneway = 0, junction = false, seam: number = FIELD_CAP.seam, kind = 0;
      if (viaductSegments.length && nearest(viaductSegments, viaductAt(px, pz), px, pz, VIADUCT_REACH) < VIADUCT_REACH) reserved[i] = 1;
      if (best) {
        const road = roads[best.road];
        lanes = road.lanes; back = road.back; oneway = road.oneway ? 1 : 0;
        kind = (road.busLeft ? FIELD_KIND.busLeft : 0) + (road.busRight ? FIELD_KIND.busRight : 0);
        let crossed: number = FIELD_CAP.major, beside: number = FIELD_CAP.major, neighbour: Segment | undefined, besideLateral = 0, besidePast = false;
        let fill: number = FIELD_CAP.major;
        for (let k = 0; k < count; k++) {
          const segment = majorSegments[candidates[k]];
          if (Math.abs(best.dx * segment.dz - best.dz * segment.dx) < 0.5) {
            // 나란히 놓인 다른 묶음의 길. 둘의 거리가 같아지는 선이 두 차도의 경계다.
            if (roads[segment.road].chain !== road.chain && distances[k] < beside) {
              beside = distances[k]; neighbour = segment; besideLateral = laterals[k]; besidePast = pasts[k] === 1;
            }
            continue;
          }
          if (distances[k] < crossed) crossed = distances[k];
          // 서로 다른 방향의 큰길이 겹치는 곳이 교차로 안쪽이다.
          if (distances[k] < 0.5 && major < 0.5 && segment.road !== best.road) junction = true;
        }
        if (neighbour) {
          const heading = best.dx * neighbour.dx + best.dz * neighbour.dz;
          const apart = (beside - major) / 2, facing = heading < -0.7 && road.oneway && roads[neighbour.road].oneway;
          // 경계 양쪽에서 부호가 반대가 되어야 보간한 값이 0을 깨끗이 지난다.
          seam = (best.dx * SEAM_AXIS[0] + best.dz * SEAM_AXIS[1] < 0 ? -1 : 1) * Math.min(FIELD_CAP.seam, apart);
          // 두 차도 사이에 낀 자리인지(각 중심선에서 이 텍셀로 향하는 방향이 서로 반대).
          const between = (lateral < 0 ? -1 : 1) * (besideLateral < 0 ? -1 : 1) * heading < 0;
          // 중앙선은 두 중심선 사이에만 긋는다. 한 점에서 갈라지는 두 길은 바깥쪽에서도 거리가 거의 같아 갈림점을 가로지르는 선이 생긴다.
          // 한쪽 길이 끝난 자리 너머에서도 가장 가까운 길이 진행 방향으로 바뀌어 부호가 뒤집히므로 긋지 않는다.
          if (facing && between && apart < 3 && !past && !besidePast) kind += FIELD_KIND.opposing;
          // 사이에 낀 자리는 틈 폭이 한도보다 좁으면 차도로 메운다.
          // 틈 폭에서 한도를 뺀 값은 차도 안쪽에서도 이어지므로, 틈과 맞닿은 가장자리에 연석이나 물때가 남지 않는다.
          const reach = facing || road.bus || roads[neighbour.road].bus ? MEDIAN : GAP;
          if (between && major + beside < reach && !reserved[i]) fill = (major + beside - reach) / 2;
        }
        if (crossed < FIELD_CAP.major) major = roundUnion(major, crossed, road.fillet);
        if (fill < major) major = fill;
      }

      // 띠를 네모나게 자르려고 선에 수직인 거리와 선 끝 너머 거리를 따로 둔다. 둘 다 닿는 범위 끝에서 상한값으로 이어진다.
      let nearestLine: number = FIELD_CAP.crossing, across: number = FIELD_CAP.crossing, beyond: number = FIELD_CAP.crossing;
      let crossingAlong = 0, wide = 0, upstream = 1, alongside = false;
      const lines = crossingAt(px, pz);
      for (let k = 0; k < lines.length; k++) {
        const line = crossings[lines[k]], rx = px - line.ax, rz = pz - line.az;
        const t = rx * line.dx + rz * line.dz, offset = rz * line.dx - rx * line.dz;
        const over = t < 0 ? -t : t > line.len ? t - line.len : 0, distance = Math.sqrt(offset * offset + over * over);
        if (distance >= nearestLine) continue;
        nearestLine = distance; across = Math.abs(offset); beyond = over; crossingAlong = line.s0 + t; wide = line.wide ? 1 : 0;
        // 가장 가까운 큰길의 진행 방향으로 볼 때 차가 다가오는 쪽인지. 정지선을 그 쪽에만 둔다.
        const turn = best ? best.dz * line.dx - best.dx * line.dz : 1;
        upstream = turn * offset > 0 ? 0 : 1;
        // 옆길을 건너는 횡단보도는 이 길과 나란하다. 그 옆 차로에 정지선이 생기지 않게 표시해 둔다.
        alongside = Math.abs(turn) < 0.5;
      }
      if (alongside) kind += FIELD_KIND.alongside;
      if (junction) inside[i] = 1;
      if (best && major < 1) roadOf[i] = best.road;
      if (major < 0) tarmac[i] = 1;
      if (major < 0.5 && beyond < 0.6 && across < (wide ? 3 : 2) + 3) zone[i] = 1;
      if (islandSegments.length) island[i] = nearest(islandSegments, islandAt(px, pz), px, pz, FIELD_CAP.island);

      const phase = along / ALONG_PERIOD * Math.PI * 2;
      a[o] = major; a[o + 1] = lateral; a[o + 2] = Math.cos(phase); a[o + 3] = Math.sin(phase);
      b[o] = nearest(minorSegments, minorAt(px, pz), px, pz, FIELD_CAP.minor); b[o + 1] = side;
      b[o + 2] = nearest(walkSegments, walkAt(px, pz), px, pz, FIELD_CAP.walk);
      b[o + 3] = nearest(cycleSegments, cycleAt(px, pz), px, pz, FIELD_CAP.cycle);
      c[o] = across; c[o + 1] = beyond; c[o + 2] = crossingAlong;
      c[o + 3] = lanes + back * FIELD_META.back + oneway * FIELD_META.oneway + wide * FIELD_META.wide + upstream * FIELD_META.upstream;
      d[o + 2] = seam; d[o + 3] = kind;
      e[i * 2] = FIELD_CAP.plaza; e[i * 2 + 1] = bus;
    }
  }

  // 나란하지 않게 만나는 길 사이에 남는 좁은 틈도 포장으로 메운다. 틈 안과 그 가장자리 1.5m는 차도 안쪽 값으로 민다.
  const sealed = close(tarmac, n, GAP / 2 / texel), gap = new Uint8Array(n * n);
  let gapTexels = 0;
  for (let i = 0; i < gap.length; i++) { gap[i] = sealed[i] && !tarmac[i] && !reserved[i] ? 1 : 0; gapTexels += gap[i]; }
  if (gapTexels) {
    const toGap = distanceTo(gap, n);
    for (let i = 0; i < gap.length; i++) {
      const depth = 1.5 - toGap[i] * texel;
      if (sealed[i] && depth > 0 && a[i * 4] > -depth) a[i * 4] = -depth;
    }
  }
  // 차도에 둘러싸인 작은 땅은 교통섬이다. 보도 띠가 닿지 않는 안쪽까지 보도블록으로 채운다.
  const seen = new Uint8Array(n * n), refuge = new Uint8Array(n * n), stack: number[] = [], members: number[] = [];
  let trafficIslands = 0;
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || sealed[start]) continue;
    let open = false;
    members.length = 0; stack.push(start); seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!, column = i % n, row = (i - column) / n;
      members.push(i);
      if (column === 0 || row === 0 || column === n - 1 || row === n - 1) open = true;
      for (const j of [column > 0 ? i - 1 : -1, column < n - 1 ? i + 1 : -1, row > 0 ? i - n : -1, row < n - 1 ? i + n : -1]) {
        if (j >= 0 && !seen[j] && !sealed[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (open || members.length * texel * texel > ISLAND_AREA) continue;
    trafficIslands++;
    for (const i of members) refuge[i] = 1;
  }
  if (trafficIslands) {
    // 섬을 차도 밑으로 1.5m 넓혀 깐다. 보이는 가장자리는 매끈한 차도 거리장이 정하고, 텍셀 단위 윤곽의 울퉁불퉁함은 아스팔트에 덮인다.
    const toRefuge = distanceTo(refuge, n);
    for (let i = 0; i < toRefuge.length; i++) {
      const distance = toRefuge[i] * texel - 1.5;
      if (distance < b[i * 4 + 1]) b[i * 4 + 1] = distance;
    }
  }
  for (const rings of islandAreas) stampArea(rings, FIELD_CAP.island, (i, distance) => { if (distance < island[i]) island[i] = distance; });
  for (let i = 0; i < island.length; i++) {
    if (-island[i] > a[i * 4]) a[i * 4] = -island[i];
    // 승강장이 메운 틈 위에 놓이면 보도 띠가 닿지 않는다. 승강장과 그 연석 자리는 보도블록으로 덮는다.
    if (island[i] - 0.25 < b[i * 4 + 1]) b[i * 4 + 1] = island[i] - 0.25;
  }
  for (const rings of plazas) stampArea(rings, FIELD_CAP.plaza, (i, distance) => { if (distance < e[i * 2]) e[i * 2] = distance; });

  // 방향별로 나뉜 차도가 만나면 겹치는 자리가 여러 조각으로 흩어진다. 조각 사이를 메워 교차로 한 덩어리로 만든다.
  const junctions = close(inside, n, 10 / texel);
  for (let i = 0; i < junctions.length; i++) { junctions[i] &= sealed[i]; zone[i] |= junctions[i]; }
  // 횡단보도와 교차로 사이, 교차로와 교차로 사이의 짧은 구간에 차선 토막이 남지 않게 20m 이하 틈을 메운 뒤 거리를 잰다.
  const closed = close(zone, n, 10 / texel);
  let zoneTexels = 0;
  for (let i = 0; i < closed.length; i++) zoneTexels += closed[i];
  // 가장 가까운 길이 바뀌는 경계에서는 좌우 위치와 차로 수가 뛰어, 보간한 값이 없는 차선을 만든다. 그 텍셀에는 차선을 긋지 않는다.
  const lanesOf = (i: number) => c[i * 4 + 3] % FIELD_META.wide;
  const cut = (i: number, j: number) => {
    if (roadOf[i] < 0 || roadOf[j] < 0 || roadOf[i] === roadOf[j]) return;
    if (Math.abs(a[i * 4 + 1] - a[j * 4 + 1]) < 1 && lanesOf(i) === lanesOf(j)) return;
    closed[i] = closed[j] = 1;
  };
  for (let row = 0; row < n - 1; row++) for (let column = 0; column < n - 1; column++) {
    const i = row * n + column;
    cut(i, i + 1); cut(i, i + n); cut(i, i + n + 1); cut(i + 1, i + n);
  }
  const toZone = distanceTo(closed, n), toJunction = distanceTo(junctions, n);
  for (let i = 0; i < toZone.length; i++) {
    d[i * 4] = Math.min(FIELD_CAP.zone, toZone[i] * texel);
    d[i * 4 + 1] = Math.min(FIELD_CAP.zone, toJunction[i] * texel);
  }

  let grainX = 0, grainZ = 0;
  for (const segment of majorSegments) {
    const angle = Math.atan2(segment.dz, segment.dx) * 4;
    grainX += Math.cos(angle) * segment.len; grainZ += Math.sin(angle) * segment.len;
  }

  return { size: n, halfSpan: half, a, b, c, d, e, grain: Math.atan2(grainZ, grainX) / 4, footpaths, stats: {
    majorWays: majors.length, chained: majors.filter(way => way.prev).length, majorSegments: majorSegments.length,
    busWays: majors.filter(way => way.road.bus).length, inferredWays, halvedWays,
    minorSegments: minorSegments.length, walkSegments: walkSegments.length, cycleSegments: cycleSegments.length,
    crossings: crossings.length, plazas: plazas.length, islands: islandAreas.length + islandSegments.length, trafficIslands, zoneTexels, gapTexels,
  } };
}
