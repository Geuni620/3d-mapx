// @vitest-environment jsdom
import { MercatorCoordinate } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import {
  ROUTE_FLOW_ARROWS_LAYER_ID,
  createRouteFlowArrowsController,
  hasAnimatableTrack,
  lngLatToMercator,
  prepareFlowTracks,
  sampleFlowArrows,
} from "./route-flow-arrows";

function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function minDistanceToPolyline(px: number, py: number, pts: readonly [number, number][]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const d = pointToSegmentDistance(px, py, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    if (d < best) best = d;
  }
  return best;
}

describe("경로 진행 방향 SDF 셰브론 샘플링 및 컨트롤러", () => {
  it("lngLatToMercator는 MapLibre MercatorCoordinate와 일치한다", () => {
    for (const [lng, lat] of [
      [127.0276, 37.4979],
      [126.978, 37.5665],
      [126.924, 37.484],
    ] as const) {
      const [mx, my] = lngLatToMercator(lng, lat);
      const expected = MercatorCoordinate.fromLngLat({ lng, lat });
      expect(mx).toBeCloseTo(expected.x, 12);
      expect(my).toBeCloseTo(expected.y, 12);
    }
  });

  it("직선과 꺾인 경로에서 모든 화살표 중심은 선분 정가운데 위에 놓인다", () => {
    const tracks = prepareFlowTracks([
      {
        legIndex: 0,
        kind: "rail",
        mode: "rail",
        path: [
          [127.0, 37.48],
          [127.02, 37.5],
          [127.05, 37.51],
        ],
      },
    ]);
    expect(tracks).toHaveLength(1);

    const arrows = sampleFlowArrows({
      tracks,
      zoom: 13.5,
      timeSeconds: 1.25,
      hasSelection: false,
      focusLegId: -1,
    });
    expect(arrows.length).toBeGreaterThan(3);
    for (const arrow of arrows) {
      expect(minDistanceToPolyline(arrow.x, arrow.y, tracks[0].points)).toBeLessThan(1e-12);
      expect(Math.hypot(arrow.dx, arrow.dy)).toBeCloseTo(1, 6);
    }
  });

  it("시간이 흐르면 진행 방향으로 전진하고, reducedMotion이면 위치가 고정된다", () => {
    const tracks = prepareFlowTracks([
      {
        legIndex: 0,
        kind: "rail",
        mode: "rail",
        path: [
          [126.98, 37.5],
          [127.06, 37.5],
        ],
      },
    ]);

    const t0 = sampleFlowArrows({
      tracks,
      zoom: 13,
      timeSeconds: 0.6,
      hasSelection: false,
      focusLegId: -1,
    });
    const t1 = sampleFlowArrows({
      tracks,
      zoom: 13,
      timeSeconds: 1.1,
      hasSelection: false,
      focusLegId: -1,
    });
    expect(t0.length).toBeGreaterThan(0);
    expect(t1.length).toBeGreaterThan(0);
    expect(t1[0].x).toBeGreaterThan(t0[0].x);
    expect(t1[0].y).toBeCloseTo(t0[0].y, 12);

    const r0 = sampleFlowArrows({
      tracks,
      zoom: 13,
      timeSeconds: 0.6,
      hasSelection: false,
      focusLegId: -1,
      reducedMotion: true,
    });
    const r1 = sampleFlowArrows({
      tracks,
      zoom: 13,
      timeSeconds: 2.9,
      hasSelection: false,
      focusLegId: -1,
      reducedMotion: true,
    });
    expect(r1).toEqual(r0);
  });

  it("양끝 14px 여백 안에는 화살표를 놓지 않고 끝단 20px 구간에서 투명도가 감쇠한다", () => {
    const tracks = prepareFlowTracks([
      {
        legIndex: 0,
        kind: "rail",
        mode: "rail",
        path: [
          [126.99, 37.5],
          [127.04, 37.5],
        ],
      },
    ]);
    const zoom = 13;
    const mercatorPerPx = 1 / (512 * 2 ** zoom);
    const edgeMargin = 14 * mercatorPerPx;
    const [startX] = tracks[0].points[0];
    const [endX] = tracks[0].points[1];

    // 위상을 맞춰 첫 샘플이 양 끝단 페이드 구간 안에 들도록 선택한다.
    const arrows = sampleFlowArrows({
      tracks,
      zoom,
      timeSeconds: 16 / 26,
      hasSelection: false,
      focusLegId: -1,
    });
    expect(arrows.length).toBeGreaterThan(2);
    for (const arrow of arrows) {
      expect(arrow.x).toBeGreaterThanOrEqual(startX + edgeMargin - 1e-12);
      expect(arrow.x).toBeLessThanOrEqual(endX - edgeMargin + 1e-12);
    }
    expect(arrows[0].alpha).toBeLessThan(0.5);
    expect(arrows[1].alpha).toBeCloseTo(0.94, 4);
  });

  it("집중 구간은 도보를 포함해 더 촘촘·선명하게, 비선택 구간은 낮춘 투명도로 샘플링한다", () => {
    const tracks = prepareFlowTracks([
      {
        legIndex: 0,
        kind: "street",
        mode: "walk",
        path: [
          [126.98, 37.5],
          [127.02, 37.5],
        ],
      },
      {
        legIndex: 1,
        kind: "rail",
        mode: "rail",
        path: [
          [126.98, 37.51],
          [127.02, 37.51],
        ],
      },
    ]);

    const focused = sampleFlowArrows({
      tracks,
      zoom: 14,
      timeSeconds: 0.9,
      hasSelection: true,
      focusLegId: 0,
      reducedMotion: true,
    });
    const walkArrows = focused.filter((item) => item.legIndex === 0);
    const railArrows = focused.filter((item) => item.legIndex === 1);

    expect(walkArrows.length).toBeGreaterThan(railArrows.length);
    expect(walkArrows[0].halfSizePx).toBe(4.4);
    expect(railArrows[0].alpha).toBeLessThanOrEqual(0.14);
  });

  it("뷰포트 bounds 밖 트랙은 샘플링에서 제외된다", () => {
    const tracks = prepareFlowTracks([
      {
        legIndex: 0,
        kind: "rail",
        mode: "rail",
        path: [
          [126.8, 37.4],
          [126.85, 37.4],
        ],
      },
      {
        legIndex: 1,
        kind: "rail",
        mode: "rail",
        path: [
          [127.0, 37.5],
          [127.04, 37.5],
        ],
      },
    ]);
    const nw = lngLatToMercator(126.99, 37.52);
    const se = lngLatToMercator(127.05, 37.48);

    const arrows = sampleFlowArrows({
      tracks,
      zoom: 13,
      timeSeconds: 1.0,
      hasSelection: false,
      focusLegId: -1,
      bounds: { minX: nw[0], maxX: se[0], minY: nw[1], maxY: se[1] },
    });
    expect(arrows.length).toBeGreaterThan(0);
    expect(arrows.every((arrow) => arrow.legIndex === 1)).toBe(true);
  });

  it("컨트롤러가 레이어 ID를 노출하고 update 시 지도를 다시 그린다", () => {
    const controller = createRouteFlowArrowsController({
      tracks: [],
      theme: "dark",
      hasSelection: false,
      focusLegId: -1,
    });
    expect(controller.layer.id).toBe(ROUTE_FLOW_ARROWS_LAYER_ID);
    expect(controller.layer.type).toBe("custom");
    expect(controller.layer.renderingMode).toBe("2d");

    const triggerRepaint = vi.fn();
    const canvas = document.createElement("canvas");
    const mockMap = {
      getCanvas: () => canvas,
      on: vi.fn(),
      off: vi.fn(),
      triggerRepaint,
    };
    const mockGl = {} as WebGL2RenderingContext;
    controller.layer.onAdd?.(mockMap as never, mockGl);
    controller.update({
      tracks: [],
      theme: "light",
      hasSelection: true,
      focusLegId: 0,
    });
    expect(triggerRepaint).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it("hasAnimatableTrack은 비선택 도보·화면 밖 트랙에서 false를, 짧은 철도·선택 도보에서 true를 반환한다", () => {
    const walkOnly = prepareFlowTracks([
      {
        legIndex: 0,
        kind: "street",
        mode: "walk",
        path: [
          [127.0, 37.5],
          [127.02, 37.5],
        ],
      },
    ]);
    expect(
      hasAnimatableTrack({
        tracks: walkOnly,
        zoom: 13,
        hasSelection: false,
        focusLegId: -1,
      }),
    ).toBe(false);
    expect(
      hasAnimatableTrack({
        tracks: walkOnly,
        zoom: 13,
        hasSelection: true,
        focusLegId: 0,
      }),
    ).toBe(true);

    const shortRail = prepareFlowTracks([
      {
        legIndex: 1,
        kind: "rail",
        mode: "rail",
        path: [
          [127.0, 37.5],
          [127.0034, 37.5],
        ],
      },
    ]);
    const farNw = lngLatToMercator(126.8, 37.42);
    const farSe = lngLatToMercator(126.85, 37.38);
    expect(
      hasAnimatableTrack({
        tracks: shortRail,
        zoom: 13,
        hasSelection: false,
        focusLegId: -1,
        bounds: { minX: farNw[0], maxX: farSe[0], minY: farNw[1], maxY: farSe[1] },
      }),
    ).toBe(false);

    const nearNw = lngLatToMercator(126.995, 37.505);
    const nearSe = lngLatToMercator(127.01, 37.495);
    const nearBounds = { minX: nearNw[0], maxX: nearSe[0], minY: nearNw[1], maxY: nearSe[1] };
    // 위상 상 잠시 화살표 샘플이 비더라도 트랙이 살아있으면 계속 프레임을 예약할 수 있어야 한다.
    const emptyPhase = sampleFlowArrows({
      tracks: shortRail,
      zoom: 13,
      timeSeconds: 10 / 26,
      hasSelection: false,
      focusLegId: -1,
      bounds: nearBounds,
    });
    expect(emptyPhase).toEqual([]);
    expect(
      hasAnimatableTrack({
        tracks: shortRail,
        zoom: 13,
        hasSelection: false,
        focusLegId: -1,
        bounds: nearBounds,
      }),
    ).toBe(true);
  });
});
