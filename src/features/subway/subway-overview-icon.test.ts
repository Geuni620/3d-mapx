import { describe, expect, it } from "vitest";
import { createSubwayRouteSampler } from "./subway-route-sampler";
import { sampleOverviewTrainIcon, trainHitScore, type CarSegment, type OverviewTrainIcon } from "./subway-overview-icon";
import { LINE_2_MAIN_CAR_COUNT } from "./subway-train-model";
import { DETAIL_START } from "./line-2-main-simulation";

const sampler = createSubwayRouteSampler([
  [126.97, 37.56], [126.99, 37.56],
], { closed: false })!;
const viewport = { width: 400, height: 300 };

describe("지도 2D 열차 아이콘", () => {
  it("전경의 작은 열차는 가까이 가리킬 때 강조하고 클릭에는 여유를 둔다", () => {
    const project = ([lng]: [number, number]) => ({ x: 100 + (lng - 126.97) * 10_000, y: 120 });
    const wide = sampleOverviewTrainIcon(sampler, 400, 10, project, { width: 800, height: 500 }, 11)!;
    expect(wide.bodyLength).toBe(10);
    expect(wide.bodyWidth).toBeCloseTo(3.6);
    const beside = { x: wide.front.x, y: wide.front.y + 14 };
    expect(trainHitScore(beside, wide, false, "select")).toBeLessThan(Infinity);
    expect(trainHitScore(beside, wide, false, "hover")).toBe(Infinity);
    expect(trainHitScore(wide.front, wide, false, "hover")).toBe(0);
  });
  it("줌과 호선에 상관없이 10량 편성은 같은 크기다", () => {
    const fromProjection = (count: number, scale: number) => sampleOverviewTrainIcon(
      sampler, 400, count, ([lng]) => ({ x: 40 + (lng - 126.97) * scale, y: 120 }), { ...viewport, width: 800 },
    );
    expect(fromProjection(LINE_2_MAIN_CAR_COUNT, 10_000)?.bodyLength).toBe(24);
    expect(fromProjection(10, 15_000)?.bodyLength).toBe(24);
    expect([4, 6, 8, 10].map(count => fromProjection(count, 10_000)?.bodyLength))
      .toEqual([12, 16, 20, 24]);
  });

  it("560px 이하에서 축소 기호를 줄인다", () => {
    const project = ([lng]: [number, number]) => ({ x: 40 + (lng - 126.97) * 10_000, y: 120 });
    const desktop = sampleOverviewTrainIcon(sampler, 400, 10, project, { ...viewport, width: 561 })!;
    const mobile = sampleOverviewTrainIcon(sampler, 400, 10, project, { ...viewport, width: 560 })!;
    expect(mobile.bodyLength).toBeCloseTo(desktop.bodyLength * .72);
    expect(mobile.bodyWidth).toBeCloseTo(desktop.bodyWidth * .72);
  });

  it("3D가 나타나기 시작할 때 2D 차체 길이가 투영된 차량 편성과 일치한다", () => {
    const distance = 500;
    const project = ([lng, lat]: [number, number]) => ({
      x: 120 + (lng - 126.975) * 82_000,
      y: 120 - (lat - 37.56) * 105_000,
    });
    const before = sampleOverviewTrainIcon(sampler, distance, 10, project, viewport, 15);
    const at = sampleOverviewTrainIcon(sampler, distance, 10, project, viewport, DETAIL_START);
    const front = project(sampler.sample(distance + 9.5).coordinate);
    const tail = project(sampler.sample(distance - 9 * 19.5 - 9.5).coordinate);
    expect(before?.bodyLength).toBeGreaterThan(24);
    expect(at?.bodyLength).toBeCloseTo(front.x - tail.x, 4);
  });

  it("중간 줌에서 곡선 앞뒤의 차량 방향이 서로 다르다", () => {
    const corner = createSubwayRouteSampler([
      [126.97, 37.56], [126.98, 37.56], [126.98, 37.57],
    ], { closed: false })!;
    const icon = sampleOverviewTrainIcon(
      corner, 970, 10, ([lng, lat]) => ({
        x: 200 + (lng - 126.98) * 50_000,
        y: 200 - (lat - 37.56) * 62_000,
      }), viewport, 15.7,
    );
    expect(icon?.cars).toHaveLength(10);
    const heading = ({ front, rear }: CarSegment) =>
      Math.atan2(front.y - rear.y, front.x - rear.x);
    const [lead, ...rest] = icon!.cars!;
    expect(Math.abs(heading(lead) - heading(rest.at(-1)!))).toBeGreaterThan(0.6);
  });
});

describe("열차 호버 판정", () => {
  const icon: OverviewTrainIcon = {
    front: { x: 40, y: 50 }, rear: { x: 20, y: 50 }, angle: 0,
    carCount: 10, bodyLength: 24, bodyWidth: 6.8, frontOverhang: 4,
  };

  it("차체 옆과 양 끝에 여유를 두고 범위를 벗어난 포인터는 제외한다", () => {
    for (const point of [{ x: 8, y: 50 }, { x: 32, y: 64 }, { x: 57, y: 50 }]) {
      expect(trainHitScore(point, icon, false)).toBeLessThan(Infinity);
    }
    expect(trainHitScore({ x: 32, y: 65 }, icon, false)).toBe(Infinity);
    expect(trainHitScore({ x: 32, y: 67 }, icon, true)).toBeLessThan(Infinity);
    expect(trainHitScore({ x: 32, y: 69 }, icon, true)).toBe(Infinity);
  });

  it("나란한 두 편성의 경계에서는 선택을 유지하고 이웃 차체에 가까워지면 넘긴다", () => {
    const neighbor = { ...icon, front: { x: 40, y: 62 }, rear: { x: 20, y: 62 } };
    const middle = { x: 29, y: 56.5 };
    expect(trainHitScore(middle, icon, true)).toBeLessThan(trainHitScore(middle, neighbor, false));
    const next = { x: 29, y: 59 };
    expect(trainHitScore(next, neighbor, false)).toBeLessThan(trainHitScore(next, icon, true));
  });

  it("곡선의 객차 연결부를 따라 판정한다", () => {
    const curved = { ...icon, cars: [
      { front: { x: 100, y: 40 }, rear: { x: 68, y: 40 } },
      { front: { x: 62, y: 46 }, rear: { x: 62, y: 78 } },
    ] };
    expect(trainHitScore({ x: 65, y: 43 }, curved, false)).toBe(0);
    expect(trainHitScore({ x: 90, y: 70 }, curved, false)).toBe(Infinity);
  });

  it("야간 전경의 불빛은 표시된 선두에서만 잡힌다", () => {
    const head = sampleOverviewTrainIcon(sampler, 400, 10, () => ({ x: 100, y: 50 }), viewport, 11, undefined, { pulse: true })!;
    expect(trainHitScore({ x: 100, y: 50 }, head, false)).toBe(0);
    expect(trainHitScore({ x: 75, y: 50 }, head, false)).toBe(Infinity);
  });
});
