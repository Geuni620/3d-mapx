// OSM 도로 표기의 뜻 풀이. 바닥 굽기(ground-field.ts)와 자료 조각을 만드는 스크립트(scripts/generate-ground-tiles.mjs)가 함께 쓴다.
// 스크립트가 Node에서 이 파일을 그대로 불러 쓰므로 다른 모듈을 들이지 않는다.
// 차로 수 추정과 길 잇기는 둘레의 길을 함께 봐야 정해진다. 조각마다 따로 정하면 조각 경계에서 차도 폭과 차선이 어긋나므로
// 스크립트가 수도권 전체를 놓고 한 번 정해 조각에 실어 보낸다(OsmElement.road).

export type Tags = Record<string, string>;
export type Point = [number, number];

export const LANE_WIDTH = 3.1;
export const MAJOR = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "busway"]);
export const MINOR = new Set(["residential", "unclassified", "living_street", "service", "road"]);
export const WALK = new Set(["footway", "pedestrian", "path", "steps"]);

const GUTTER = 0.45;
const FILLET = 5;
const BUS_HALF = 1.75;
/** 마주 보는 짝 차도와의 간격이 표기 차로 폭 합의 이 비율에 못 미치면 양방향 합계를 적은 것으로 본다. */
const TWIN_FIT = 2 / 3;
/** 짝 차도를 찾는 거리(m). 서울에서 가장 넓은 길도 방향별 중심선은 이보다 가깝다. */
const TWIN_REACH = 45;

/** 스크립트가 미리 정해 둔 큰길 한 토막의 값. */
export interface PlacedRoad {
  /** 양방향 합계 표기와 빈 표기를 풀어 정한 차로 수. */
  lanes: number;
  /** 앞뒤 길과 방향을 맞추려고 뒤집어 읽는다. */
  flip: boolean;
  /** 이어진 길 묶음의 처음부터 이 길 시작까지의 거리(m). */
  v0: number;
  /** 이어진 길 묶음의 번호. */
  chain: number;
}

export interface Road {
  lanes: number; back: number; oneway: boolean; band: number; fillet: number;
  /** 중앙버스전용차로처럼 따로 그려진 버스 길. */
  bus: boolean;
  busLeft: boolean; busRight: boolean;
  /** 이어진 길 묶음의 번호. 같은 묶음끼리는 경계선을 긋지 않는다. */
  chain: number;
}

export interface MajorWay {
  points: Point[]; first: number; last: number; half: number; road: Road;
  prev?: MajorWay; next?: MajorWay; v0: number; visited: boolean;
  /** 잇는 과정에서 뒤집혔는지. */
  flipped: boolean;
}

export interface Draft { tags: Tags; kind: string; line: Point[]; nodes: number[]; lanes: number; oneway: boolean; key: string }

export function grounded(tags: Tags) {
  // 역사 건물 아래를 지나는 building_passage는 지표 도로다.
  return tags.tunnel !== "yes" && !tags.bridge && !tags.indoor
    && Number(tags.layer ?? 0) === 0 && Number(tags.level ?? 0) === 0;
}

/** 차선을 긋지 않는 골목 차도의 반폭(m). 폭 표기가 드물어 종류별 가정값이다. */
export function minorHalf(kind: string, tags: Tags) {
  if (kind === "service") return tags.service === "parking_aisle" || tags.service === "driveway" ? 1.7 : 2.1;
  return Number.parseInt(tags.lanes ?? "") >= 2 ? 3.3 : 2.7;
}

export function pathLength(points: Point[]) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return total;
}

export function direction(points: Point[], atEnd: boolean): Point {
  const a = atEnd ? points[points.length - 2] : points[0], b = atEnd ? points[points.length - 1] : points[1];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
}

/** 차로 수 표기. 일방 차도에 7차로 이상이면 양방향 합계를 적은 것으로 보고 절반으로 줄인다. */
function taggedLanes(tags: Tags, oneway: boolean) {
  const lanes = Number.parseInt(tags.lanes ?? "") || 0;
  return Math.min(15, oneway && lanes > 6 ? Math.ceil(lanes / 2) : lanes);
}

/** 큰길 한 토막을 읽는다. line과 nodes는 그린 방향 그대로 받아 일방통행 표기에 맞춰 돌려 둔다. lanes가 0이면 표기가 없는 길이다. */
export function draftOf(tags: Tags, line: Point[], nodes: number[]): Draft {
  const kind = tags.highway, base = kind.replace("_link", "");
  if (tags.oneway === "-1") { line.reverse(); nodes.reverse(); }
  const oneway = tags.oneway === "yes" || tags.oneway === "-1" || tags.junction === "roundabout";
  const lanes = base === "busway" ? (oneway ? 1 : 2) : taggedLanes(tags, oneway);
  return { tags, kind, line, nodes, lanes, oneway, key: `${base}|${tags.name ?? ""}|${oneway}` };
}

/**
 * 방향별로 나눠 그린 큰길인데 차로 수는 양방향 합계로 적힌 길을 찾아 절반으로 줄인다(노원 동일로의 lanes=6).
 * 표기대로라면 두 차도의 중심선은 차로 폭 합만큼 떨어져 있어야 하는데, 합계를 적은 길은 그 절반쯤만 떨어져 있다.
 * 교차로 어귀처럼 두 선이 잠깐 붙는 토막에 휘둘리지 않게, 이름과 표기가 같은 길을 묶어 길이로 가중한 중앙값으로 판단한다.
 */
export function halveSharedTotals(drafts: Draft[]) {
  const twins = drafts.filter(draft => draft.oneway && draft.tags.name && !draft.kind.endsWith("_link") && !draft.kind.startsWith("busway"));
  // 짝은 이름이 같은 길에서만 찾는다. 길이 많은 곳에서 모든 길을 훑지 않게 이름별로 묶어 둔다.
  const named = new Map<string, Draft[]>();
  for (const draft of twins) {
    const list = named.get(draft.tags.name);
    if (list) list.push(draft); else named.set(draft.tags.name, [draft]);
  }
  const groups = new Map<string, { ratio: number; weight: number }[]>();
  for (const draft of twins) {
    if (draft.lanes < 2) continue;
    const others = named.get(draft.tags.name)!;
    for (let i = 1; i < draft.line.length; i++) {
      const [ax, az] = draft.line[i - 1], [bx, bz] = draft.line[i], len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len, steps = Math.max(1, Math.round(len / 5));
      for (let step = 0; step < steps; step++) {
        const t = (step + 0.5) / steps * len, px = ax + dx * t, pz = az + dz * t;
        let gap = TWIN_REACH, lanes = 0;
        for (const other of others) {
          if (other === draft) continue;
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

/** 차로 수 표기도, 값을 빌릴 같은 길도 없을 때 쓰는 등급별 기본값. */
export function defaultLanes(draft: Draft) {
  const { kind, oneway } = draft, base = kind.replace("_link", "");
  return kind.endsWith("_link") ? 1 : base === "tertiary" ? 2 : oneway ? (base === "secondary" ? 2 : 3) : 4;
}

/** 길이로 가중한 차로 수의 중앙값. 근거가 없으면 0이다. */
export function medianLanes(list: { lanes: number; len: number }[]) {
  list.sort((p, q) => p.lanes - q.lanes);
  let run = 0;
  const middle = list.reduce((sum, entry) => sum + entry.len, 0) / 2;
  for (const entry of list) { run += entry.len; if (run >= middle) return entry.lanes; }
  return 0;
}

/** 차로 수가 없는 길은 같은 이름·같은 방향 구성인 길의 값을 길이로 가중한 중앙값으로 채우고, 그것도 없으면 등급별 기본값을 쓴다. 추정으로 채운 길의 수를 돌려준다. */
export function fillLanes(drafts: Draft[]) {
  const known = new Map<string, { lanes: number; len: number }[]>();
  for (const draft of drafts) {
    if (!draft.lanes || !draft.tags.name) continue;
    const list = known.get(draft.key), entry = { lanes: draft.lanes, len: pathLength(draft.line) };
    if (list) list.push(entry); else known.set(draft.key, [entry]);
  }
  let inferredWays = 0;
  const filled: [Draft, number][] = [];
  for (const draft of drafts) {
    if (draft.lanes) continue;
    let lanes = medianLanes(known.get(draft.key) ?? []);
    if (lanes) inferredWays++;
    else lanes = defaultLanes(draft);
    filled.push([draft, lanes]);
  }
  // 추정값이 다른 길의 근거로 다시 쓰이지 않게 마지막에 한꺼번에 적는다.
  for (const [draft, lanes] of filled) draft.lanes = lanes;
  return inferredWays;
}

/** 차로 수가 정해진 큰길 토막을 차도 폭과 보도 폭을 가진 길로 만든다. */
export function majorWay(draft: Draft): MajorWay {
  const { tags, kind, oneway, lanes } = draft, link = kind.endsWith("_link"), base = kind.replace("_link", ""), bus = base === "busway";
  const back = oneway ? 0 : Math.min(lanes, Number.parseInt(tags["lanes:backward"] ?? "") || Math.floor(lanes / 2));
  // 보도 폭은 OSM에 없어 등급별 가정값이다. 건물 레이어가 위에 그려져 실제 건물선에서 잘린다.
  const band = bus || base === "motorway" ? 0 : link ? 2.5 : base === "primary" || base === "trunk" ? 5 : base === "secondary" ? 4.5 : 3.5;
  const busLanes = oneway && !bus ? (tags["bus:lanes"] ?? "").split("|") : [];
  return {
    points: draft.line, first: draft.nodes[0], last: draft.nodes[draft.nodes.length - 1],
    half: bus ? BUS_HALF * (oneway ? 1 : 2) : lanes * LANE_WIDTH / 2 + GUTTER,
    road: { lanes, back, oneway, band, fillet: link ? 3 : FILLET, bus, chain: 0,
      busLeft: busLanes.length > 1 && busLanes[0] === "designated", busRight: busLanes.length > 1 && busLanes[busLanes.length - 1] === "designated" },
    v0: 0, visited: false, flipped: false,
  };
}

/** 버스가 달릴 차로를 가진 길. line은 차로의 자리를 잰 방향으로 놓인 점이다. */
export interface BusLaneWay {
  line: Point[];
  /** line 방향으로 가는 버스가 탈 차로의 가로 자리(m, 그 방향의 오른쪽이 +). 그 방향으로 못 가는 길이면 NaN. */
  forward: number;
  /** 거꾸로 가는 버스가 탈 차로의 가로 자리. 부호 기준은 forward와 같다. */
  backward: number;
  /** 가운데 버스 차로를 달릴 때의 가로 자리. 중앙선 바로 옆 차로다. */
  forwardInner: number; backwardInner: number;
  /**
   * 앞 버스를 앞지를 때 넘어갈 수 있는 같은 방향 옆 차로의 수. 양수면 가는 방향의 왼쪽, 음수면 오른쪽에 있다.
   * 길가 차로에서는 왼쪽으로, 가운데 차로에서는 오른쪽으로 비킨다. 한 방향에 차로가 하나뿐이면 0이다.
   */
  forwardPass: number; backwardPass: number; forwardInnerPass: number; backwardInnerPass: number;
  /** 차도의 반폭(m). */
  half: number;
  /** 모퉁이에서 보도를 둥글린 반경(m). 골목은 둥글리지 않아 0이다. */
  fillet: number;
  major: boolean;
  /** 따로 그려진 버스 전용 길. 정류장 둘레에만 토막토막 있어, 이 길을 지나는 노선은 토막 사이에서도 가운데 차로를 달리는 것으로 본다. */
  median: boolean;
}

/** 골목에서 버스 한가운데를 차도 가장자리에서 이만큼(m) 띄운다. 버스 반폭 1.25m에 여유를 둔 값이다. */
const KERB_CLEARANCE = 1.5;
const NO_PASS = { forwardPass: 0, backwardPass: 0, forwardInnerPass: 0, backwardInnerPass: 0 };

/**
 * 길 하나에서 버스가 탈 차로의 자리를 정한다. 차도의 배치는 바닥을 굽는 쪽과 같다: 중심선 양쪽으로 (차로 수 × 차로 폭)의 절반씩이고,
 * 왼쪽에서 back번째 경계가 중앙선이다. line은 그린 방향 그대로 받는다(돌려 읽으면 그 자리에서 뒤집는다). 차가 다니지 않는 길이면 null이다.
 */
export function busLaneOf(tags: Tags, line: Point[], placed?: PlacedRoad): BusLaneWay | null {
  const kind = tags.highway;
  if (!kind || line.length < 2 || tags.area === "yes" || !grounded(tags)) return null;
  if (MAJOR.has(kind.replace("_link", ""))) {
    const draft = draftOf(tags, line, line.map((_, index) => index));
    if (placed) draft.lanes = placed.lanes;
    if (!draft.lanes) return null;
    const way = majorWay(draft);
    if (placed?.flip) flipWay(way);
    const { lanes, back, oneway, bus, busLeft } = way.road, edge = (lanes / 2 - 0.5) * LANE_WIDTH;
    // 버스 전용 길은 제 방향 쪽 절반의 한가운데를 달린다.
    if (bus) {
      const side = oneway ? 0 : way.half / 2;
      // 정류장 둘레에만 놓인 버스 전용 길은 승강장과 마주 오는 버스 차로 사이라 비킬 자리가 없다.
      return { line: way.points, half: way.half, fillet: 0, major: true, median: true, forward: side, backward: oneway ? Number.NaN : -side, forwardInner: side, backwardInner: oneway ? Number.NaN : -side, ...NO_PASS };
    }
    // 버스는 길가 차로를 탄다. 가운데 버스 차로가 표기된 일방 차도에서는 그 차로를 탄다.
    const forward = lanes - back < 1 ? Number.NaN : busLeft ? -edge : edge, backward = back < 1 ? Number.NaN : -edge;
    const centre = (back - lanes / 2) * LANE_WIDTH, ahead = Math.max(0, lanes - back - 1), behind = Math.max(0, back - 1);
    return {
      line: way.points, half: way.half, fillet: way.road.fillet, major: true, median: false, forward, backward,
      forwardInner: forward === forward ? centre + LANE_WIDTH / 2 : forward, backwardInner: backward === backward ? centre - LANE_WIDTH / 2 : backward,
      // 왼쪽 끝 차로(표기된 가운데 버스 차로)와 중앙선 옆 차로에서는 오른쪽 일반 차로로 비킨다.
      forwardPass: busLeft ? -ahead : ahead, backwardPass: behind, forwardInnerPass: -ahead, backwardInnerPass: -behind,
    };
  }
  if (!MINOR.has(kind) || tags.service === "parking_aisle" || tags.service === "driveway") return null;
  const oneway = tags.oneway === "yes" || tags.oneway === "-1" || tags.junction === "roundabout", half = minorHalf(kind, tags);
  if (tags.oneway === "-1") line.reverse();
  const side = Math.max(0, half - KERB_CLEARANCE);
  const forward = oneway ? 0 : side, backward = oneway ? Number.NaN : -side;
  return { line, half, fillet: 0, major: false, median: false, forward, backward, forwardInner: forward, backwardInner: backward, ...NO_PASS };
}

/** 길을 뒤집어 읽는다. 차선 좌우가 바뀌지 않게 반대 방향 차로 수도 함께 바꾼다. */
export function flipWay(way: MajorWay) {
  way.points.reverse(); [way.first, way.last] = [way.last, way.first];
  way.road = { ...way.road, back: way.road.lanes - way.road.back };
  way.flipped = !way.flipped;
}

/** 이어지는 길을 사슬로 묶어 진행 거리와 폭을 잇는다. 길마다 따로 두면 이음매에서 차선이 끊기고 폭 차이가 혹처럼 튀어나온다. */
export function chain(ways: MajorWay[]) {
  const heads = new Map<number, MajorWay[]>(), tails = new Map<number, MajorWay[]>();
  const index = (map: Map<number, MajorWay[]>, node: number, way: MajorWay) => {
    const list = map.get(node);
    if (list) list.push(way); else map.set(node, [way]);
  };
  for (const way of ways) { index(heads, way.first, way); index(tails, way.last, way); }
  const reverse = (way: MajorWay) => {
    tails.set(way.last, tails.get(way.last)!.filter(w => w !== way));
    heads.set(way.first, heads.get(way.first)!.filter(w => w !== way));
    flipWay(way);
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
      way.visited = true; way.v0 = v; way.road = { ...way.road, chain: chains }; v += pathLength(way.points);
    }
    chains++;
  }
  return chains;
}
