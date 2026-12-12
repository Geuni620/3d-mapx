import { describe, expect, it } from "vitest";
import { isMapIntroEntry } from "./map-intro-entry";

describe("첫 화면 소개", () => {
  it("기본 주소와 표시 토글만 있는 주소에서 보인다", () => {
    expect(isMapIntroEntry("")).toBe(true);
    expect(isMapIntroEntry("?vehicles=1")).toBe(true);
    expect(isMapIntroEntry("?trains=0&plans=1")).toBe(true);
  });

  it("특정 화면을 여는 공유 링크에서는 보이지 않는다", () => {
    for (const search of ["?od=a,b", "?travel=1", "?station=osm-node-1", "?line=2", "?rail=gtx-a",
      "?center=127,37.5&zoom=12", "?xray=1", "?follow=1", "?quality=cinematic&lighting=night", "?at=08:00"])
      expect(isMapIntroEntry(search)).toBe(false);
  });
});
