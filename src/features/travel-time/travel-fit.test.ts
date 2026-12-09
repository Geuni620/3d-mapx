import { describe, expect, it } from "vitest";
import { travelFitPadding, unionBounds } from "./travel-time-format";
import { travelEntry } from "../atlas/map-navigation";

describe("소요시간 경로 맞춤", () => {
  it("패널이 없어도 기본 여백으로 맞추고, 패널이 있으면 그 자리를 비운다", () => {
    expect(travelFitPadding(1280, null)).toEqual({ top: 86, bottom: 48, left: 48, right: 48 });
    expect(travelFitPadding(1280, { width: 392, height: 500 })).toEqual({ top: 86, bottom: 48, left: 48, right: 432 });
    expect(travelFitPadding(390, null)).toEqual({ top: 86, bottom: 48, left: 30, right: 30 });
    expect(travelFitPadding(390, { width: 390, height: 230 })).toEqual({ top: 86, bottom: 272, left: 30, right: 30 });
  });

  it("세 연도 경로 범위를 하나로 묶고, 경로가 없는 연도는 건너뛴다", () => {
    expect(unionBounds([
      [[127, 37.2], [127.1, 37.5]],
      null,
      [[126.9, 37.3], [127.05, 37.6]],
    ])).toEqual([[126.9, 37.2], [127.1, 37.6]]);
    expect(unionBounds([null, null])).toBeNull();
  });

  it("공유 링크는 소요시간 패널로 열고, 역 선택이 함께 있으면 역 화면이 우선이다", () => {
    expect(travelEntry("?travel=1&od=%EC%82%BC%EC%84%B1,%EC%88%98%EC%9B%90&year=2040")).toBe(true);
    expect(travelEntry("?od=%EC%82%BC%EC%84%B1,%EC%88%98%EC%9B%90")).toBe(true);
    expect(travelEntry("?rail=gtxa-changneung&travel=1")).toBe(false);
    expect(travelEntry("?year=2040")).toBe(false);
  });
});
