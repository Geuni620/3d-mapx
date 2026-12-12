import { describe, expect, it } from "vitest";
import { parseReplayTime } from "../night-pulse/train-clock";
import { nextThemePreference, readThemePreference, resolveMapTheme, saveThemePreference, THEME_STORAGE_KEY } from "./map-theme-preference";

const at = (value: string) => parseReplayTime(value, Date.now(), "2026-11-23")!;

describe("지도 테마 선택", () => {
  it("자동 모드는 재생 시계 기준 서울 일출·일몰로 낮과 밤을 고른다", () => {
    expect(resolveMapTheme("auto", at("12:01"))).toBe("light");
    expect(resolveMapTheme("auto", at("21:00"))).toBe("dark");
    expect(resolveMapTheme("auto", at("06:30"))).toBe("dark");
    expect(resolveMapTheme("light", at("21:00"))).toBe("light");
    expect(resolveMapTheme("dark", at("12:01"))).toBe("dark");
  });

  it("기존 저장 키를 그대로 읽고 쓰며, 저장소가 없거나 깨져도 자동으로 시작한다", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    expect(THEME_STORAGE_KEY).toBe("3d-mapx:map-theme");
    expect(readThemePreference(storage)).toBe("auto");
    saveThemePreference(storage, "light");
    expect(values.get("3d-mapx:map-theme")).toBe("light");
    expect(readThemePreference(storage)).toBe("light");
    values.set(THEME_STORAGE_KEY, "sepia");
    expect(readThemePreference(storage)).toBe("auto");
    expect(readThemePreference({ getItem: () => { throw new Error("blocked"); } })).toBe("auto");
    expect(readThemePreference(undefined)).toBe("auto");
    expect(() => saveThemePreference({ setItem: () => { throw new Error("full"); } }, "dark")).not.toThrow();
  });

  it("테마 버튼은 자동 → 낮 → 밤 → 자동 순서로 돈다", () => {
    expect(nextThemePreference("auto")).toBe("light");
    expect(nextThemePreference("light")).toBe("dark");
    expect(nextThemePreference("dark")).toBe("auto");
  });
});
