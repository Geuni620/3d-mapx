// 시간표로만 버스를 그리면 같은 길을 지나는 버스끼리 겹친다. 노선마다 "출발 시각 + 일정한 빠르기"로 자리를 정할 뿐 다른 버스를 보지 않기 때문이다.
// 바닥을 실제 차로로 그린 화면에서는 그 겹침이 그대로 드러나므로, 화면 둘레의 버스끼리 간격을 다시 잡는다.
// - 같은 차로의 앞 버스와는 간격을 두고 뒤따른다. 그만큼 시간표보다 늦어지고, 길이 갈리면 조금 빨리 달려 따라잡는다.
// - 더 빠른 유형의 버스가 느린 버스 뒤에 붙잡히면 같은 방향 옆 차로로 비켜 앞지른 뒤 돌아온다. 옆 차로가 이어진 곳은 차로 자료가 알려 준다.
// - 기점에서 막 나오는 버스는 앞이 비어야 나온다. 같은 시각에 같은 기점을 떠나는 버스들이 한 점에 쌓이지 않게, 차례가 올 때까지 그리지 않는다.
// - 시각이 멈췄거나 크게 뛰면 시간표 자리에서 뒤따르는 쪽만 뒤로 물려 한 번에 자리를 잡는다.
// 자리는 노선을 따라온 거리로만 다룬다. 그 거리의 좌표는 poseAt이 준다(차로 자료가 있으면 차로 위, 없으면 받은 노선 모양 위).
// Node 스크립트와 시험에서도 그대로 쓰도록 다른 모듈을 들이지 않는다. 좌표는 평면 m, 동쪽이 +x, 남쪽이 +y다.

/** 노선 위의 자리와 방향(길이 1), 그 자리에서 앞지르기를 시작해도 되는 쪽(1 왼쪽, -1 오른쪽, 0 없음). */
export interface TrafficPose { x: number; y: number; dx: number; dy: number; pass: number }

/** 간격을 잡은 버스 한 대. */
export interface TrafficBus<R> {
  route: R; trip: number;
  /** 그릴 자리와 방향(길이 1). */
  x: number; y: number; dx: number; dy: number;
  /** 시간표보다 늦은 거리(m). 앞서 있으면 음수다. */
  lag: number;
  /** 옆 차로로 비킨 거리(m). 가는 방향의 오른쪽이 +다. */
  off: number;
  /** 그리지 않는 버스인지. 기점에서 나올 차례를 기다리거나, 시간표보다 먼저 종점에 닿은 버스다. */
  hidden: boolean;
}

/** 버스를 이어서 굴릴 범위. 시간표 자리가 이 밖으로 나갔어도 늦게 오는 버스는 이 안에 있는 동안 남긴다. */
export interface TrafficBounds { west: number; east: number; north: number; south: number }

/** 앞 버스와 두는 간격(m). 앞 버스의 꽁무니에서 내 앞머리까지다. */
const FOLLOW_GAP = 3.5;
/** 간격을 맞추는 데 걸리는 시간(초). 짧으면 앞 버스의 빠르기 변화에 그대로 출렁인다. */
const FOLLOW_TIME = 1.2;
/** 달리는 중에는 어떤 경우에도 이보다(m) 가까이 다가가지 않는다. */
const HARD_GAP = 0.6;
/** 빨라지고 느려지는 한계(m/s²). */
const SPEED_UP = 1.2, SLOW_DOWN = 3.5;
/** 시간표보다 늦은 버스는 빨리 달려 따라잡는다. CATCH_FULL(m) 넘게 늦었으면 CATCH_UP만큼 빠르다. */
const CATCH_UP = 0.4, CATCH_FULL = 10;
/** 앞지르느라 시간표보다 앞선 버스는 조금 늦춘다. */
const EASE = 0.06, EASE_FULL = 6;
/**
 * 따라잡을 거리의 상한(m). 느린 버스 뒤에서 이보다 더 늦어지면 그 버스의 시간표를 그만큼 뒤로 민다.
 * 한없이 밀린 거리를 따라잡으려고 앞 버스를 뚫고 지나가는 대신, 실제로 그렇듯 늦은 채로 달린다.
 */
const SLIP = 60;
/**
 * 앞지르는 동안 더 내는 빠르기와, 그러느라 시간표보다 앞서도 되는 거리(m).
 * 그 거리에 다가가는 마지막 BOOST_EASE(m) 동안 더 내는 빠르기를 줄여, 긴 줄을 앞지를 때 빠르기가 출렁이지 않고 제 빠르기에 머문다.
 */
const PASS_BOOST = 0.4, LEAD_CAP = 30, BOOST_EASE = 10;
/** 앞지름을 당하는 버스는 이만큼으로 늦춰 길을 내준다. */
const YIELD = 0.85;
/** 느린 버스의 PASS_REACH(m) 뒤에 PASS_WAIT(초) 넘게 붙잡혀 있으면 앞지른다. */
const PASS_WAIT = 3, PASS_REACH = 9;
/** 빠르기가 이보다(m/s) 크게 차이 나는 버스만 앞지른다. 같은 유형끼리는 줄지어 간다. */
const FASTER = 0.1;
/** 차로 하나를 옮기는 동안 가는 거리(m). 옮기는 정도를 간 거리로 정해, 서 있는 버스가 옆으로 미끄러지지 않는다. */
const SHIFT_LENGTH = 22;
/** 옆으로 움직이는 만큼 차체를 트는 정도가 이 거리(m)를 가는 동안 따라간다. */
const LEAN_LENGTH = 2;
/** 옆 차로로 나갈 때 그 차로의 버스와 둘 앞뒤 여유(m). 뒤에서 더 빨리 오는 버스는 LOOK_BACK(초) 동안 다가올 거리만큼 더 띄운다. */
const MERGE_AHEAD = 3, MERGE_BEHIND = 6, LOOK_BACK = 3;
/** 제 차로로 돌아갈 때 그 차로의 버스와 둘 앞뒤 여유(m). */
const RETURN_AHEAD = 1, RETURN_BEHIND = 2.5;
/** 옆 차로가 끝나 가는데 아직 옆 버스를 지나치지 못했으면 그 버스의 이 비율로 늦춰 뒤로 물러난다. */
const RETREAT = 0.6;
/** 두 차의 반폭을 더한 것보다 이만큼(m) 넘게 옆으로 떨어진 버스는 같은 차로로 보지 않는다. */
const SIDE_GAP = 0.15;
/** 내 길이 가는 쪽과 방향이 이보다(cos 60°) 벌어진 버스는 보지 않는다. 마주 오거나 가로지르는 버스다. */
const SAME_WAY = 0.5;
/** 제 길을 앞으로 LOOK_STEP(m)마다 LOOK_COUNT개 짚어 둔다. 굽은 길에서도 앞 버스까지의 거리를 길을 따라 잰다. */
const LOOK_STEP = 8, LOOK_COUNT = 6;
/** 둘레의 버스를 찾는 반경과 격자 한 칸(m). */
const REACH = 48, CELL = 48;
/** 길에서 옆으로 이보다(m) 멀리 있는 버스는 내 길과 상관없다. */
const FAR = 9;
/** 이번 걸음에 생긴 버스가 기점에서 이 거리(m) 안에 있으면 막 나오려는 버스다. 시각을 빨리 돌리면 한 걸음에 이만큼 나와 있다. */
const PARK = 16;
/** 앞이 막혀 이만큼(초) 넘게 서 있으면 서로 양보하다 엉킨 것으로 보고 앞 버스를 그대로 지나쳐 푼다. */
const STUCK = 20;
/**
 * 한 번에 굴리는 시간(초)의 상한. 이보다 긴 걸음은 나눠 굴린다. 시각을 60배로 돌리면 한 프레임이 1초고, 화면이 잠깐 멈추면 몇 초가 된다.
 * 걸음이 길수록 앞 버스와의 간격이 그 버스가 한 걸음에 가는 거리만큼 벌어지고,
 * 앞길을 짚어 둔 거리(LOOK_STEP × LOOK_COUNT)보다 멀리 가면 보지 못한 앞 버스를 지나칠 수 있다.
 */
const MAX_STEP = 1;
/** 시각이 이보다(초) 크게 뛰거나 거꾸로 가면 처음부터 다시 자리를 잡는다. */
const MAX_GAP = 30;
/** 멈춘 화면에서 자리를 잡을 때 되풀이하는 횟수와, 한 버스를 물리는 거리(m)의 상한. 줄지은 버스 수만큼 필요하다. */
const RELAX_ROUNDS = 10, PUSH_CAP = 200;
/** 켜고 끄는 동안 이보다(m) 멀리 옮겨야 하는 버스는 미끄러뜨리지 않고 한 번에 옮긴다. */
const SNAP = 40;

interface Bus<R> extends TrafficBus<R> {
  key: number; seen: number; born: number;
  speed: number; half: number; wide: number; from: number; to: number;
  /** 시간표가 말하는 거리와 지금 둔 거리(m, 노선을 따라). */
  due: number; at: number;
  /** 시간표를 뒤로 민 거리(m). 이만큼은 따라잡지 않는다. */
  late: number;
  /** 지금 빠르기(m/s)와 이번 걸음에 갈 거리(m). */
  pace: number; step: number;
  /** 비키는 쪽(1 왼쪽, -1 오른쪽, 0 제 차로), 옮겨 간 정도(0~1), 나가는 중인지(아니면 돌아오는 중). */
  side: number; shift: number; out: boolean;
  /** 돌아오다 제 차로가 막혀 옆걸음을 멈춘 걸음인지. */
  wait: boolean;
  /** 옆 차로가 끝나 제 차로로 들어가야 하는지. 그동안 다른 버스는 이 버스가 제 차로에도 있는 것으로 보고 틈을 낸다. */
  claim: boolean;
  /** 옆으로 움직이는 만큼 차체를 튼 정도(옆걸음 ÷ 앞걸음). */
  lean: number;
  /** 느린 버스 뒤에 붙잡혀 있던 시간과, 앞이 막혀 서 있던 시간(초). */
  held: number; stuck: number;
  /** 앞지르는 버스가 길을 내 달라고 한 마지막 걸음. */
  yieldAt: number;
  /** 엉킨 것을 풀려고 앞 버스를 그대로 지나치는 중인지. */
  ghost: boolean;
  /** 종점에 닿아 운행을 마쳤는지. 시간표가 아직 이 버스를 알려 와도 다시 그리지 않는다. */
  done: boolean;
  /** 비키기 전의 자리(차로 위)와 방향, 그 자리의 앞지르기 표시. */
  lx: number; ly: number; hx: number; hy: number; pass: number;
  /** 시간표 자리와 방향. 멈춘 화면에서 줄을 세울 때 누가 앞인지를 이것으로 정한다. */
  ox: number; oy: number; ohx: number; ohy: number;
  /** 다른 버스가 보는 내 자리. 서서히 켜는 동안에는 그릴 자리(x, y)와 다르다. */
  cx: number; cy: number;
  /** 짚어 둔 앞길 [x0, y0, …]과 그 첫 점의 번호(거리 ÷ LOOK_STEP). */
  path: Float32Array; base: number;
  /** 같은 차로의 앞 버스와 그 꽁무니까지의 거리(m). */
  lead: Bus<R> | undefined; gap: number;
  /** 내 앞으로 들어오려는 옆 차로의 버스와, 그 버스가 들어올 자리까지의 거리(m). 아직 몸이 닿을 일은 없으니 서서히 틈만 낸다. */
  soft: Bus<R> | undefined; softGap: number;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * 버스끼리의 간격을 잡는 판을 만든다. poseAt은 노선 route를 distance(m)만큼 따라온 자리를 out에 적는다.
 * laneWidth(m)는 앞지를 때 옆으로 비키는 폭이다.
 * 걸음마다 begin → 화면 둘레의 버스마다 add → settle 순서로 부른다.
 */
export function createBusTraffic<R>(poseAt: (route: R, distance: number, out: TrafficPose) => void, laneWidth: number) {
  const buses = new Map<number, Bus<R>>(), list: Bus<R>[] = [], cells = new Map<number, Bus<R>[]>(), beside: Bus<R>[] = [];
  const spot: TrafficPose = { x: 0, y: 0, dx: 1, dy: 0, pass: 0 };
  let frame = 0, clock = Number.NaN, age: unknown;
  /** 시간표 자리에서 자리를 잡은 뒤로 한 번도 굴리지 않았는지. 굴린 적이 있으면 멈춘 화면에서 처음부터 다시 잡지 않는다. */
  let still = true;
  // sense가 버스 하나를 보고 적어 두는 값들.
  let along = 0, aside = 0, wayX = 1, wayY = 0, homeBusy = false, homeTouch = false, notPast = false, slowAhead = false, targetBusy = false, besidePace = 0;
  /** 기점에 있는 버스가 나올 자리가 막혀 있는지. */
  let startBusy = false;
  /** 시간표 순서로 줄을 세우는 중인지. 아니면 지금 앞에 있는 버스를 앞 버스로 본다. */
  let ordered = false;
  /** 긴 걸음을 나눠 굴릴 때, 지금 굴리는 걸음이 끝나는 때가 알려 온 시각보다 얼마나 이른지(초). */
  let early = 0;

  /** 지금 둔 거리의 자리를 다시 읽는다. */
  function place(bus: Bus<R>) {
    poseAt(bus.route, bus.at, spot);
    bus.lx = spot.x; bus.ly = spot.y; bus.hx = spot.dx; bus.hy = spot.dy; bus.pass = spot.pass;
    bus.off = bus.side === 0 ? 0 : -bus.side * laneWidth * smooth(bus.shift);
    bus.cx = bus.lx - bus.hy * bus.off; bus.cy = bus.ly + bus.hx * bus.off;
  }

  /** 시간표 자리로 되돌린다. */
  function restart(bus: Bus<R>) {
    bus.at = bus.due; bus.late = 0; bus.pace = bus.speed; bus.step = 0; bus.side = 0; bus.shift = 0; bus.out = false; bus.wait = false; bus.claim = false;
    bus.lean = 0; bus.held = 0; bus.stuck = 0; bus.yieldAt = -9; bus.ghost = false; bus.hidden = false; bus.done = false; bus.base = -1;
    place(bus);
    bus.ox = bus.lx; bus.oy = bus.ly; bus.ohx = bus.hx; bus.ohy = bus.hy;
  }

  /** 기점에서 나올 차례를 기다리게 한다. 그동안은 그리지 않고 다른 버스도 이 버스를 보지 않는다. */
  function park(bus: Bus<R>) {
    bus.hidden = true; bus.at = bus.from; bus.pace = 0; bus.step = 0;
    place(bus);
  }

  /**
   * 시간표로 other가 bus보다 앞인지. 두 버스가 서로 달리 답하지 않게 두 방향을 더한 쪽으로 잰다.
   * 같은 자리면 번호로 정한다.
   */
  function ahead(bus: Bus<R>, other: Bus<R>) {
    const order = (other.ox - bus.ox) * (bus.ohx + other.ohx) + (other.oy - bus.oy) * (bus.ohy + other.ohy);
    return order > 0 || (order === 0 && bus.key > other.key);
  }

  function index() {
    if (cells.size > 4096) cells.clear();
    for (const cell of cells.values()) cell.length = 0;
    for (const bus of list) {
      if (bus.done) continue;
      const key = (Math.floor(bus.cx / CELL) + 32768) * 65536 + Math.floor(bus.cy / CELL) + 32768, cell = cells.get(key);
      if (cell) cell.push(bus); else cells.set(key, [bus]);
    }
  }

  /** 앞길을 짚어 둔다. 버스가 LOOK_STEP을 넘어갈 때마다 한 점씩만 새로 읽는다. */
  function look(bus: Bus<R>) {
    const base = Math.floor(bus.at / LOOK_STEP) + 1;
    if (base === bus.base) return;
    let first = 0;
    if (base === bus.base + 1) { bus.path.copyWithin(0, 2); first = LOOK_COUNT - 1; }
    for (let k = first; k < LOOK_COUNT; k++) { poseAt(bus.route, (base + k) * LOOK_STEP, spot); bus.path[k * 2] = spot.x; bus.path[k * 2 + 1] = spot.y; }
    bus.base = base;
  }

  /**
   * (x, y)가 bus의 길에서 어디쯤인지: along은 bus의 자리에서 길을 따라 앞으로 잰 거리(뒤면 음수), aside는 길에서 오른쪽으로 벗어난 거리,
   * (wayX, wayY)는 그 자리에서 길이 가는 쪽이다. 짚어 둔 앞길을 벗어났거나 길에서 멀면 false다.
   */
  function project(bus: Bus<R>, x: number, y: number) {
    let ex = x - bus.lx, ey = y - bus.ly, t = ex * bus.hx + ey * bus.hy, best = Infinity, beyond = false;
    // 뒤쪽은 지금 방향을 곧게 늘인 선으로 본다.
    if (t <= 0) { along = t; aside = ey * bus.hx - ex * bus.hy; best = aside * aside; wayX = bus.hx; wayY = bus.hy; }
    let x0 = bus.lx, y0 = bus.ly, run = 0;
    for (let k = 0; k < LOOK_COUNT; k++) {
      const x1 = bus.path[k * 2], y1 = bus.path[k * 2 + 1], sx = x1 - x0, sy = y1 - y0, length = Math.hypot(sx, sy);
      // 노선의 끝에서는 같은 점이 되풀이된다.
      if (length < 1) continue;
      const ux = sx / length, uy = sy / length;
      ex = x - x0; ey = y - y0; t = ex * ux + ey * uy;
      const near = t < 0 ? 0 : t > length ? length : t, px = ex - ux * near, py = ey - uy * near, apart = px * px + py * py;
      if (apart < best) { best = apart; along = run + near; aside = ey * ux - ex * uy; wayX = ux; wayY = uy; beyond = t > length; }
      // 꺾이는 점이 가장 가까운 자리면 앞 선분의 끝이자 이 선분의 처음이다. 앞길의 끝을 벗어난 것이 아니다.
      else if (beyond && apart <= best + 1e-3) beyond = t > length;
      run += length; x0 = x1; y0 = y1;
    }
    return !beyond && best < FAR * FAR;
  }

  /** bus의 둘레를 살핀다: 같은 차로의 앞 버스(lead, gap)와, 앞지르기에 쓰는 옆 차로·제 차로의 사정. */
  function sense(bus: Bus<R>) {
    bus.lead = undefined; bus.gap = Infinity; bus.soft = undefined; bus.softGap = Infinity;
    homeBusy = homeTouch = notPast = slowAhead = targetBusy = startBusy = false; besidePace = Infinity; beside.length = 0;
    const target = bus.side === 0 && bus.pass !== 0 ? -bus.pass * laneWidth : Number.NaN, parked = bus.hidden || (bus.born === frame && bus.at - bus.from < PARK);
    const column = Math.floor(bus.cx / CELL), row = Math.floor(bus.cy / CELL);
    let looked = false;
    for (let ix = column - 1; ix <= column + 1; ix++) for (let iy = row - 1; iy <= row + 1; iy++) {
      const cell = cells.get((ix + 32768) * 65536 + iy + 32768);
      if (!cell) continue;
      for (const other of cell) {
        if (other === bus) continue;
        const ex = other.cx - bus.lx, ey = other.cy - bus.ly;
        if (ex * ex + ey * ey > REACH * REACH) continue;
        if (!looked) { look(bus); looked = true; }
        if (!project(bus, other.cx, other.cy)) continue;
        // 방향은 그 버스가 놓인 자리에서 내 길이 가는 쪽과 견준다. 모퉁이를 먼저 돈 앞 버스도 같은 길 위에 있다.
        const cosine = wayX * other.hx + wayY * other.hy;
        if (cosine <= SAME_WAY) continue;
        // 비스듬히 다가오는 버스는 그만큼 내 길 쪽으로 넓게 걸친다.
        const reach = bus.half + other.half, band = bus.wide + other.wide * cosine + other.half * Math.abs(wayX * other.hy - wayY * other.hx) + SIDE_GAP;
        if (other.hidden) {
          // 아직 길에 나오지 않은 버스다. 함께 기다리는 버스끼리만 본다: 더 오래 기다린 쪽이 먼저 나간다.
          if (bus.hidden && Math.abs(aside) < band && Math.abs(along) < reach + FOLLOW_GAP) {
            const mine = (bus.due - bus.from) / bus.speed, theirs = (other.due - other.from) / other.speed;
            if (theirs > mine || (theirs === mine && other.key < bus.key)) startBusy = true;
          }
          continue;
        }
        // 제 차로로 들어오려는 버스는 지금 있는 옆 차로와 들어올 제 차로를 함께 차지한 것으로 본다.
        const home = other.claim ? aside - other.off * cosine : aside;
        if (other.ghost) { /* 엉킨 것을 풀려고 지나치는 버스는 앞 버스로 삼지 않는다. */ }
        else if (Math.abs(aside - bus.off) >= band) {
          if (!ordered && along > 0 && along - reach < bus.softGap && Math.abs(home - bus.off) < band) { bus.soft = other; bus.softGap = along - reach; }
        } else if (along - reach < bus.gap) {
          if (ordered) {
            // 줄을 세울 때는 시간표로 앞선 버스의 뒤에 선다. 그 버스가 먼저 물러나 지금은 내 뒤에 있어도 그렇다. 그래야 줄 안의 순서가 시간표대로다.
            if (along > -(reach + FOLLOW_GAP) && ahead(bus, other)) { bus.gap = along - reach; bus.lead = other; }
          } else if (along > 0 || (along === 0 && bus.key > other.key)) {
            // 길이 비스듬히 만나는 곳에서는 서로를 앞 버스로 볼 수 있다. 상대가 더 앞서 있는 쪽만 기다린다.
            const back = (bus.cx - other.cx) * other.hx + (bus.cy - other.cy) * other.hy;
            if (back <= 0 || along > back || (along === back && bus.key > other.key)) { bus.gap = along - reach; bus.lead = other; }
          }
        }
        // 기점에서 나올 때는 뒤에서 오는 버스의 앞을 막지 않는다. 같은 걸음에 함께 나오려는 버스끼리는 위에서 앞뒤를 가린다.
        if (parked && along < 0 && Math.abs(aside) < band && along > -(reach + MERGE_BEHIND + other.pace * LOOK_BACK)
          && !(other.born === frame && other.at - other.from < PARK)) startBusy = true;
        if (bus.side !== 0) {
          // 비키기 전의 제 차로에 있는(또는 그리로 들어오려는) 버스.
          if (Math.abs(aside) >= band && Math.abs(home) >= band) continue;
          if (along > -(reach + RETURN_BEHIND) && along < reach + RETURN_AHEAD) {
            homeBusy = true; beside.push(other);
            // 물러나 그 뒤로 들어갈 버스만 빠르기를 본다. 내 뒤에서 틈을 내주느라 느려진 버스에 맞추면 둘 다 서 버린다.
            if (along > 0) { notPast = true; if (other.pace < besidePace) besidePace = other.pace; }
            if (along > -(reach + 0.3)) homeTouch = true;
          } else if (along > 0 && along - reach < PASS_REACH && other.speed < bus.speed - FASTER) slowAhead = true;
        } else if (Math.abs(aside - target) < band && along < reach + MERGE_AHEAD
          && along > -(reach + MERGE_BEHIND + Math.max(0, other.pace - bus.pace) * LOOK_BACK)) targetBusy = true;
      }
    }
  }

  /**
   * 멈춘 화면에서 자리를 잡는다. 앞 버스와 겹치거나 너무 가까운 버스를 뒤로 물린다.
   * all이면 모두가 시간표 자리에서 시작해 시간표 순서대로 줄을 선다. 아니면 서 있던 버스는 그대로 두고 새로 들어온 버스와 겹친 버스만 물린다.
   */
  function relax(rounds: number, all: boolean) {
    ordered = all;
    for (let round = 0; round < rounds; round++) {
      index();
      let moved = 0;
      for (const bus of list) {
        if (bus.hidden) continue;
        sense(bus);
        if (!bus.lead || bus.gap >= (all || bus.born === frame ? FOLLOW_GAP : 0)) continue;
        // 기점 바로 앞이라 물러설 자리가 없으면 아직 나오지 않은 것으로 둔다.
        if (FOLLOW_GAP - bus.gap > bus.at - bus.from + 0.01) { park(bus); moved = FOLLOW_GAP; continue; }
        const push = Math.min(FOLLOW_GAP - bus.gap, PUSH_CAP - (bus.due - bus.late - bus.at));
        if (push < 0.01) continue;
        bus.at -= push; place(bus);
        if (push > moved) moved = push;
      }
      if (moved < 0.05) break;
    }
    ordered = false;
  }

  /** 이번 걸음에 갈 거리와 차로를 옮길지를 정한다. 다른 버스의 자리는 지난 걸음의 것을 본다. */
  function decide(bus: Bus<R>, dt: number) {
    if (bus.done) return;
    sense(bus);
    const lead = bus.lead;
    // 이번 걸음에 제 빠르기로 가면 남을 늦음. 시간표 자리는 이미 이번 걸음만큼 나아가 있다.
    const due = bus.due - bus.speed * early;
    let lag = due - bus.late - bus.at - bus.speed * dt;
    if (lag > SLIP) { bus.late += lag - SLIP; lag = SLIP; }
    if (bus.hidden || (bus.born === frame && bus.at - bus.from < PARK)) {
      // 기점에서 막 나오려는 버스. 떠날 시각이 됐고, 앞이 비고 뒤에서 오는 버스가 없을 때 나온다.
      if (due < bus.from || startBusy || (lead !== undefined && bus.gap < FOLLOW_GAP)) { park(bus); return; }
      if (bus.hidden) { bus.hidden = false; bus.pace = bus.speed; }
    }
    bus.stuck = lead !== undefined && bus.pace < 0.2 ? bus.stuck + dt : 0;
    if (bus.stuck > STUCK) bus.ghost = true;
    else if (bus.ghost && !(lead && bus.gap < FOLLOW_GAP)) bus.ghost = false;
    let free = bus.speed * (lag > 0 ? 1 + CATCH_UP * Math.min(1, lag / CATCH_FULL) : 1 - EASE * Math.min(1, -lag / EASE_FULL));
    if (bus.yieldAt >= frame - 1) free *= YIELD;
    bus.wait = false; bus.claim = false;
    if (bus.side !== 0) {
      const room = bus.pass === bus.side;
      if (bus.out) {
        if (!homeBusy && !(slowAhead && room)) bus.out = false;
        else if (homeBusy && !room) {
          // 옆 차로가 곧 끝난다. 옆 버스의 가운데를 넘었으면 서둘러 마치고, 못 넘었으면 늦춰서 그 뒤로 들어간다.
          bus.claim = true;
          free = notPast && !bus.ghost ? Math.min(free, RETREAT * besidePace) : Math.max(free, bus.speed * (1 + PASS_BOOST));
        } else {
          free = Math.max(free, bus.speed * (1 + PASS_BOOST * Math.min(1, Math.max(0, (lag + LEAD_CAP) / BOOST_EASE))));
          for (const other of beside) other.yieldAt = frame;
        }
      } else if (homeTouch) {
        // 돌아오는 사이에 제 차로가 막혔다. 옆 차로가 이어지면 다시 나가고, 아니면 그 자리에서 틈을 기다린다.
        if (room) bus.out = true; else { bus.wait = true; bus.claim = true; }
      }
    } else {
      const blocked = lead !== undefined && bus.gap < PASS_REACH && lead.speed < bus.speed - FASTER && lead.side === 0;
      bus.held = blocked ? bus.held + dt : Math.max(0, bus.held - dt);
      if (blocked && bus.held >= PASS_WAIT && bus.pass !== 0 && !targetBusy) { bus.side = bus.pass; bus.out = true; bus.held = 0; }
    }
    let pace = free;
    if (!bus.ghost) {
      const ease = (1 - Math.exp(-dt / FOLLOW_TIME)) / dt;
      if (lead) pace = Math.min(pace, Math.max(0, lead.pace + (bus.gap - FOLLOW_GAP) * ease));
      if (bus.soft) pace = Math.min(pace, Math.max(0, bus.soft.pace + (bus.softGap - FOLLOW_GAP) * ease));
    }
    pace = Math.min(bus.pace + SPEED_UP * dt, Math.max(bus.pace - SLOW_DOWN * dt, pace));
    let step = pace * dt;
    // 걸음이 길면(시각을 빨리 돌릴 때) 앞 버스가 이번에 얼마나 갈지 믿지 않고 지금 벌어진 만큼만 간다.
    if (lead && !bus.ghost) step = Math.min(step, Math.max(0, bus.gap - HARD_GAP + (dt < 0.25 ? lead.pace * dt : 0)));
    bus.step = step;
  }

  function move(bus: Bus<R>, dt: number) {
    if (bus.done) return;
    // 종점을 넘겨 가지 않는다. 노선 끝 너머에는 차로 자료가 없어 자리가 크게 어긋난다.
    if (bus.at + bus.step >= bus.to) { bus.at = bus.to; bus.step = 0; bus.pace = 0; bus.done = true; bus.hidden = true; place(bus); return; }
    bus.at += bus.step; bus.pace = bus.step / dt;
    if (bus.side !== 0 && !bus.wait) {
      const gone = bus.step / SHIFT_LENGTH;
      bus.shift = bus.out ? Math.min(1, bus.shift + gone) : Math.max(0, bus.shift - gone);
    }
    const before = bus.off;
    place(bus);
    if (bus.step > 0.01) bus.lean += ((bus.off - before) / bus.step - bus.lean) * Math.min(1, bus.step / LEAN_LENGTH);
    if (bus.side !== 0 && !bus.out && bus.shift === 0) bus.side = 0;
  }

  /**
   * 그릴 자리를 적는다. strength가 1보다 작으면 시간표 자리 쪽으로 그만큼 되돌린 자리다(켜고 끌 때 서서히 옮긴다).
   * 굴리는 범위의 가장자리 fade(m) 안에서도 시간표 자리 쪽으로 되돌린다. 범위 밖의 버스는 시간표 자리에 그리므로, 드나들 때 자리가 이어진다.
   */
  function show(bus: Bus<R>, strength: number, keep: TrafficBounds | undefined, fade: number) {
    let hx = bus.hx, hy = bus.hy;
    bus.lag = bus.due - bus.at;
    // 멀리 옮겨야 하는 버스를 미끄러뜨리면 화면을 가로질러 날아간다. 다 켜진 뒤에 한 번에 옮긴다.
    if (strength < 1 && (bus.lag > SNAP || bus.lag < -SNAP)) strength = 0;
    if (keep && fade > 0) strength *= Math.max(0, Math.min(1, Math.min(bus.cx - keep.west, keep.east - bus.cx, bus.cy - keep.north, keep.south - bus.cy) / fade));
    if (strength >= 1) { bus.x = bus.cx; bus.y = bus.cy; }
    else {
      poseAt(bus.route, Math.max(bus.from, Math.min(bus.to, bus.due - bus.lag * strength)), spot);
      hx = spot.dx; hy = spot.dy;
      bus.x = spot.x - hy * bus.off * strength; bus.y = spot.y + hx * bus.off * strength;
    }
    const lean = bus.lean * strength, length = Math.hypot(1, lean);
    bus.dx = (hx - hy * lean) / length; bus.dy = (hy + hx * lean) / length;
  }

  return {
    begin() {
      frame++; list.length = 0;
    },
    /**
     * 이번 걸음에 있는 버스를 알린다. key는 버스마다 고유한 값이고, due는 시간표가 말하는 거리(m), from과 to는 노선이 시작하고 끝나는 거리다.
     * speed는 그 유형의 빠르기(m/s), length와 width는 차체 크기(m)다.
     */
    add(key: number, route: R, trip: number, due: number, from: number, to: number, speed: number, length: number, width: number) {
      let bus = buses.get(key);
      if (!bus) {
        bus = {
          key, route, trip, x: 0, y: 0, dx: 1, dy: 0, lag: 0, off: 0, hidden: false, seen: 0, born: frame, speed, half: 0, wide: 0, from, to, due, at: due, late: 0,
          pace: speed, step: 0, side: 0, shift: 0, out: false, wait: false, claim: false, lean: 0, held: 0, stuck: 0, yieldAt: -9, ghost: false, done: false,
          lx: 0, ly: 0, hx: 1, hy: 0, pass: 0, ox: 0, oy: 0, ohx: 1, ohy: 0, cx: 0, cy: 0,
          path: new Float32Array(LOOK_COUNT * 2), base: -1, lead: undefined, gap: Infinity, soft: undefined, softGap: Infinity,
        };
        buses.set(key, bus);
      }
      bus.due = due; bus.from = from; bus.to = to; bus.speed = speed; bus.half = length / 2; bus.wide = width / 2; bus.seen = frame;
      list.push(bus);
    },
    /**
     * 자리를 정해 버스 목록을 돌려준다. seconds는 지금 시각(초), era는 시간표가 바뀌면 달라지는 값(요일)이다.
     * fresh는 poseAt이 주는 자리나 차체 크기가 지난 걸음과 달라졌을 수 있다는 뜻이다(차로 자료가 도착했거나 화면 배율이 바뀐 때).
     * 시각이 멈춰 있을 때 fresh면 시간표 자리에서 다시 자리를 잡는다. 그래야 자료가 도착한 순서와 상관없이 같은 화면이 된다.
     * 다만 달리다 멈춘 화면이면 그때의 자리(앞지르던 버스, 늦어진 버스)를 지키고, 새로 겹친 버스만 물린다.
     * keep을 주면, 알려 오지 않은 버스도 그 범위 안에 있는 동안 이어서 굴린다. 늦게 오는 버스는 시간표 자리가 먼저 화면 둘레를 벗어난다.
     * fade(m)는 그 범위의 가장자리에서 시간표 자리로 서서히 되돌리는 폭이다.
     */
    settle(seconds: number, era: unknown, fresh: boolean, strength = 1, keep?: TrafficBounds, fade = 0): readonly TrafficBus<R>[] {
      const dt = seconds - clock, jumped = era !== age || !(dt >= 0 && dt <= MAX_GAP), again = jumped || (dt === 0 && fresh && still);
      clock = seconds; age = era;
      for (const [key, bus] of buses) {
        if (bus.seen === frame) continue;
        const due = bus.due + bus.speed * dt;
        // 먼저 종점에 닿은 버스는 시간표가 끝날 때까지 들고 있는다. 그래야 범위 밖에서 시간표 자리에 다시 그려지지 않는다.
        const over = bus.done ? !(due <= bus.to) : !keep || bus.cx < keep.west || bus.cx > keep.east || bus.cy < keep.north || bus.cy > keep.south;
        if (again || over) buses.delete(key);
        else { bus.due = due; bus.seen = frame; list.push(bus); }
      }
      if (again) {
        for (const bus of list) restart(bus);
        relax(RELAX_ROUNDS, true);
        still = true;
      } else if (dt === 0) {
        // 멈춘 화면을 옮겨 보는 중이다. 서 있던 버스는 그대로 두고, 새로 들어왔거나 자리가 달라져 겹친 버스만 물린다.
        for (const bus of list) if (fresh || bus.born === frame) { bus.base = -1; place(bus); }
        relax(fresh ? RELAX_ROUNDS : 2, false);
      } else {
        still = false;
        for (const bus of list) {
          if (fresh) bus.base = -1;
          // 새로 들어온 버스는 지난 걸음의 시간표 자리에서 시작한다. 이번 걸음을 가면 시간표 자리에 닿는다.
          if (bus.born === frame) bus.at = Math.max(bus.from, bus.due - bus.speed * dt);
          if (fresh || bus.born === frame) place(bus);
        }
        const steps = Math.ceil(dt / MAX_STEP), each = dt / steps;
        for (let left = steps - 1; left >= 0; left--) {
          early = left * each;
          index();
          for (const bus of list) decide(bus, each);
          for (const bus of list) move(bus, each);
        }
      }
      for (const bus of list) show(bus, strength, keep, fade);
      return list;
    },
    /** 이 버스를 굴리고 있는지. 굴리는 범위 밖에서 시간표 자리에 따로 그릴지 정할 때 쓴다. settle 뒤에 묻는다. */
    has(key: number) {
      return buses.has(key);
    },
    /** 들고 있던 버스를 모두 잊는다. 다음에는 처음부터 자리를 잡는다. */
    clear() {
      buses.clear(); list.length = 0; cells.clear(); clock = Number.NaN; still = true;
    },
  };
}
