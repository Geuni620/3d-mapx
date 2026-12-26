import { describe, expect, it } from "vitest";
import { LANE_TILE_ZOOM, packStretch, stretchCovers, stretchPoint, unpackLaneTile, type LaneTile } from "./bus-lane-codec";

describe("버스 차로 자료 조각", () => {
  it("싣고 푼 좌표와 거리가 3cm, 5cm 안에서 같다", () => {
    const x = 13970, y = 6346, scale = 2 ** LANE_TILE_ZOOM;
    // 조각 안팎을 지나는 선. 경계 밖으로 겹쳐 싣는 점은 0~1을 벗어난다.
    const inside = [[-0.02, 0.31], [0.25, 0.3301], [0.61, 0.52], [1.03, 0.77]];
    const mercator = inside.flatMap(([u, v]) => [(x + u) / scale, (y + v) / scale]), stamps = [-12.34, 501.26, 1290.04, 2222.2];
    const packed = packStretch(x, y, 421, stamps, mercator, [1, 1, 0, -1]);
    expect(packed.flat(2).every(Number.isInteger)).toBe(true);
    // 앞지르기 표시는 값과 이어진 점 수로 싣는다.
    expect(packed[4]).toEqual([1, 2, 0, 1, -1, 1]);
    // 버스 레이어처럼 가까운 원점에서 m로 잰 좌표로 푼다. 32비트 실수에 담으므로 원점이 멀면 정밀도가 떨어진다.
    const originX = (x - 3.4) / scale, originY = (y + 2.7) / scale, meter = 1 / (40075016.686 * Math.cos(37.5 * Math.PI / 180));
    // 앞지르기 표시가 없는 옛 자료(1판)의 토막도 함께 읽는다.
    const old = packed.slice(0, 4) as typeof packed;
    const tile = unpackLaneTile(x, y, { v: 2, p: [packed, old] }, originX, originY, meter);
    expect(Array.from(tile.patterns)).toEqual([421, 421]);
    expect(Array.from(tile.starts)).toEqual([0, 4, 8]);
    expect(Array.from(tile.pass)).toEqual([1, 1, 0, -1, 0, 0, 0, 0]);
    for (let i = 0; i < 8; i++) {
      const expected = (mercator[i] - (i % 2 ? originY : originX)) / meter;
      expect(Math.abs(tile.points[i] - expected)).toBeLessThan(0.03);
      expect(Math.abs(tile.points[8 + i] - expected)).toBeLessThan(0.03);
    }
    for (let i = 0; i < 4; i++) expect(tile.stamps[i]).toBeCloseTo(stamps[i], 1);
  });

  it("노선 위 거리로 자리와 방향을 찾는다", () => {
    // 동쪽으로 10m 간 뒤 남쪽으로 10m 가는 토막.
    const tile: LaneTile = { patterns: Int32Array.of(7), starts: Uint32Array.of(0, 3), stamps: Float32Array.of(100, 110, 120), points: Float32Array.of(0, 0, 10, 0, 10, 10), pass: Int8Array.of(1, 0, 0) };
    const out = { x: 0, y: 0, dx: 0, dy: 0, pass: 0 };
    expect(stretchPoint(tile, 0, 104, out)).toBe(true);
    // 앞지르기 표시는 그 자리 바로 앞의 점에 적힌 값이다.
    expect(out).toEqual({ x: 4, y: 0, dx: 1, dy: 0, pass: 1 });
    // 꺾이는 점에서는 앞뒤 자리를 이은 방향을 쓴다.
    expect(stretchPoint(tile, 0, 110, out)).toBe(true);
    expect([out.x, out.y]).toEqual([10, 0]);
    expect(out.dx).toBeCloseTo(Math.SQRT1_2, 5);
    expect(out.dy).toBeCloseTo(Math.SQRT1_2, 5);
    // 토막의 끝에서도 방향이 남는다.
    expect(stretchPoint(tile, 0, 120, out)).toBe(true);
    expect(out).toEqual({ x: 10, y: 10, dx: 0, dy: 1, pass: 0 });
    expect(stretchCovers(tile, 0, 99.9)).toBe(false);
    expect(stretchPoint(tile, 0, 120.5, out)).toBe(false);
  });

  it("선이 제자리에서 맴도는 곳에서는 더 멀리 보고 방향을 잡는다", () => {
    // 동쪽으로 가다가 노선 거리 4m 동안 2cm를 옆으로 나갔다 돌아온 뒤 다시 동쪽으로 간다.
    const tile: LaneTile = { patterns: Int32Array.of(7), starts: Uint32Array.of(0, 5), stamps: Float32Array.of(0, 10, 12, 14, 24), points: Float32Array.of(0, 0, 10, 0, 10, 0.02, 10, 0, 20, 0), pass: new Int8Array(5) };
    const out = { x: 0, y: 0, dx: 0, dy: 0, pass: 0 };
    for (const distance of [11, 12, 13]) {
      expect(stretchPoint(tile, 0, distance, out)).toBe(true);
      expect(out.dx, `${distance}m`).toBeGreaterThan(0.999);
    }
  });
});
