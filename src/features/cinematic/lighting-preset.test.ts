import { expect, it } from "vitest";
import { lightingProfiles, mapAtmosphere, readLightingPreset, sunDirection } from "./lighting-preset";

it("기본·소요시간 지도에는 녹화 조명을 적용하지 않는다", () => {
  expect(readLightingPreset(new URLSearchParams("lighting=sunset"), "dark", false)).toBeUndefined();
  expect(readLightingPreset(new URLSearchParams("quality=high"), "light", false)).toBeUndefined();
  expect(readLightingPreset(new URLSearchParams("quality=cinematic&lighting=sunset"), "light", true)).toBeUndefined();
});

it("녹화 조명은 지도 테마를 따르며 URL로 시간대를 고정할 수 있다", () => {
  const query = "?quality=cinematic";
  expect(readLightingPreset(new URLSearchParams(query), "dark", false)).toBe("night");
  expect(readLightingPreset(new URLSearchParams(query+"&lighting=unknown"), "light", false)).toBe("day");
  for (const time of ["day", "sunset", "night"] as const) {
    expect(readLightingPreset(new URLSearchParams(query+"&lighting="+time), "dark", false)).toBe(time);
    const { sky, light } = mapAtmosphere(time);
    const [x,y,z] = sunDirection(time);
    const azimuth = (Math.atan2(x,-z)*180/Math.PI+360)%360;
    expect(light.anchor).toBe("map");
    expect(light.position).toEqual([1,Math.round(azimuth),90-lightingProfiles[time].altitude]);
    expect(Math.asin(y)*180/Math.PI).toBeCloseTo(lightingProfiles[time].altitude);
    expect(sky["fog-color"]).toBe(lightingProfiles[time].horizon);
  }
  expect(sunDirection("sunset")[1]).toBeLessThan(sunDirection("day")[1]);
});
