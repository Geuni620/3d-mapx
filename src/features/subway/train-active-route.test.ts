import { describe, expect, it } from "vitest";
import { getScheduledFleet } from "./line-2-timetable";
import { getActiveSubwayTrips } from "./subway-timetable";
import {
  buildActiveTrainRoute,
  buildProgressGradient,
  buildStaticActiveTrainPath,
  formatMinutesUntil,
  regionalTrainMetrics,
} from "./train-active-route";
import { getSubwayTunnelPortals, tunnelPortalsGeoJson } from "./tunnel-portals";
import { findNearestStation, formatWalkSummary, isInCapitalArea } from "./user-location";

const RUSH_HOUR_MS = Date.parse("2026-10-14T08:30:00+09:00");

describe("열차 클릭 Active 경로 · 상공 밀도 · 내 위치 유틸리티", () => {
  it("시간표 열차의 지나온 구간과 앞으로 갈 Active 구간 및 정차역을 계산한다", () => {
    const trip = getActiveSubwayTrips(RUSH_HOUR_MS, [5])[0];
    expect(trip).toBeDefined();
    const route = buildActiveTrainRoute(trip, RUSH_HOUR_MS);
    expect(route).not.toBeNull();
    expect(route!.line).toBe(5);
    expect(route!.remainingCoordinates.length).toBeGreaterThanOrEqual(2);
    expect(route!.stops.length).toBeGreaterThanOrEqual(2);
    expect(route!.stops.at(-1)?.status).toBe("destination");
    expect(route!.progressRatio).toBeGreaterThanOrEqual(0);
    expect(route!.progressRatio).toBeLessThanOrEqual(1);
  });

  it("2호선 순환 열차도 지나온 구간과 남은 Active 구간을 계산한다", () => {
    const train = getScheduledFleet(RUSH_HOUR_MS)[0];
    expect(train).toBeDefined();
    const route = buildActiveTrainRoute(train, RUSH_HOUR_MS);
    expect(route).not.toBeNull();
    expect(route!.line).toBe(2);
    expect(route!.remainingCoordinates.length).toBeGreaterThanOrEqual(2);
    expect(route!.passedCoordinates.length).toBeGreaterThanOrEqual(2);
    expect(route!.nextStop).toBeDefined();
  });

  it("모바일 폭과 낮은 줌에서는 보조 열차를 0에서 부드럽게 페이드해 깜빡임 없이 밀도를 조절한다", () => {
    const mobileWide = regionalTrainMetrics(9.5, 390, false);
    const desktopWide = regionalTrainMetrics(9.5, 1280, false);
    const midZoom = regionalTrainMetrics(11.0, 1280, false);
    const zoomedIn = regionalTrainMetrics(12.5, 1280, false);
    const singleLine = regionalTrainMetrics(9.5, 1280, true);
    expect(mobileWide.stride).toBeGreaterThan(desktopWide.stride);
    expect(desktopWide.secondaryOpacity).toBe(0);
    expect(midZoom.secondaryOpacity).toBeGreaterThan(0);
    expect(zoomedIn.secondaryOpacity).toBeCloseTo(zoomedIn.primaryOpacity, 4);
    expect(singleLine.secondaryOpacity).toBe(singleLine.primaryOpacity);
  });

  it("수도권 범위 판정과 가장 가까운 역 탐색이 정상 동작한다", () => {
    expect(isInCapitalArea(126.9328, 37.5271)).toBe(true);
    expect(isInCapitalArea(129.0756, 35.1796)).toBe(false);
    const nearest = findNearestStation(126.9328, 37.5271);
    expect(nearest?.station.name).toContain("여의나루");
    expect(nearest!.distanceMeters).toBeLessThan(250);
    expect(formatWalkSummary(150)).toContain("도보 약 2분");
    expect(formatMinutesUntil(RUSH_HOUR_MS + 120_000, RUSH_HOUR_MS)).toBe("약 2분");
    expect(formatMinutesUntil(RUSH_HOUR_MS + 20_000, RUSH_HOUR_MS)).toBe("곧 도착");
  });

  it("정적 경로의 연속 진행률과 GPU line-gradient 정지점이 매끄럽게 증가한다", () => {
    const trip = getActiveSubwayTrips(RUSH_HOUR_MS, [5]).find(t => {
      const staticPath = buildStaticActiveTrainPath(t, RUSH_HOUR_MS);
      const a = staticPath?.sampleProgress(RUSH_HOUR_MS);
      const b = staticPath?.sampleProgress(RUSH_HOUR_MS + 250);
      return a && b && !a.dwelling && b.progress > a.progress;
    });
    expect(trip).toBeDefined();
    const staticPath = buildStaticActiveTrainPath(trip!, RUSH_HOUR_MS)!;
    const p0 = staticPath.sampleProgress(RUSH_HOUR_MS)!.progress;
    const p1 = staticPath.sampleProgress(RUSH_HOUR_MS + 50)!.progress;
    expect(p1).toBeGreaterThan(p0);

    for (const p of [0, 0.0001, 0.5, 0.9999, 1]) {
      const grad = buildProgressGradient(p, "rgba(0,0,0,0.2)", "rgba(0,168,77,1)");
      expect(grad[3]).toBe(0);
      expect(Number(grad[5])).toBeGreaterThan(0);
      expect(Number(grad[7])).toBeGreaterThan(Number(grad[5]));
      expect(grad[9]).toBe(1);
    }
  });

  it("지상과 지하가 맞닿는 터널 입출구 포털 좌표를 중복 없이 추출한다", () => {
    const portals = getSubwayTunnelPortals();
    expect(portals.length).toBeGreaterThan(10);
    expect(portals.some(p => p.lineNumber === 2)).toBe(true);
    expect(portals.some(p => p.lineNumber === 1)).toBe(true);
    const geo = tunnelPortalsGeoJson();
    expect(geo.features).toHaveLength(portals.length);
  });
});
