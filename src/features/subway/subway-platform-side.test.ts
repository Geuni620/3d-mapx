import { describe, expect, it } from "vitest";
import { SEOUL_SUBWAY_OSM_NETWORK } from "./osm-subway-network";
import {
  inferDoorSideFromLayout,
  resolveSubwayPlatformSide,
  resolveSubwayPlatformSideAtCoordinate,
} from "./subway-platform-side";

describe("1~8호선 승강장 형식 기반 문 개폐 방향", () => {
  it("1호선 좌측통행과 2~8호선 우측통행 규칙으로 섬식·상대식 방향을 판별한다", () => {
    expect(inferDoorSideFromLayout(1, "상대식")).toBe("left");
    expect(inferDoorSideFromLayout(1, "섬식")).toBe("right");
    expect(inferDoorSideFromLayout(5, "섬식")).toBe("left");
    expect(inferDoorSideFromLayout(5, "상대식")).toBe("right");
    expect(inferDoorSideFromLayout(5, "섬식(복합)")).toBeNull();
    expect(inferDoorSideFromLayout(6, "단선")).toBeNull();
  });

  it("서울교통공사 구조 자료로 1·5호선 주요 역의 문 방향을 계산한다", () => {
    expect(resolveSubwayPlatformSide(1, "서울역")).toEqual({ side: "right", layout: "섬식", source: "layout" });
    expect(resolveSubwayPlatformSide(1, "종각")).toEqual({ side: "left", layout: "상대식", source: "layout" });
    expect(resolveSubwayPlatformSide(5, "고덕")).toEqual({ side: "right", layout: "상대식", source: "layout" });
    expect(resolveSubwayPlatformSide(5, "상일동")).toEqual({ side: null, layout: "섬식(복합)", source: null });
  });

  it("2호선 본선은 객실 안내도 근거를 우선하고 분기역 성수는 자동 개방을 생략한다", () => {
    expect(resolveSubwayPlatformSide(2, "시청", "inner-loop")).toEqual({
      side: "left",
      layout: "섬식",
      source: "signage",
    });
    expect(resolveSubwayPlatformSide(2, "합정", "inner-loop")).toEqual({
      side: "right",
      layout: "상대식",
      source: "signage",
    });
    expect(resolveSubwayPlatformSide(2, "성수", "inner-loop").side).toBeNull();
  });

  it("열차 정차 좌표에서 가까운 역의 승강장 방향을 찾는다", () => {
    const jonggak = SEOUL_SUBWAY_OSM_NETWORK.stations.find(s => s.lineNumber === 1 && s.name === "종각")!;
    expect(resolveSubwayPlatformSideAtCoordinate(1, [jonggak.longitude, jonggak.latitude])).toEqual({
      side: "left",
      layout: "상대식",
      source: "layout",
    });
  });
});
