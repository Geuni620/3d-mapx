import { describe, expect, it } from "vitest";
import { buildRoadIndex, matchPath, onCarriageway, type MatchWay } from "./bus-lane-match";

// 좌표는 평면 m, 동쪽이 +x, 남쪽이 +y다. 우측통행이므로 동쪽으로 가는 버스는 길의 남쪽(+y) 차로를 탄다.

/** 옆 차로로 앞지를 수 없는 길. */
const NO_PASS = { forwardPass: 0, backwardPass: 0, forwardInnerPass: 0, backwardInnerPass: 0 };
/** 길가 차로에서는 왼쪽(가운데 쪽) 차로로, 가운데 차로에서는 오른쪽(길가 쪽) 차로로 앞지를 수 있는 길. */
const PASSABLE = { forwardPass: 1, backwardPass: 1, forwardInnerPass: -1, backwardInnerPass: -1 };
/** 양방향 4차로 큰길. 길가 차로의 한가운데가 중심선에서 4.65m다. */
function major(points: number[], nodes: number[], lane: Partial<MatchWay> = {}): MatchWay {
  return { points, nodes, forward: 4.65, backward: -4.65, forwardInner: 1.55, backwardInner: -1.55, half: 6.65, fillet: 5, bonus: 6, median: false, ...NO_PASS, ...lane };
}
function alley(points: number[], nodes: number[]): MatchWay {
  return { points, nodes, forward: 1.2, backward: -1.2, forwardInner: 1.2, backwardInner: -1.2, half: 2.7, fillet: 0, bonus: 0, median: false, ...NO_PASS };
}
/** 가운데 버스 전용 길 토막. */
function busway(from: number, to: number, node: number): MatchWay {
  return { points: [from, 0, to, 0], nodes: [node, node + 1], forward: 0, backward: Number.NaN, forwardInner: 0, backwardInner: Number.NaN, half: 1.75, fillet: 0, bonus: 10, median: true, ...NO_PASS };
}
/** 꼭짓점을 이은 길이를 거리로 삼은 노선 모양. */
function shape(...vertices: [number, number][]) {
  const along = [0];
  for (let i = 1; i < vertices.length; i++) along.push(along[i - 1] + Math.hypot(vertices[i][0] - vertices[i - 1][0], vertices[i][1] - vertices[i - 1][1]));
  return { points: vertices.flat(), along };
}
function at(path: ReturnType<typeof matchPath>, stamp: number): [number, number] {
  let k = 1;
  while (k < path.stamps.length - 1 && path.stamps[k] < stamp) k++;
  const t = (stamp - path.stamps[k - 1]) / (path.stamps[k] - path.stamps[k - 1]);
  return [path.points[k * 2 - 2] + (path.points[k * 2] - path.points[k * 2 - 2]) * t, path.points[k * 2 - 1] + (path.points[k * 2 + 1] - path.points[k * 2 - 1]) * t];
}
/** 노선을 stamp(m)만큼 따라온 자리의 앞지르기 표시. */
function passAt(path: ReturnType<typeof matchPath>, stamp: number) {
  let k = 0;
  while (k < path.stamps.length - 2 && path.stamps[k + 1] <= stamp) k++;
  return path.pass[k];
}
/** 버스가 받은 거리 1m를 가는 동안 실제로 가장 멀리 움직이는 거리(m). 차로를 바꾸는 곳에서 순간이동하면 커진다. */
function fastestPace(path: ReturnType<typeof matchPath>) {
  let most = 0;
  for (let k = 1; k < path.stamps.length; k++) {
    const gone = path.stamps[k] - path.stamps[k - 1];
    if (gone > 0.5) most = Math.max(most, Math.hypot(path.points[k * 2] - path.points[k * 2 - 2], path.points[k * 2 + 1] - path.points[k * 2 - 1]) / gone);
  }
  return most;
}

describe("matchPath", () => {
  const road = major([0, 0, 600, 0], [1, 2]);

  it("길 가운데를 따라가는 노선을 진행 방향의 길가 차로로 옮긴다", () => {
    const index = buildRoadIndex([road]);
    const east = shape([50, 0.5], [550, 0.5]), west = shape([550, -0.5], [50, -0.5]);
    const going = matchPath(index, east.points, east.along), coming = matchPath(index, west.points, west.along);
    expect(going.matched).toBe(going.samples);
    for (let k = 0; k < going.stamps.length; k++) expect(going.points[k * 2 + 1]).toBeCloseTo(4.65, 2);
    for (let k = 0; k < coming.stamps.length; k++) expect(coming.points[k * 2 + 1]).toBeCloseTo(-4.65, 2);
    // 곧은 길은 양 끝 점만 남는다. 거리는 받은 값 그대로다.
    expect(going.stamps.length).toBe(2);
    expect([going.stamps[0], going.stamps[1]]).toEqual([0, 500]);
  });

  it("나란한 골목이 가까워도 큰길에 걸친 노선은 큰길 차로에 둔다", () => {
    const index = buildRoadIndex([road, alley([0, 13, 600, 13], [3, 4])]);
    // 큰길 차도 가장자리(6.65m)를 조금 벗어나 골목 쪽으로 치우친 모양.
    const leaning = shape([50, 9.5], [550, 9.5]), path = matchPath(index, leaning.points, leaning.along);
    for (let k = 0; k < path.stamps.length; k++) expect(path.points[k * 2 + 1]).toBeCloseTo(4.65, 2);
    // 골목 한가운데를 지나는 모양은 골목에 둔다.
    const inside = shape([50, 13], [550, 13]), other = matchPath(index, inside.points, inside.along);
    for (let k = 0; k < other.stamps.length; k++) expect(other.points[k * 2 + 1]).toBeCloseTo(14.2, 2);
  });

  it("일방통행을 거스르는 길에는 맞추지 않는다", () => {
    const index = buildRoadIndex([major([0, 0, 600, 0], [1, 2], { backward: Number.NaN, backwardInner: Number.NaN })]);
    const against = shape([550, 0], [50, 0]), path = matchPath(index, against.points, against.along);
    expect(path.matched).toBe(0);
    expect(Array.from(path.points)).toEqual(Array.from(path.raw));
  });

  it("길이 없는 곳에서는 받은 모양을 그대로 둔다", () => {
    const index = buildRoadIndex([road]);
    const depot = shape([100, 200], [300, 260], [500, 200]), path = matchPath(index, depot.points, depot.along);
    expect(path.matched).toBe(0);
    expect(at(path, 100)[1]).toBeCloseTo(200 + 60 * 100 / Math.hypot(200, 60), 1);
  });

  it("우회전과 좌회전에서 차도를 벗어나지 않고 순간이동 없이 다음 길의 차로로 넘어간다", () => {
    // 동서 길과, 그 동쪽 끝에서 남북으로 뻗은 길.
    const ways = [major([-300, 0, 0, 0], [1, 2]), major([0, 0, 0, 300], [2, 3]), major([0, 0, 0, -300], [2, 4])];
    const index = buildRoadIndex(ways);
    for (const [name, end, side] of [["우회전", 250, -4.65], ["좌회전", -250, 4.65]] as const) {
      const turn = shape([-250, 0], [0, 0], [0, end]), path = matchPath(index, turn.points, turn.along);
      expect(path.matched, name).toBe(path.samples);
      expect(at(path, 100)[1], name).toBeCloseTo(4.65, 1);
      // 남쪽으로 가면 서쪽(-x), 북쪽으로 가면 동쪽(+x) 차로다.
      expect(at(path, 400)[0], name).toBeCloseTo(side, 1);
      // 우회전은 둥글린 모퉁이를 따라 돈다. 그 자리는 곧은 차도 띠로만 보는 onCarriageway가 차도로 세지 않으므로 다음 시험에서 따로 본다.
      if (end < 0) for (let stamp = 0; stamp <= 500; stamp += 2) { const [x, y] = at(path, stamp); expect(onCarriageway(index, x, y, 1.25), `${name} ${stamp}m`).toBe(true); }
      expect(fastestPace(path), name).toBeLessThan(1.6);
    }
  });

  /**
   * 동쪽으로 가는 차로(y = 4.65)에서 남쪽으로 가는 차로(x = -4.65)로 우회전하는 길을 얼마나 바르게 도는지.
   * 두 차로가 만나는 점의 남서쪽이 모퉁이 보도이고, 차도 가장자리(6.65m)가 반경 5m로 둥글려 있다(중심 (-11.65, 11.65)).
   */
  function cornering(path: ReturnType<typeof matchPath>, from: number, to: number) {
    const kerbGap = (x: number, y: number) => x < -11.65 ? 6.65 - y : y > 11.65 ? x + 6.65 : Math.hypot(x + 11.65, y - 11.65) - 5;
    let tightest = Infinity, swing = -Infinity, backward = 0, eastmost = -Infinity;
    for (let stamp = from; stamp <= to; stamp += 0.5) {
      const [x, y] = at(path, stamp), [nx, ny] = at(path, stamp + 0.5);
      tightest = Math.min(tightest, kerbGap(x, y));
      // 교차로 안쪽(북동)으로 차로 밖까지 나간 폭.
      swing = Math.max(swing, Math.min(x + 4.65, -(y - 4.65)));
      // 가는 쪽(처음엔 동쪽, 나중엔 남쪽)의 반대로 물러서는 거리.
      backward = Math.max(backward, -(nx - x) - (ny - y));
      eastmost = Math.max(eastmost, x);
    }
    return { tightest, swing, backward, eastmost };
  }

  it("우회전은 둥글린 모퉁이 보도와 나란한 원호로 돌고, 되돌아가는 일 없이 지나간다", () => {
    const index = buildRoadIndex([major([-300, 0, 0, 0], [1, 2]), major([0, 0, 0, 300], [2, 3])]);
    const turn = shape([-250, 0], [0, 0], [0, 250]), path = matchPath(index, turn.points, turn.along);
    const { tightest, swing, backward, eastmost } = cornering(path, 200, 300);
    // 버스 반폭(1.25m)보다 넉넉히 떨어져 돈다.
    expect(tightest).toBeGreaterThan(1.6);
    expect(swing).toBeLessThan(0.2);
    expect(backward).toBeLessThan(0.05);
    // 남쪽으로 가는 차로를 지나쳐 나가지 않는다.
    expect(eastmost).toBeLessThan(-4.65 + 0.2);
    expect(fastestPace(path)).toBeLessThan(1.2);
  });

  it("노선 모양이 교차로를 지나쳐 꺾이고 건너편 길의 차로 수가 달라도 같은 원호로 돈다", () => {
    // 교차로 동쪽은 6차로라 길가 차로가 3.1m 더 바깥이다. 노선 모양은 교차로를 20m 지나친 뒤 남쪽으로 꺾인다(기관 자료가 길에서 그만큼 어긋난 경우).
    const wide = major([0, 0, 300, 0], [2, 5], { forward: 7.75, backward: -7.75, half: 9.75 });
    const index = buildRoadIndex([major([-300, 0, 0, 0], [1, 2]), wide, major([0, 0, 0, 300], [2, 3])]);
    const turn = shape([-250, 0], [20, 0], [20, 250]), path = matchPath(index, turn.points, turn.along);
    expect(path.matched).toBe(path.samples);
    const { tightest, swing, backward, eastmost } = cornering(path, 200, 340);
    expect(tightest).toBeGreaterThan(1.6);
    expect(swing).toBeLessThan(0.2);
    expect(backward).toBeLessThan(0.05);
    // 지나친 자리(동쪽 길의 차로)까지 나갔다 돌아오지 않는다.
    expect(eastmost).toBeLessThan(-4.65 + 0.2);
    expect(fastestPace(path)).toBeLessThan(1.2);
    expect(at(path, 400)[0]).toBeCloseTo(-4.65, 1);
  });

  it("좌회전은 교차로 안을 큰 원호로 돈다", () => {
    const index = buildRoadIndex([major([-300, 0, 0, 0], [1, 2]), major([0, 0, 0, -300], [2, 4])]);
    const turn = shape([-250, 0], [0, 0], [0, -250]), path = matchPath(index, turn.points, turn.along);
    // 동쪽으로 가는 차로(y = 4.65)와 북쪽으로 가는 차로(x = 4.65)에 닿는 반경 12m 원호의 한가운데는 (1.14, 1.14)다.
    let nearest = Infinity, backward = 0;
    for (let stamp = 200; stamp <= 300; stamp += 0.5) {
      const [x, y] = at(path, stamp), [nx, ny] = at(path, stamp + 0.5);
      nearest = Math.min(nearest, Math.hypot(x - 1.14, y - 1.14));
      backward = Math.max(backward, -(nx - x) + (ny - y));
    }
    expect(nearest).toBeLessThan(0.5);
    expect(backward).toBeLessThan(0.05);
    expect(fastestPace(path)).toBeLessThan(1.3);
  });

  it("가운데 버스 길 토막 사이에서는 큰길의 가운데 차로를 달리고, 그 앞뒤에서는 길가 차로를 달린다", () => {
    const index = buildRoadIndex([major([0, 0, 900, 0], [1, 2]), busway(200, 300, 10), busway(500, 600, 20)]);
    const line = shape([20, 0], [880, 0]), path = matchPath(index, line.points, line.along);
    // 점을 덜어낼 때 0.2m까지 어긋날 수 있다.
    const lateral = (stamp: number) => at(path, stamp)[1];
    expect(Math.abs(lateral(40) - 4.65)).toBeLessThan(0.25);
    expect(Math.abs(lateral(230))).toBeLessThan(0.25);
    expect(Math.abs(lateral(380) - 1.55)).toBeLessThan(0.25);
    expect(Math.abs(lateral(530))).toBeLessThan(0.25);
    expect(Math.abs(lateral(820) - 4.65)).toBeLessThan(0.25);
    // 길가 차로와 가운데 차로 사이는 60m에 걸쳐 옮겨 간다.
    expect(lateral(150)).toBeGreaterThan(0.5);
    expect(lateral(150)).toBeLessThan(4.4);
    expect(fastestPace(path)).toBeLessThan(1.6);
  });

  it("모퉁이를 지나쳤다 돌아오는 모양에서는 나갔다 오지 않고 그 자리에서 기다린다", () => {
    const index = buildRoadIndex([road]);
    // 동쪽으로 가다가 300m 지점에서 북쪽으로 12m 나갔다가 돌아온 뒤 계속 간다(기관 자료에 흔한 꼬임).
    const spur = shape([50, 0], [300, 0], [300, -12], [300, 0], [550, 0]), path = matchPath(index, spur.points, spur.along);
    expect(path.matched).toBe(path.samples);
    // 나갔다 오는 24m 동안 버스는 차로 위에서 갈림목 둘레 몇 m 안에 머문다(제자리로 돌아온 것으로 보는 거리가 5m다).
    for (const stamp of [252, 262, 272]) {
      const [x, y] = at(path, stamp);
      expect(Math.abs(x - 300), `${stamp}m`).toBeLessThan(5.5);
      expect(Math.abs(y - 4.65), `${stamp}m`).toBeLessThan(0.25);
    }
    expect(at(path, 272)[0]).toBeGreaterThanOrEqual(at(path, 252)[0]);
    for (let k = 0; k < path.stamps.length; k++) expect(Math.abs(path.points[k * 2 + 1] - 4.65)).toBeLessThan(0.25);
    // 받은 모양 위의 자리(조각을 나눌 때 쓴다)는 그대로다.
    expect(Math.min(...Array.from(path.raw).filter((_, k) => k % 2 === 1))).toBeLessThan(-5);
    expect(path.stamps[path.stamps.length - 1]).toBeCloseTo(524, 6);
  });

  it("같은 쪽 옆 차로가 120m 넘게 이어지는 자리에만 앞지르기 표시를 남긴다", () => {
    const index = buildRoadIndex([major([0, 0, 600, 0], [1, 2], PASSABLE)]);
    const east = shape([50, 0.5], [550, 0.5]), path = matchPath(index, east.points, east.along);
    // 길가 차로에서는 왼쪽으로 앞지른다. 노선이 끝나기 120m 전부터는 시작하지 않는다.
    for (const stamp of [0, 150, 370]) expect(passAt(path, stamp), `${stamp}m`).toBe(1);
    for (const stamp of [390, 450, 499]) expect(passAt(path, stamp), `${stamp}m`).toBe(0);
    // 표시가 바뀌는 자리의 앞뒤 점이 남아, 곧은 길도 그 자리에서 나뉜다.
    expect(path.stamps.length).toBe(4);
    expect(path.stamps[1]).toBeGreaterThan(370);
    expect(path.stamps[2]).toBeLessThan(390);
    for (let k = 0; k < path.stamps.length; k++) expect(path.points[k * 2 + 1]).toBeCloseTo(4.65, 2);
    // 옆 차로가 없는 길에는 표시가 없다.
    const plain = matchPath(buildRoadIndex([major([0, 0, 600, 0], [1, 2])]), east.points, east.along);
    expect(Array.from(plain.pass)).toEqual([0, 0]);
  });

  it("꺾이는 곳과 그 앞 120m에서는 앞지르기를 시작하지 않는다", () => {
    const index = buildRoadIndex([major([-400, 0, 0, 0], [1, 2], PASSABLE), major([0, 0, 0, 400], [2, 3], PASSABLE)]);
    const turn = shape([-380, 0], [0, 0], [0, 380]), path = matchPath(index, turn.points, turn.along);
    expect(path.matched).toBe(path.samples);
    // 모퉁이(380m)를 도는 원호와 그 앞 120m에는 표시가 없다.
    for (const stamp of [0, 100, 230]) expect(passAt(path, stamp), `${stamp}m`).toBe(1);
    for (const stamp of [275, 330, 375, 385]) expect(passAt(path, stamp), `${stamp}m`).toBe(0);
    // 돌고 나서 다음 길에 자리를 잡으면 다시 앞지를 수 있다.
    for (const stamp of [420, 520, 620]) expect(passAt(path, stamp), `${stamp}m`).toBe(1);
    expect(passAt(path, 700)).toBe(0);
  });

  it("가운데 차로를 달리는 구간에서는 오른쪽으로 앞지르고, 차로를 옮겨 가는 구간과 버스 전용 길에서는 앞지르지 않는다", () => {
    const index = buildRoadIndex([major([0, 0, 900, 0], [1, 2], PASSABLE), busway(200, 300, 10), busway(500, 600, 20)]);
    const line = shape([20, 0], [880, 0]), path = matchPath(index, line.points, line.along);
    // 버스 전용 길 토막(180~280m, 480~580m)에는 옆 차로가 없다.
    for (const stamp of [200, 260, 500, 560]) expect(passAt(path, stamp), `${stamp}m`).toBe(0);
    // 두 토막 사이(280~480m)에서는 큰길의 가운데 차로를 달린다. 다음 토막까지 120m가 남은 자리까지만 오른쪽으로 앞지른다.
    for (const stamp of [290, 340]) expect(passAt(path, stamp), `${stamp}m`).toBe(-1);
    for (const stamp of [380, 460]) expect(passAt(path, stamp), `${stamp}m`).toBe(0);
    // 가운데 차로에서 길가 차로로 옮겨 가는 60m(580~640m)에는 표시가 없고, 길가 차로에 자리를 잡으면 왼쪽으로 앞지른다.
    for (const stamp of [590, 630]) expect(passAt(path, stamp), `${stamp}m`).toBe(0);
    for (const stamp of [660, 720]) expect(passAt(path, stamp), `${stamp}m`).toBe(1);
    expect(passAt(path, 800)).toBe(0);
  });

  it("구역이 바뀌는 자리의 점은 덜어내지 않는다", () => {
    const index = buildRoadIndex([road]);
    const line = shape([50, 0], [550, 0]), path = matchPath(index, line.points, line.along, x => Math.floor(x / 200));
    // 200m와 400m 경계마다 앞뒤 두 점이 남는다.
    expect(path.stamps.length).toBe(6);
    for (let k = 1; k < path.stamps.length; k++) expect(path.stamps[k]).toBeGreaterThan(path.stamps[k - 1]);
  });
});

describe("onCarriageway", () => {
  it("차도 가장자리에서 여유만큼 안쪽인지 본다", () => {
    const index = buildRoadIndex([major([0, 0, 600, 0], [1, 2])]);
    expect(onCarriageway(index, 300, 6)).toBe(true);
    expect(onCarriageway(index, 300, 6, 1.25)).toBe(false);
    expect(onCarriageway(index, 300, 4.65, 1.25)).toBe(true);
    expect(onCarriageway(index, 300, 9)).toBe(false);
  });
});
