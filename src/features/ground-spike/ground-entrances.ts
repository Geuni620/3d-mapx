import type { GroundField } from "./ground-field";

// 역 출입구를 바닥에 맞춘다. OSM의 출입구 점과 도로 중심선은 서로 몇 미터씩 어긋나 있고 차도 폭도 추정이라,
// 그대로 두면 출입구 네 곳 가운데 한 곳꼴로 차도에 걸친다.

type Point = [number, number];

export interface EntranceSpot {
  id: string;
  /** 구역 기준점에서 잰 위치(m). x는 동쪽, z는 남쪽. */
  x: number;
  z: number;
  /** 등록된 계단 폭(m). */
  width: number;
  /** OSM에 그려진 캐노피의 바깥 고리(로컬 미터). 있으면 그 자리가 실제 출입구라 옮기지 않고 보도를 그 둘레까지 내민다. */
  canopy?: Point[];
}

/** 바닥에 맞춰 다시 정한 출입구의 자리와 방향. */
export interface EntrancePose {
  id: string;
  /** 출입구 상자의 중심(로컬 미터). */
  x: number;
  z: number;
  /**
   * 계단이 내려가는 변(역사 모형이 역 방위각대로 놓던 4.8m 변)이 놓일 방위각(도, 북에서 시계 방향).
   * 보도에서는 상자의 긴 변이 연석과 나란하도록, 섬에서는 승강장으로 이어진 길을 따르도록 정한다.
   */
  bearing: number;
  /** 원래 점에서 옮긴 거리(m). */
  distance: number;
}

/** 큰길에서 가장 깊은 자리가 이만큼 안 되는 땅은 차도 사이에 낀 띠(중앙분리대·교통섬)로 본다. 큰길 거리의 상한(8m) 바로 아래다. */
const DEEP = 7.5;
/** 이 거리 안에 설 보도가 없으면 도로 가운데 버스 승강장으로 나오는 출입구로 본다(잠실 2-1번, 서울역 9-1번). */
const MOVE_LIMIT = 15;
/** 이어진 길이 없는 가운데 출입구는 이 거리 안의 가장 가까운 섬이나 승강장까지 띠로 잇는다. */
const ISLAND_REACH = 6;
/** 역사 모형이 그리는 출입구 상자의 긴 변(m). station-map-geometry의 출입구 바닥판과 같은 값이다. */
const ENTRANCE_LENGTH = 4.8;
/** 건물 거리장의 한 칸(m)과 재는 상한(m). */
const BUILT_CELL = 1, BUILT_CAP = 6;
/** 상자와 연석 사이에 두는 여유(m). */
const KERB_MARGIN = 0.3;
/** 실측 캐노피가 선 출입구에서 이 거리 안에 보도가 있으면 그 보도를 캐노피 둘레까지 내민다. */
const KERB_REACH = 9;

/**
 * 출입구 상자의 긴 변과 짧은 변. 등록된 계단 폭이 4.8m보다 넓으면 폭 쪽이 긴 변이다(종로3가 12·13번은 10m가 넘는다).
 * 긴 변을 연석과 나란히 놓아야 넓은 출입구가 차도로 삐져나오지 않는다.
 */
function box(spot: EntranceSpot) {
  const across = spot.width + 0.38;
  return { long: Math.max(ENTRANCE_LENGTH, across), short: Math.min(ENTRANCE_LENGTH, across), turned: across > ENTRANCE_LENGTH };
}

/** 긴 변을 연석과 나란히 놓은 상자의 중심이 차도에서 떨어져야 하는 거리. 골목 차도 거리의 상한(3m)보다 작다. */
const clearance = (spot: EntranceSpot) => box(spot).short / 2 + KERB_MARGIN;

function survey(field: GroundField) {
  const n = field.size, half = field.halfSpan, texel = 2 * half / n, { a, b } = field;
  /** 차도 가장자리까지의 거리. 차도 안에서 음수다. */
  const paved = (i: number) => Math.min(a[i * 4], b[i * 4]);
  const cell = (v: number) => Math.floor((v + half) / texel), centre = (k: number) => -half + (k + 0.5) * texel;
  const clamp = (k: number) => Math.max(0, Math.min(n - 1, k));

  // 큰길 차도로 나뉜 땅 덩어리. 출입구는 깊은 자리가 있는 덩어리(블록)로만 옮긴다.
  let blocks: Uint8Array | undefined;
  const block = (i: number) => {
    if (!blocks) {
      blocks = new Uint8Array(n * n);
      const seen = new Uint8Array(n * n), stack: number[] = [], members: number[] = [];
      for (let start = 0; start < seen.length; start++) {
        if (seen[start] || a[start * 4] < 0) continue;
        let deep = false;
        members.length = 0; stack.push(start); seen[start] = 1;
        while (stack.length) {
          const j = stack.pop()!, column = j % n, row = (j - column) / n;
          members.push(j);
          if (a[j * 4] >= DEEP) deep = true;
          for (const k of [column > 0 ? j - 1 : -1, column < n - 1 ? j + 1 : -1, row > 0 ? j - n : -1, row < n - 1 ? j + n : -1]) {
            if (k >= 0 && !seen[k] && a[k * 4] >= 0) { seen[k] = 1; stack.push(k); }
          }
        }
        if (deep) for (const j of members) blocks[j] = 1;
      }
    }
    return blocks[i] === 1;
  };

  /** (x, z)에서 reach 안의 텍셀 가운데 조건에 맞고 가장 가까운 것. */
  const nearest = (x: number, z: number, reach: number, fits: (i: number) => boolean) => {
    let best = -1, distance = reach;
    const span = Math.ceil(reach / texel), column0 = cell(x), row0 = cell(z);
    for (let row = clamp(row0 - span); row <= clamp(row0 + span); row++) {
      for (let column = clamp(column0 - span); column <= clamp(column0 + span); column++) {
        const d = Math.hypot(centre(column) - x, centre(row) - z);
        if (d < distance && fits(row * n + column)) { distance = d; best = row * n + column; }
      }
    }
    return best < 0 ? undefined : { x: centre(best % n), z: centre(Math.floor(best / n)), index: best, distance };
  };

  /** 꺾은선 둘레 radius 안을 차도에서 도려내고 보도블록을 깐다. radius를 꼭짓점마다 주면 그 사이를 고르게 좁히거나 넓힌다. */
  const carve = (line: Point[], radius: number | number[]) => {
    const around = (k: number) => typeof radius === "number" ? radius : radius[k];
    for (let k = 1; k < line.length; k++) {
      const [ax, az] = line[k - 1], [bx, bz] = line[k], dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz;
      const from = around(k - 1), to = around(k), reach = Math.max(from, to) + 4;
      for (let row = clamp(cell(Math.min(az, bz) - reach)); row <= clamp(cell(Math.max(az, bz) + reach)); row++) {
        for (let column = clamp(cell(Math.min(ax, bx) - reach)); column <= clamp(cell(Math.max(ax, bx) + reach)); column++) {
          const px = centre(column) - ax, pz = centre(row) - az, t = length2 ? Math.max(0, Math.min(1, (px * dx + pz * dz) / length2)) : 0;
          const distance = Math.hypot(px - t * dx, pz - t * dz) - (from + (to - from) * t), o = (row * n + column) * 4;
          if (-distance > a[o]) a[o] = -distance;
          if (distance - 0.25 < b[o + 1]) b[o + 1] = distance - 0.25;
        }
      }
    }
  };

  const inside = (x: number, z: number) => { const column = cell(x), row = cell(z); return column >= 0 && row >= 0 && column < n && row < n; };
  const at = (x: number, z: number) => cell(z) * n + cell(x);

  /** (x, z)에서 radius 안에 차도가 있는지. 거리장은 골목 차도에서 3m까지만 재므로 그보다 먼 곳은 둘레의 점에서 다시 잰다. */
  const asphaltWithin = (x: number, z: number, radius: number) => {
    if (paved(at(x, z)) < Math.min(radius, 2.8)) return true;
    if (radius <= 2.8) return false;
    for (let k = 0; k < 16; k++) {
      const px = x + Math.cos(k * Math.PI / 8) * (radius - 2.5), pz = z + Math.sin(k * Math.PI / 8) * (radius - 2.5);
      if (inside(px, pz) && paved(at(px, pz)) < 2.5) return true;
    }
    return false;
  };

  /** i에서 연석이 뻗는 방향(단위 벡터). 차도에서 멀어지는 방향에 수직이다. 둘레가 평평해 방향이 없으면 undefined. */
  const kerbAxis = (i: number): Point | undefined => {
    const column = i % n, row = (i - column) / n;
    // 큰길과 골목이 만나는 모퉁이에서는 두 거리가 섞여 방향이 비스듬해진다. 더 가까운 쪽 길의 거리만 본다.
    const road = a[i * 4] <= b[i * 4] ? a : b;
    for (const reach of [3, 8]) {
      const beside = (dc: number, dr: number) => road[(clamp(row + dr) * n + clamp(column + dc)) * 4];
      const gx = beside(reach, 0) - beside(-reach, 0), gz = beside(0, reach) - beside(0, -reach), length = Math.hypot(gx, gz);
      if (length > 0.05) return [-gz / length, gx / length];
    }
  };

  return { n, paved, centre, clamp, block, nearest, carve, inside, at, asphaltWithin, kerbAxis, a };
}

/** 원래 놓인 방향은 역마다 달라 여기서는 모른다. 어느 쪽으로 놓였든 상자가 차도에 닿을 수 있으면 다시 놓을 출입구로 본다. */
const obstructed = (ground: ReturnType<typeof survey>, spot: EntranceSpot) =>
  ground.asphaltWithin(spot.x, spot.z, (spot.width + 0.38) / 2 + KERB_MARGIN);

/**
 * 실측 캐노피가 선 자리까지 보도를 내민다(거리장을 고쳐 쓴다). 캐노피의 긴 변을 따라 띠를 깔고 양 끝은 연석 쪽으로 좁혀 붙인다.
 * OSM의 길 중심선이 실제 차도 한가운데가 아닌 곳에서는 차도가 실측 캐노피를 덮는다(홍대입구 8·9번). 배경지도가 그 캐노피를
 * 건물로 그리므로 출입구만 옮기면 건물이 차도에 남는다. 가까운 보도가 없으면 false를 돌려준다.
 */
function extendKerb(ground: ReturnType<typeof survey>, spot: EntranceSpot, need: number) {
  const ring = spot.canopy!;
  let ux = 0, uz = 0, longest = 0;
  for (let k = 1; k < ring.length; k++) {
    const dx = ring[k][0] - ring[k - 1][0], dz = ring[k][1] - ring[k - 1][1], length = Math.hypot(dx, dz);
    if (length > longest) { longest = length; ux = dx / length; uz = dz / length; }
  }
  if (!longest) return false;
  const vx = -uz, vz = ux;
  const point = (t: number, s: number): Point => [spot.x + ux * t + vx * s, spot.z + uz * t + vz * s];
  // 출입구 점을 원점으로, 캐노피 긴 변을 따라 t, 그에 수직으로 s를 잰다. 점을 중심으로 놓이는 출입구 상자도 함께 덮는다.
  let from = -ENTRANCE_LENGTH / 2, to = ENTRANCE_LENGTH / 2, low = -need - 0.5, high = need + 0.5;
  for (const [x, z] of ring) {
    const t = (x - spot.x) * ux + (z - spot.z) * uz, s = (x - spot.x) * vx + (z - spot.z) * vz;
    from = Math.min(from, t); to = Math.max(to, t); low = Math.min(low, s - 1); high = Math.max(high, s + 1);
  }
  /** side 쪽으로 보도(큰 블록의 땅)가 띠의 처음, 가운데, 끝 모두에서 닿는 거리. */
  const land = (side: number) => {
    let reach = 0;
    for (const t of [from, (from + to) / 2, to]) {
      let found = Infinity;
      for (let d = 0; d <= KERB_REACH; d += 0.25) {
        const [x, z] = point(t, side * d);
        if (ground.inside(x, z) && ground.paved(ground.at(x, z)) >= 0.5 && ground.block(ground.at(x, z))) { found = d; break; }
      }
      reach = Math.max(reach, found);
    }
    return reach;
  };
  const right = land(1), left = land(-1), side = right <= left ? 1 : -1, kerb = Math.min(right, left);
  if (kerb === Infinity) return false;
  // 차도 쪽은 캐노피에서 1m까지 깐다. 보도 쪽은 1m 겹쳐야 옛 연석 자리에 차도와 가깝다는 값이 남지 않는다.
  const roadside = side === 1 ? -low : high, landside = kerb + 1, radius = (roadside + landside) / 2;
  const middle = (landside - roadside) / 2 * side, tip = (landside - 1) * side, taper = 2 * (roadside + landside);
  ground.carve([point(from - 0.5 - taper, tip), point(from - 0.5, middle), point(to + 0.5, middle), point(to + 0.5 + taper, tip)], [1, radius, radius, 1]);
  return true;
}

/**
 * 차도 위에 놓인 출입구 가운데 그 자리가 실제인 것은 바닥을 고쳐 맞춘다(거리장을 고쳐 쓴다). 굽는 자리에서 한 번만 부른다.
 * 실측 캐노피가 있으면 보도를 캐노피 둘레까지 내밀고, 가까운 보도가 없는 도로 가운데 출입구는 둘레를 섬으로 바꾼다.
 * 섬은 OSM에 출입구와 승강장을 잇는 길이 있으면 그 길을 따라 깔고, 없으면 가장 가까운 땅까지 띠로 잇는다.
 * 돌려주는 poses는 길을 따라 다시 놓은 출입구, count는 섬으로 바꾼 출입구 수, extended는 보도를 내민 출입구 수,
 * settled는 이렇게 자리가 정해져 더 옮기면 안 되는 출입구다.
 */
export function carveEntranceIslands(field: GroundField, spots: EntranceSpot[]) {
  const ground = survey(field), poses: EntrancePose[] = [], settled = new Set<string>();
  let count = 0, extended = 0;
  for (const spot of spots) {
    if (!ground.inside(spot.x, spot.z) || !obstructed(ground, spot)) continue;
    const need = clearance(spot);
    if (spot.canopy && extendKerb(ground, spot, need)) { extended++; settled.add(spot.id); continue; }
    if (ground.nearest(spot.x, spot.z, MOVE_LIMIT, i => ground.paved(i) >= need && ground.block(i))) continue;
    count++; settled.add(spot.id);
    const near = (point: Point) => Math.hypot(point[0] - spot.x, point[1] - spot.z) < 0.75;
    const found = field.footpaths.find(path => near(path[0]) || near(path[path.length - 1]));
    if (found) {
      const path = near(found[found.length - 1]) ? found : [...found].reverse();
      const [px, pz] = path[path.length - 2], length = Math.hypot(spot.x - px, spot.z - pz) || 1;
      const ux = (spot.x - px) / length, uz = (spot.z - pz) / length;
      // 계단은 승강장에서 걸어온 길의 건너편으로 내려간다(잠실 2-1번은 거리뷰로 확인). 상자를 그쪽으로 반 칸 밀고 섬도 상자 끝 너머까지 늘린다.
      ground.carve([...path, [spot.x + ux * (ENTRANCE_LENGTH + 0.6), spot.z + uz * (ENTRANCE_LENGTH + 0.6)]], need + 0.3);
      poses.push({
        id: spot.id, x: spot.x + ux * ENTRANCE_LENGTH / 2, z: spot.z + uz * ENTRANCE_LENGTH / 2,
        bearing: Math.atan2(ux, -uz) * 180 / Math.PI, distance: ENTRANCE_LENGTH / 2,
      });
      continue;
    }
    // 이어진 길을 모르면 상자의 자리와 방향은 역사 모형이 정한 대로 두고 둘레만 섬으로 만든다.
    const land = ground.nearest(spot.x, spot.z, ISLAND_REACH, i => ground.a[i * 4] >= 0) ?? { x: spot.x, z: spot.z };
    ground.carve([[spot.x, spot.z], [land.x, land.z]], (spot.width + 0.38) / 2 + KERB_MARGIN + 0.6);
  }
  return { poses, count, extended, settled };
}

/**
 * 차도에 걸친 출입구를 가까운 보도의 연석 안쪽으로 옮길 자리를 정한다. 거리장은 고치지 않는다.
 * built는 (x, z)에서 가장 가까운 건물까지의 거리(m)다. 주면 상자 둘레가 건물에 닿지 않는 자리를 먼저 찾고, 없을 때만 닿는 자리를 쓴다.
 * crowded는 건물을 못 피한 출입구 수, spare는 옮긴 상자들의 둘레에서 잰 가장 빠듯한 여유(연석까지, 건물까지)다.
 */
export function kerbsideEntrances(field: GroundField, spots: EntranceSpot[], built?: (x: number, z: number) => number) {
  const ground = survey(field), { n } = ground, moves: EntrancePose[] = [];
  const spare = { kerb: Infinity, building: Infinity };
  let crowded = 0;
  for (const spot of spots) {
    if (!ground.inside(spot.x, spot.z) || !obstructed(ground, spot)) continue;
    const need = clearance(spot), { long, short, turned } = box(spot), steps = Math.ceil(long / 2.4);
    /** i에 상자를 연석과 나란히 놓았을 때 둘레에서 잰 연석까지, 건물까지의 가장 짧은 거리. 연석 방향을 모르는 자리는 undefined. */
    const fit = (i: number) => {
      const axis = ground.kerbAxis(i);
      if (!axis) return undefined;
      const [ux, uz] = axis, x = ground.centre(i % n), z = ground.centre(Math.floor(i / n));
      let kerb = Infinity, building = Infinity;
      for (let k = 0; k <= steps; k++) for (const across of [-0.5, 0, 0.5]) {
        const along = (k / steps - 0.5) * long, px = x + ux * along - uz * across * short, pz = z + uz * along + ux * across * short;
        kerb = Math.min(kerb, ground.inside(px, pz) ? ground.paved(ground.at(px, pz)) : -1);
        if (built) building = Math.min(building, built(px, pz));
      }
      return { kerb, building, bearing: Math.atan2(ux, -uz) * 180 / Math.PI };
    };
    const open = (i: number) => ground.paved(i) >= need && ground.block(i);
    const seated = (i: number, clear: boolean) => {
      if (!open(i)) return false;
      const room = fit(i);
      return room !== undefined && room.kerb >= KERB_MARGIN && (!clear || room.building >= BUILT_CELL);
    };
    // 건물에 닿지 않는 자리, 건물은 못 피해도 상자가 모두 보도 위인 자리, 중심만 보도 위인 자리 순으로 찾는다.
    let kerb = built ? ground.nearest(spot.x, spot.z, MOVE_LIMIT, i => seated(i, true)) : undefined;
    if (!kerb) {
      kerb = ground.nearest(spot.x, spot.z, MOVE_LIMIT, i => seated(i, false)) ?? ground.nearest(spot.x, spot.z, MOVE_LIMIT, open);
      if (kerb && built) crowded++;
    }
    const room = kerb && fit(kerb.index);
    if (!kerb || !room) continue;
    spare.kerb = Math.min(spare.kerb, room.kerb);
    spare.building = Math.min(spare.building, room.building);
    // 폭이 더 긴 상자는 계단 변을 연석에 수직으로 돌려야 긴 변이 연석과 나란해진다.
    moves.push({ id: spot.id, x: kerb.x, z: kerb.z, bearing: room.bearing + (turned ? 90 : 0), distance: kerb.distance });
  }
  return { moves, crowded, spare };
}

/**
 * 건물 바닥 다각형(로컬 미터의 바깥 고리)에서 가장 가까운 건물까지의 거리를 돌려주는 함수를 만든다.
 * 1m 칸에 채운 뒤 두 번 훑는 근사 거리라 수십 cm 오차가 있다. 출입구가 건물에 묻히는지만 가리므로 충분하다.
 */
export function buildingDistance(rings: Point[][], halfSpan: number) {
  const n = Math.ceil(2 * halfSpan / BUILT_CELL), distance = new Float32Array(n * n).fill(BUILT_CAP / BUILT_CELL);
  const crossings: number[] = [];
  for (const ring of rings) {
    let north = Infinity, south = -Infinity;
    for (const [, z] of ring) { north = Math.min(north, z); south = Math.max(south, z); }
    const row0 = Math.max(0, Math.floor((north + halfSpan) / BUILT_CELL)), row1 = Math.min(n - 1, Math.floor((south + halfSpan) / BUILT_CELL));
    for (let row = row0; row <= row1; row++) {
      const pz = -halfSpan + (row + 0.5) * BUILT_CELL;
      crossings.length = 0;
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        if ((az <= pz) !== (bz <= pz)) crossings.push(ax + (pz - az) / (bz - az) * (bx - ax));
      }
      crossings.sort((p, q) => p - q);
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        const from = Math.max(0, Math.ceil((crossings[k] + halfSpan) / BUILT_CELL - 0.5));
        const to = Math.min(n - 1, Math.floor((crossings[k + 1] + halfSpan) / BUILT_CELL - 0.5));
        for (let column = from; column <= to; column++) distance[row * n + column] = 0;
      }
    }
  }
  const diagonal = Math.SQRT2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    let v = distance[i];
    if (x > 0) v = Math.min(v, distance[i - 1] + 1);
    if (y > 0) {
      v = Math.min(v, distance[i - n] + 1);
      if (x > 0) v = Math.min(v, distance[i - n - 1] + diagonal);
      if (x < n - 1) v = Math.min(v, distance[i - n + 1] + diagonal);
    }
    distance[i] = v;
  }
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) {
    const i = y * n + x;
    let v = distance[i];
    if (x < n - 1) v = Math.min(v, distance[i + 1] + 1);
    if (y < n - 1) {
      v = Math.min(v, distance[i + n] + 1);
      if (x < n - 1) v = Math.min(v, distance[i + n + 1] + diagonal);
      if (x > 0) v = Math.min(v, distance[i + n - 1] + diagonal);
    }
    distance[i] = v;
  }
  const cell = (v: number) => Math.max(0, Math.min(n - 1, Math.floor((v + halfSpan) / BUILT_CELL)));
  return (x: number, z: number) => distance[cell(z) * n + cell(x)] * BUILT_CELL;
}
