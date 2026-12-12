import { getSeoulDaylightTheme, type MapTheme, type MapThemePreference } from "../../app/seoul-daylight";

export const THEME_STORAGE_KEY = "3d-mapx:map-theme";

export const THEME_OPTIONS = [
  { value: "auto", label: "자동" },
  { value: "light", label: "낮" },
  { value: "dark", label: "밤" },
] as const;

export function readThemePreference(storage: Pick<Storage, "getItem"> | undefined): MapThemePreference {
  try {
    const saved = storage?.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // 저장소를 사용할 수 없어도 기본 자동 모드로 시작한다.
  }
  return "auto";
}

export function saveThemePreference(storage: Pick<Storage, "setItem"> | undefined, preference: MapThemePreference) {
  try {
    storage?.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // 저장소를 사용할 수 없을 때는 이 페이지의 선택만 반영한다.
  }
}

/** 자동 모드는 벽시계가 아니라 열차 재생 시계(?at=&day=) 기준 서울 일출·일몰을 따른다. */
export function resolveMapTheme(preference: MapThemePreference, clockTime: number): MapTheme {
  return preference === "auto" ? getSeoulDaylightTheme(clockTime) : preference;
}

/** 상단의 테마 버튼 하나가 자동 → 낮 → 밤 순서로 돈다. */
export function nextThemePreference(preference: MapThemePreference): MapThemePreference {
  const index = THEME_OPTIONS.findIndex(option => option.value === preference);
  return THEME_OPTIONS[(index + 1) % THEME_OPTIONS.length].value;
}
