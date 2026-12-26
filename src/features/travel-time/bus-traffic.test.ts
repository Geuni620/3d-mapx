import { describe, expect, it } from "vitest";
import { createBusTraffic, type TrafficBounds, type TrafficBus, type TrafficPose } from "./bus-traffic";

// 좌표는 평면 m, 동쪽이 +x, 남쪽이 +y다. 동쪽으로 가는 버스의 왼쪽은 북쪽(-y)이다.

const LANE = 3.1, CITY = 16.5 / 3.6, TRUNK = 17.3 / 3.6, REGIONAL = 22.7 / 3.6, LONG = 11.2, WIDE = 2.48, GAP = 3.5;

/** 꺾은선으로 놓인 차로 하나. pass는 노선을 따라온 거리마다의 앞지르기 표시다. */
interface Lane { points: [number, number][]; along: number[]; pass: (distance: number) => number }
function lane(points: [number, number][], pass: (distance: number) => number = () => 0): Lane {
  const along = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, along, pass };
}
function poseAt(route: Lane, distance: number, out: TrafficPose) {
  const { points, along } = route, d = Math.max(0, Math.min(along[along.length - 1], distance));
  let k = 1;
  while (k < along.length - 1 && along[k] < d) k++;
  const [x0, y0] = points[k - 1], [x1, y1] = points[k], span = along[k] - along[k - 1], t = (d - along[k - 1]) / span;
  out.x = x0 + (x1 - x0) * t; out.y = y0 + (y1 - y0) * t; out.dx = (x1 - x0) / span; out.dy = (y1 - y0) / span; out.pass = route.pass(d);
}

interface Runner { key: number; lane: Lane; start: number; speed: number; length?: number; width?: number }
type Shown = TrafficBus<Lane>;

/**
 * 버스 떼를 굴리는 판. view를 주면 시간표 자리가 그 안(x 좌표)에 있는 버스만 알린다. 지도에서 화면 둘레의 버스만 알리는 것과 같다.
 */
function world(fleet: Runner[], view?: TrafficBounds, fade = 0) {
  const traffic = createBusTraffic<Lane>(poseAt, LANE), spot: TrafficPose = { x: 0, y: 0, dx: 1, dy: 0, pass: 0 };
  /** seconds 시각의 화면. 버스는 key로 찾는다. */
  function at(seconds: number, fresh = false, strength = 1) {
    traffic.begin();
    for (const bus of fleet) {
      const due = bus.start + bus.speed * seconds, end = bus.lane.along[bus.lane.along.length - 1];
      if (due < 0 || due > end) continue;
      if (view) { poseAt(bus.lane, due, spot); if (spot.x < view.west || spot.x > view.east || spot.y < view.north || spot.y > view.south) continue; }
      traffic.add(bus.key, bus.lane, bus.key, due, 0, end, bus.speed, bus.length ?? LONG, bus.width ?? WIDE);
    }
    const shown = new Map<number, Shown>();
    for (const bus of traffic.settle(seconds, "DAY", fresh, strength, view, fade)) shown.set(bus.trip, bus);
    return shown;
  }
  return { at, clear: traffic.clear, has: traffic.has };
}

/** 두 차체(직사각형)가 겹치는지. 분리축으로 본다. */
function overlap(a: Shown, b: Shown, fleet: Runner[], shrink = 0.02) {
  const size = (bus: Shown) => { const runner = fleet.find(item => item.key === bus.trip)!; return [(runner.length ?? LONG) / 2 - shrink, (runner.width ?? WIDE) / 2 - shrink]; };
  const [ah, aw] = size(a), [bh, bw] = size(b), ex = b.x - a.x, ey = b.y - a.y;
  for (const [ux, uy] of [[a.dx, a.dy], [-a.dy, a.dx], [b.dx, b.dy], [-b.dy, b.dx]]) {
    const ra = Math.abs(a.dx * ux + a.dy * uy) * ah + Math.abs(-a.dy * ux + a.dx * uy) * aw;
    const rb = Math.abs(b.dx * ux + b.dy * uy) * bh + Math.abs(-b.dy * ux + b.dx * uy) * bw;
    if (Math.abs(ex * ux + ey * uy) > ra + rb) return false;
  }
  return true;
}
function anyOverlap(shown: Map<number, Shown>, fleet: Runner[]) {
  // 기점에서 차례를 기다리는 버스는 그리지 않는다.
  const list = [...shown.values()].filter(bus => !bus.hidden);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (overlap(list[i], list[j], fleet)) return `${list[i].trip}·${list[j].trip}`;
  return "";
}

/**
 * from부터 to까지 dt(초)씩 돌리며 걸음마다 겹침이 없는지, 뒤로 가거나 튀지 않는지 본다.
 * 버스마다 지난 자리에서 움직인 거리는 제 빠르기의 1.5배를 넘지 않아야 한다.
 */
function run(fleet: Runner[], at: ReturnType<typeof world>["at"], from: number, to: number, dt: number, each?: (shown: Map<number, Shown>, seconds: number) => void) {
  let before = at(from), copy = new Map([...before].map(([key, bus]) => [key, { ...bus }]));
  expect(anyOverlap(before, fleet), `${from}초`).toBe("");
  for (let i = 1; from + i * dt <= to + 1e-9; i++) {
    const seconds = from + i * dt, shown = at(seconds);
    expect(anyOverlap(shown, fleet), `${seconds.toFixed(2)}초`).toBe("");
    for (const [key, bus] of shown) {
      const was = copy.get(key);
      if (!was) continue;
      const mx = bus.x - was.x, my = bus.y - was.y, runner = fleet.find(item => item.key === key)!;
      expect(Math.hypot(mx, my), `${seconds.toFixed(2)}초 ${key}번이 튐`).toBeLessThanOrEqual(runner.speed * 1.5 * dt + 1e-6);
      // 가는 방향의 반대로 물러서지 않는다.
      expect(mx * was.dx + my * was.dy, `${seconds.toFixed(2)}초 ${key}번이 뒤로 감`).toBeGreaterThanOrEqual(-1e-6);
    }
    each?.(shown, seconds);
    before = shown; copy = new Map([...before].map(([key, bus]) => [key, { ...bus }]));
  }
  return before;
}

const straight = (y: number, pass?: (distance: number) => number) => lane([[0, y], [3000, y]], pass);

describe("멈춘 화면에서 자리 잡기", () => {
  it("같은 차로에서 겹친 버스는 뒤따르는 쪽이 간격만큼 물러난다", () => {
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: 100, speed: CITY }, { key: 2, lane: road, start: 104, speed: CITY }];
    const shown = world(fleet).at(0);
    expect(shown.get(2)!.x).toBeCloseTo(104, 6);
    expect(shown.get(2)!.lag).toBe(0);
    expect(shown.get(1)!.x).toBeCloseTo(104 - LONG - GAP, 2);
    expect(shown.get(1)!.lag).toBeCloseTo(LONG + GAP - 4, 2);
    expect(anyOverlap(shown, fleet)).toBe("");
  });

  it("여러 대가 겹쳐 있으면 맨 앞 버스부터 차례로 줄을 세운다", () => {
    const road = straight(0), fleet: Runner[] = [109, 100, 106, 103].map((start, key) => ({ key, lane: road, start, speed: CITY }));
    const shown = world(fleet).at(0);
    // 시간표로 앞선 순서(109, 106, 103, 100m)대로 선다.
    const xs = [0, 2, 3, 1].map(key => shown.get(key)!.x);
    expect(xs[0]).toBeCloseTo(109, 6);
    for (let i = 1; i < xs.length; i++) expect(xs[i - 1] - xs[i]).toBeCloseTo(LONG + GAP, 1);
    expect(anyOverlap(shown, fleet)).toBe("");
  });

  it("옆 차로의 버스와 마주 오는 버스는 건드리지 않는다", () => {
    const west = lane([[3000, 0.4], [0, 0.4]]);
    const fleet: Runner[] = [{ key: 1, lane: straight(0), start: 100, speed: CITY }, { key: 2, lane: straight(-LANE), start: 102, speed: CITY }, { key: 3, lane: west, start: 2895, speed: CITY }];
    const shown = world(fleet).at(0);
    for (const bus of shown.values()) expect(bus.lag).toBe(0);
    expect(shown.get(1)!.x).toBeCloseTo(100, 6);
  });

  it("같은 시각이면 지나온 과정과 상관없이 같은 자리가 된다", () => {
    const road = straight(0, () => 1);
    const fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 40, speed: CITY }, { key: 3, lane: road, start: 44, speed: CITY }];
    const moving = world(fleet);
    run(fleet, moving.at, 0, 20, 1 / 30);
    // 시각이 크게 뛰면 시간표 자리에서 다시 자리를 잡는다.
    const jumped = moving.at(500), fresh = world(fleet).at(500);
    for (const [key, bus] of fresh) {
      expect(jumped.get(key)!.x).toBeCloseTo(bus.x, 6);
      expect(jumped.get(key)!.y).toBeCloseTo(bus.y, 6);
    }
    expect(anyOverlap(jumped, fleet)).toBe("");
  });
});

describe("달리는 버스의 간격", () => {
  it("옆 차로가 없으면 빠른 버스도 느린 버스 뒤를 간격을 두고 따라간다", () => {
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 60, speed: CITY }];
    const { at } = world(fleet), shown = run(fleet, at, 0, 60, 1 / 30);
    const fast = shown.get(1)!, slow = shown.get(2)!;
    expect(slow.lag).toBeCloseTo(0, 6);
    expect(slow.x - fast.x - LONG).toBeGreaterThan(GAP - 0.5);
    expect(slow.x - fast.x - LONG).toBeLessThan(GAP + 0.5);
    expect(fast.off).toBe(0);
    // 따라잡은 뒤로는 시간표보다 계속 늦어진다.
    expect(fast.lag).toBeGreaterThan(30);
  });

  it("시각을 빨리 돌려 걸음이 길어져도 겹치지 않는다", () => {
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 30, speed: CITY }, { key: 3, lane: road, start: 55, speed: CITY }];
    const { at } = world(fleet), shown = run(fleet, at, 0, 40, 1);
    expect(shown.get(2)!.x - shown.get(1)!.x).toBeGreaterThan(LONG);
    expect(shown.get(3)!.x - shown.get(2)!.x).toBeGreaterThan(LONG);
  });

  it("걸음이 몇 초로 길어져도 나눠 굴려, 겹치지 않고 처음부터 다시 잡지도 않는다", () => {
    // 시각을 60배로 돌리다 화면이 잠깐 멈추면 한 걸음이 몇 초가 된다.
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 30, speed: CITY }];
    const { at } = world(fleet), shown = run(fleet, at, 0, 200, 5);
    expect(shown.get(2)!.x - shown.get(1)!.x - LONG).toBeGreaterThan(GAP - 0.6);
    expect(shown.get(2)!.x - shown.get(1)!.x - LONG).toBeLessThan(GAP + 3);
    // 처음부터 다시 잡았다면 늦은 거리가 한 줄 간격으로 돌아가 있다.
    expect(shown.get(1)!.lag).toBeGreaterThan(250);
  });

  it("긴 걸음 사이에 떠날 시각이 된 버스도 제때 기점에서 나온다", () => {
    // 5초 걸음 도중인 2초에 기점을 떠나는 버스. 그 앞으로 다른 버스가 지나가고 있지 않다.
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: -2 * CITY, speed: CITY }];
    const { at } = world(fleet);
    at(0);
    const bus = at(5).get(1)!;
    expect(bus.hidden).toBe(false);
    // 나눠 굴리는 한 걸음(1초)의 처음부터 달린 것으로 치므로, 그 한 걸음만큼까지는 앞서 있을 수 있다.
    expect(bus.x).toBeGreaterThan(3 * CITY - 0.5);
    expect(bus.x).toBeLessThan(4 * CITY + 0.5);
  });

  it("길이 갈리면 늦은 만큼 빨리 달려 시간표를 따라잡는다", () => {
    // 뒤따르던 버스의 앞 버스가 300m에서 다른 길로 빠진다.
    const road = straight(0), turning = lane([[0, 0], [300, 0], [1200, -600]]);
    const fleet: Runner[] = [{ key: 1, lane: road, start: 96, speed: CITY }, { key: 2, lane: turning, start: 100, speed: CITY }];
    const { at } = world(fleet);
    expect(at(0).get(1)!.lag).toBeCloseTo(LONG + GAP - 4, 2);
    let fastest = 0, before = at(0).get(1)!.x;
    const shown = run(fleet, at, 0, 110, 1 / 30, (now, seconds) => {
      const x = now.get(1)!.x;
      fastest = Math.max(fastest, (x - before) * 30);
      before = x;
      // 같은 길을 가는 동안에는 간격을 지킨다.
      if (seconds < 40) expect(now.get(1)!.lag).toBeCloseTo(LONG + GAP - 4, 1);
    });
    expect(shown.get(1)!.lag).toBeLessThan(0.5);
    expect(fastest).toBeLessThan(CITY * 1.41);
    expect(fastest).toBeGreaterThan(CITY * 1.2);
  });

  it("두 길이 만나는 곳에서는 한쪽이 양보하고 이어서 간다", () => {
    const main = straight(0), joining = lane([[0, 60], [200, 0], [3000, 0]]);
    const reach = Math.hypot(200, 60);
    // 두 버스가 합류점(200, 0)에 같은 시각에 닿는 시간표다.
    const fleet: Runner[] = [{ key: 1, lane: main, start: 0, speed: CITY }, { key: 2, lane: joining, start: reach - 200, speed: CITY }];
    const { at } = world(fleet);
    // 만나기 전에는 둘 다 시간표대로 온다.
    for (const bus of at(20).values()) expect(bus.lag).toBe(0);
    const shown = run(fleet, at, 20, 80, 1 / 30), a = shown.get(1)!, b = shown.get(2)!;
    expect(Math.abs(a.y)).toBeLessThan(0.01);
    expect(Math.abs(b.y)).toBeLessThan(0.01);
    expect(Math.abs(a.x - b.x) - LONG).toBeGreaterThan(GAP - 0.6);
    expect(Math.abs(a.x - b.x) - LONG).toBeLessThan(GAP + 0.6);
  });

  it("시각이 멈추면 그 자리에 그대로 있다", () => {
    const road = straight(0, () => 1), fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 30, speed: CITY }];
    const { at } = world(fleet), moving = run(fleet, at, 0, 14, 1 / 30), kept = { ...moving.get(1)! };
    // 앞지르는 중에 멈춘다.
    expect(Math.abs(kept.off)).toBeGreaterThan(0.5);
    for (let i = 0; i < 3; i++) {
      const still = at(420 / 30).get(1)!;
      expect([still.x, still.y, still.dx, still.dy, still.off]).toEqual([kept.x, kept.y, kept.dx, kept.dy, kept.off]);
    }
  });

  it("달리다 멈춘 화면에서는 자리가 달라져도 처음부터 다시 잡지 않는다", () => {
    const road = straight(0, () => 1), fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 30, speed: CITY }];
    const { at } = world(fleet), moving = run(fleet, at, 0, 14, 1 / 30), kept = { ...moving.get(1)! };
    expect(Math.abs(kept.off)).toBeGreaterThan(0.5);
    // 멈춘 채로 차로 자료가 도착하거나 화면 배율이 바뀐다. 앞지르던 버스는 앞지르던 자리에 그대로 있다.
    const still = at(420 / 30, true).get(1)!;
    expect([still.x, still.y, still.off]).toEqual([kept.x, kept.y, kept.off]);
  });

  it("한 번도 굴리지 않은 멈춘 화면은 자리가 달라지면 시간표 자리에서 다시 잡는다", () => {
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: 100, speed: CITY }, { key: 2, lane: road, start: 104, speed: CITY }];
    const { at } = world(fleet);
    expect(at(0).get(1)!.x).toBeCloseTo(104 - LONG - GAP, 2);
    // 뒤 버스가 먼저 그려졌더라도, 앞 버스가 더해진 뒤에는 시간표 순서대로 선다.
    fleet.unshift({ key: 3, lane: road, start: 110, speed: CITY });
    const again = at(0, true);
    expect(again.get(3)!.x).toBeCloseTo(110, 6);
    expect(again.get(2)!.x).toBeCloseTo(110 - LONG - GAP, 2);
    expect(again.get(1)!.x).toBeCloseTo(110 - 2 * (LONG + GAP), 2);
  });

  it("서서히 켜는 동안에는 시간표 자리와 잡은 자리 사이에 둔다", () => {
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: 100, speed: CITY }, { key: 2, lane: road, start: 104, speed: CITY }];
    const { at } = world(fleet);
    expect(at(0, false, 0.5).get(1)!.x).toBeCloseTo(100 - (LONG + GAP - 4) / 2, 2);
    expect(at(0, false, 0).get(1)!.x).toBeCloseTo(100, 6);
    expect(at(0, false, 1).get(1)!.x).toBeCloseTo(104 - LONG - GAP, 2);
  });
});

describe("기점에서 나오기", () => {
  // 세 노선이 같은 기점에서 같은 시각에 떠난다.
  const terminal = () => { const road = straight(0); return [1, 2, 3].map((key): Runner => ({ key, lane: road, start: 0, speed: CITY })); };

  it("멈춘 화면에서는 한 대만 그리고 나머지는 차례를 기다린다", () => {
    const fleet = terminal(), shown = world(fleet).at(0.2);
    expect([...shown.values()].filter(bus => !bus.hidden).map(bus => bus.trip)).toEqual([1]);
    expect(shown.get(1)!.lag).toBe(0);
    // 기점을 조금 지난 뒤의 화면에서도 물러설 자리가 없는 버스는 나오지 않은 것으로 둔다.
    const later = world(fleet).at(4);
    expect([...later.values()].filter(bus => !bus.hidden).length).toBe(2);
    expect(anyOverlap(later, fleet)).toBe("");
  });

  it("앞 버스가 빠지는 대로 한 대씩 나와 줄지어 간다", () => {
    const fleet = terminal(), { at } = world(fleet), seen = new Map<number, number>();
    const shown = run(fleet, at, -1, 40, 1 / 30, (now, seconds) => {
      for (const bus of now.values()) if (!bus.hidden && !seen.has(bus.trip)) seen.set(bus.trip, seconds);
    });
    // 나온 순서대로 앞 버스가 간격만큼 빠질 때마다 한 대씩이다.
    expect([...seen.keys()]).toEqual([1, 2, 3]);
    expect(seen.get(2)! - seen.get(1)!).toBeCloseTo((LONG + GAP) / CITY, 0);
    expect(seen.get(3)! - seen.get(2)!).toBeCloseTo((LONG + GAP) / CITY, 0);
    const xs = [1, 2, 3].map(key => shown.get(key)!.x);
    expect(xs[0] - xs[1]).toBeCloseTo(LONG + GAP, 0);
    expect(xs[1] - xs[2]).toBeCloseTo(LONG + GAP, 0);
    for (const bus of shown.values()) expect(bus.hidden).toBe(false);
  });

  it("지나가는 버스가 있으면 그 버스가 지나간 뒤에 나온다", () => {
    const road = straight(0), joining = lane([[200, 0], [3000, 0]]);
    // 200m 지점이 기점인 노선의 버스가, 다른 버스가 그 자리를 지나는 바로 그때 떠나는 시간표다.
    const fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: CITY }, { key: 2, lane: joining, start: -200 + 4, speed: CITY }];
    const { at } = world(fleet);
    let appeared = Infinity;
    const shown = run(fleet, at, 30, 80, 1 / 30, now => {
      const leaving = now.get(2);
      if (leaving && !leaving.hidden) appeared = Math.min(appeared, now.get(1)!.x - leaving.x);
    });
    // 나오는 순간 지나간 버스는 이미 간격만큼 앞에 있다.
    expect(appeared).toBeGreaterThan(LONG + GAP - 0.5);
    expect(shown.get(2)!.hidden).toBe(false);
    expect(shown.get(1)!.x - shown.get(2)!.x).toBeGreaterThan(LONG + GAP - 0.5);
  });

  it("같은 자리에 겹쳐 들어온 버스는 한쪽이 물러나 떨어진다", () => {
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: 500, speed: CITY }];
    const { at } = world(fleet);
    at(0); at(0.1);
    // 달리는 중에 똑같은 자리에 버스가 하나 더 나타난다(화면 밖에서 들어오는 경우).
    fleet.push({ key: 2, lane: road, start: 500, speed: CITY });
    let last = new Map<number, Shown>();
    for (let i = 2; i <= 300; i++) last = at(i / 10);
    expect(Math.abs(last.get(1)!.x - last.get(2)!.x)).toBeCloseTo(LONG + GAP, 0);
    // 앞에 남은 쪽은 시간표대로 간다.
    expect(Math.min(last.get(1)!.lag, last.get(2)!.lag)).toBeCloseTo(0, 3);
  });
});

describe("앞지르기", () => {
  it("옆 차로가 이어진 곳에서는 빠른 버스가 왼쪽 차로로 비켜 앞지른 뒤 돌아온다", () => {
    const road = straight(0, () => 1), fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 60, speed: CITY }];
    const { at } = world(fleet);
    let widest = 0, steepest = 0, passedAt = Infinity;
    const shown = run(fleet, at, 0, 70, 1 / 30, (now, seconds) => {
      const fast = now.get(1)!, slow = now.get(2)!;
      widest = Math.max(widest, -fast.off);
      // 차체는 가는 방향에서 15°보다 더 틀어지지 않는다.
      steepest = Math.max(steepest, Math.abs(fast.dy));
      expect(fast.off).toBeLessThanOrEqual(1e-9);
      if (fast.x > slow.x + LONG && fast.off === 0) passedAt = Math.min(passedAt, seconds);
    });
    const fast = shown.get(1)!, slow = shown.get(2)!;
    expect(widest).toBeCloseTo(LANE, 2);
    expect(steepest).toBeLessThan(Math.sin(15 * Math.PI / 180));
    expect(steepest).toBeGreaterThan(Math.sin(5 * Math.PI / 180));
    // 따라잡은 지 30초 안에 앞지르고 제 차로로 돌아와 있다.
    expect(passedAt).toBeLessThan(65);
    expect(fast.x).toBeGreaterThan(slow.x + LONG);
    expect(fast.off).toBe(0);
    expect(fast.y).toBeCloseTo(0, 6);
    expect(fast.dy).toBeCloseTo(0, 3);
    // 둘 다 시간표로 돌아온다.
    expect(Math.abs(fast.lag)).toBeLessThan(3);
    expect(Math.abs(slow.lag)).toBeLessThan(3);
  });

  it("가운데 차로를 달리는 버스는 오른쪽 차로로 비켜 앞지른다", () => {
    const road = straight(0, () => -1), fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 60, speed: CITY }];
    const { at } = world(fleet);
    let widest = 0;
    const shown = run(fleet, at, 0, 70, 1 / 30, now => { widest = Math.max(widest, now.get(1)!.off); });
    expect(widest).toBeCloseTo(LANE, 2);
    expect(shown.get(1)!.x).toBeGreaterThan(shown.get(2)!.x + LONG);
    expect(shown.get(1)!.off).toBe(0);
  });

  it("빠르기가 같은 버스는 앞지르지 않고 줄지어 간다", () => {
    const road = straight(0, () => 1), fleet: Runner[] = [{ key: 1, lane: road, start: 96, speed: CITY }, { key: 2, lane: road, start: 100, speed: CITY }];
    const { at } = world(fleet), shown = run(fleet, at, 0, 60, 1 / 30, now => { expect(now.get(1)!.off).toBe(0); });
    expect(shown.get(2)!.x - shown.get(1)!.x - LONG).toBeCloseTo(GAP, 1);
  });

  it("조금 빠른 버스도 느린 버스를 앞지른다", () => {
    const road = straight(0, () => 1), fleet: Runner[] = [{ key: 1, lane: road, start: 80, speed: TRUNK }, { key: 2, lane: road, start: 100, speed: CITY }];
    const { at } = world(fleet), shown = run(fleet, at, 0, 90, 1 / 30);
    expect(shown.get(1)!.x).toBeGreaterThan(shown.get(2)!.x + LONG);
    expect(shown.get(1)!.off).toBe(0);
  });

  it("옆 차로에 버스가 나란히 있으면 나가지 않고 기다린다", () => {
    const road = straight(0, () => 1), left = straight(-LANE);
    // 느린 버스 둘이 두 차로를 나란히 막고 간다.
    const fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 60, speed: CITY }, { key: 3, lane: left, start: 52, speed: CITY }];
    const { at } = world(fleet), shown = run(fleet, at, 0, 80, 1 / 30, now => { expect(now.get(1)!.off).toBe(0); });
    expect(shown.get(1)!.x).toBeLessThan(shown.get(2)!.x - LONG);
  });

  it("옆 차로가 곧 끝나는 곳에서는 앞지르기를 시작하지 않고, 하던 앞지르기는 그 안에 마친다", () => {
    // 표시는 옆 차로가 120m 넘게 남은 자리에만 있다. 차로는 550m에서 끝난다.
    const END = 550, road = straight(0, distance => distance < END - 120 ? 1 : 0);
    for (const start of [300, 200, 140, 90, 40]) {
      const fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start, speed: CITY }];
      const { at } = world(fleet);
      // 옆 차로가 끝난 뒤에 따라잡았으면 느린 버스를 따라간다.
      run(fleet, at, 0, 160, 1 / 30, now => {
        const fast = now.get(1);
        // 차로가 끝난 뒤에는 옆으로 나가 있지 않다.
        if (fast && fast.x > END) expect(Math.abs(fast.off), `느린 버스가 ${start}m 앞에서 출발`).toBeLessThan(0.05);
      });
    }
  });

  it("줄지어 가는 느린 버스들을 한 번에 앞지른다", () => {
    const road = straight(0, () => 1);
    const fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 60, speed: CITY }, { key: 3, lane: road, start: 60 + LONG + GAP, speed: CITY }];
    const { at } = world(fleet);
    let returns = 0, wasOut = false;
    const shown = run(fleet, at, 0, 80, 1 / 30, now => {
      const out = now.get(1)!.off !== 0;
      if (wasOut && !out) returns++;
      wasOut = out;
    });
    expect(returns).toBe(1);
    expect(shown.get(1)!.x).toBeGreaterThan(shown.get(3)!.x + LONG);
  });

  it("옆 차로가 끝나는데 제 차로가 줄지어 있으면 뒤 버스가 틈을 내주고 그 사이로 들어간다", () => {
    // 느린 버스 넷이 간격만 두고 줄지어 간다. 옆 차로는 빠른 버스가 줄의 가운데쯤에 있을 때 끝난다.
    for (const END of [380, 400, 420, 440, 460]) {
      const road = straight(0, distance => distance < END - 120 ? 1 : 0);
      const fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, ...[0, 1, 2, 3].map((n): Runner => ({ key: 2 + n, lane: road, start: 40 + n * (LONG + GAP), speed: CITY }))];
      const { at } = world(fleet);
      let slowest = Infinity, before = at(0);
      const shown = run(fleet, at, 0, 140, 1 / 30, (now, seconds) => {
        const fast = now.get(1)!;
        if (fast.x > END) expect(Math.abs(fast.off), `차로가 ${END}m에서 끝남, ${seconds.toFixed(1)}초`).toBeLessThan(0.05);
        // 틈을 내주는 버스도 멈춰 서지는 않는다.
        for (const [key, bus] of now) if (key !== 1 && seconds > 1) slowest = Math.min(slowest, (bus.x - before.get(key)!.x) * 30);
        before = new Map([...now].map(([key, bus]) => [key, { ...bus }]));
      });
      expect(shown.get(1)!.off).toBe(0);
      expect(slowest, `차로가 ${END}m에서 끝남`).toBeGreaterThan(CITY * 0.3);
      // 줄 안에 들어가 앞뒤 버스와 간격을 두고 간다.
      const xs = [...shown.values()].map(bus => bus.x).sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1] - LONG).toBeGreaterThan(GAP - 0.6);
    }
  });
});

describe("시간표보다 늦어진 버스", () => {
  it("옆 차로가 없으면 아무리 늦어져도 앞 버스를 지나치지 않고 뒤따른다", () => {
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 20, speed: CITY }];
    const { at } = world(fleet), shown = run(fleet, at, 0, 240, 1 / 30), fast = shown.get(1)!, slow = shown.get(2)!;
    expect(slow.x - fast.x - LONG).toBeCloseTo(GAP, 1);
    expect(fast.lag).toBeGreaterThan(300);
    expect(slow.lag).toBeCloseTo(0, 6);
  });

  it("길이 갈린 뒤에는 조금만 따라잡고 늦은 채로 달린다", () => {
    // 느린 버스가 900m에서 다른 길로 빠진다. 그때까지 빠른 버스는 200m 넘게 늦어져 있다.
    const road = straight(0), turning = lane([[0, 0], [900, 0], [1800, -900]]);
    const fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: turning, start: 20, speed: CITY }];
    const { at } = world(fleet);
    let most = 0, fastest = 0, before = 0;
    const shown = run(fleet, at, 0, 330, 1 / 30, now => {
      const fast = now.get(1)!;
      most = Math.max(most, fast.lag); fastest = Math.max(fastest, (fast.x - before) * 30); before = fast.x;
    });
    expect(most).toBeGreaterThan(200);
    // 따라잡는 거리는 60m까지다. 나머지는 늦은 채로 둔다.
    expect(shown.get(1)!.lag).toBeCloseTo(most - 60, 0);
    expect(fastest).toBeLessThan(REGIONAL * 1.41);
  });

  it("시간표 자리가 화면 둘레를 벗어나도, 늦게 오는 버스는 화면을 지날 때까지 이어서 간다", () => {
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 20, speed: CITY }];
    const view: TrafficBounds = { west: -50, east: 500, north: -50, south: 50 }, { at } = world(fleet, view);
    let last = 0, seenUntil = 0, dueLeft = 0;
    for (let i = 0; i <= 120 * 30; i++) {
      const seconds = i / 30, fast = at(seconds).get(1);
      if (!dueLeft && REGIONAL * seconds > view.east) dueLeft = seconds;
      if (!fast) continue;
      // 사라지기 전까지 끊기지 않고 앞으로만 간다.
      expect(fast.x - last).toBeGreaterThanOrEqual(-1e-6);
      expect(fast.x - last).toBeLessThan(REGIONAL * 1.5 / 30 + 1e-6);
      last = fast.x; seenUntil = seconds;
    }
    // 시간표로는 80초쯤에 화면 둘레를 벗어나지만, 실제로 벗어날 때까지 남아 있다.
    expect(seenUntil).toBeGreaterThan(dueLeft + 15);
    expect(last).toBeGreaterThan(view.east - 1);
  });

  it("굴리는 범위의 가장자리에서는 시간표 자리 쪽으로 서서히 되돌린다", () => {
    const road = straight(0), fleet: Runner[] = [{ key: 1, lane: road, start: 0, speed: REGIONAL }, { key: 2, lane: road, start: 20, speed: CITY }];
    const view: TrafficBounds = { west: -50, east: 500, north: -50, south: 50 }, { at, has } = world(fleet, view, 100);
    let last = -1, lastLag = 0, fastest = 0;
    for (let i = 0; i <= 120 * 30; i++) {
      const seconds = i / 30, fast = at(seconds).get(1);
      if (!fast) { expect(has(1)).toBe(false); continue; }
      expect(has(1)).toBe(true);
      if (last >= 0) { expect(fast.x - last).toBeGreaterThanOrEqual(-1e-6); fastest = Math.max(fastest, (fast.x - last) * 30); }
      last = fast.x; lastLag = fast.lag;
    }
    // 범위를 벗어나는 순간 그린 자리는 시간표 자리다. 그 뒤로는 범위 밖에서 시간표 자리에 그리는 쪽이 이어받는다.
    expect(lastLag).toBeGreaterThan(100);
    expect(last).toBeGreaterThan(view.east + lastLag - 2);
    // 가장자리를 지나는 동안에만 그만큼 빨리 움직인다.
    expect(fastest).toBeLessThan(CITY * 6);
  });

  it("시간표보다 먼저 종점에 닿은 버스는 종점에서 사라지고 다시 나타나지 않는다", () => {
    // 600m에서 끝나는 노선의 빠른 버스가 종점 앞에서 느린 버스를 앞질러 시간표보다 앞서 있다.
    const road = lane([[0, 0], [600, 0]], () => 1), longer = straight(0, () => 1);
    const fleet: Runner[] = [{ key: 1, lane: road, start: 380, speed: REGIONAL }, { key: 2, lane: longer, start: 420, speed: CITY }];
    const { at } = world(fleet);
    let farthest = 0, vanished = 0, ahead = 0;
    for (let i = 0; i <= 40 * 30; i++) {
      const seconds = i / 30, fast = at(seconds).get(1);
      if (fast && !fast.hidden) { expect(vanished, `${seconds.toFixed(2)}초에 다시 나타남`).toBe(0); farthest = Math.max(farthest, fast.x); ahead = Math.min(ahead, fast.lag); }
      else if (!vanished && farthest > 0) vanished = seconds;
    }
    expect(ahead).toBeLessThan(-5);
    expect(farthest).toBeLessThanOrEqual(600);
    expect(farthest).toBeGreaterThan(598);
    // 시간표로는 (600 - 380) ÷ 빠르기 초에 끝난다. 그보다 먼저 닿아 사라졌다.
    expect(vanished).toBeLessThan((600 - 380) / REGIONAL - 0.5);
  });

  it("같은 시각에 한 기점을 떠나는 버스가 많아도 모두 차례로 나온다", () => {
    const road = straight(0), fleet = [1, 2, 3, 4, 5, 6, 7].map((key): Runner => ({ key, lane: road, start: 0, speed: REGIONAL }));
    const { at } = world(fleet), shown = run(fleet, at, -1, 60, 1 / 30);
    const xs = [1, 2, 3, 4, 5, 6, 7].map(key => shown.get(key)!.x);
    for (const bus of shown.values()) expect(bus.hidden).toBe(false);
    for (let i = 1; i < xs.length; i++) expect(xs[i - 1] - xs[i] - LONG).toBeGreaterThan(GAP - 0.6);
    // 맨 앞은 시간표대로, 맨 뒤는 기다린 만큼 늦게 간다.
    expect(shown.get(1)!.lag).toBeCloseTo(0, 1);
    expect(shown.get(7)!.lag).toBeGreaterThan(20);
  });
});
