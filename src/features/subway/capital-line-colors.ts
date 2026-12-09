import type { CSSProperties } from "react";
import type { MapTheme } from "../../app/seoul-daylight";

export type CapitalLineGroupId = "seoul" | "korail" | "private" | "light";

export interface CapitalLineColorSpec {
  id: string;
  label: string;
  shortLabel: string;
  group: CapitalLineGroupId;
  /** 운영기관 공식 CI 기준 대표색 */
  brand: string;
  /** 다크 지도 배경(#020403) 위 선로·강조색 — 어두워 묻히는 노선만 명도를 소폭 상향한다 */
  dark: string;
  /** 라이트 지도 배경(#eef0e8) 위 선로·강조색 — 밝아 날아가는 노선만 명도를 소폭 하향한다 */
  light: string;
  /** brand 배경 위 뱃지 글자색 — 1~8호선은 관행대로 흰색, 밝은 노랑·베이지·민트 계열만 어두운 글자를 쓴다 */
  badgeText: "#FFFFFF" | "#0B110E";
}

export const CAPITAL_LINE_GROUPS: readonly { id: CapitalLineGroupId; label: string }[] = [
  { id: "seoul", label: "서울 1~9" },
  { id: "korail", label: "코레일" },
  { id: "private", label: "민자·GTX" },
  { id: "light", label: "경전철·인천" },
];

export const CAPITAL_LINE_LIST: readonly CapitalLineColorSpec[] = [
  // 서울 1~9호선
  { id: "1", label: "1호선", shortLabel: "1호선", group: "seoul", brand: "#0052A4", dark: "#2F7DE1", light: "#0052A4", badgeText: "#FFFFFF" },
  { id: "2", label: "2호선", shortLabel: "2호선", group: "seoul", brand: "#00A84D", dark: "#00A84D", light: "#00A84D", badgeText: "#FFFFFF" },
  { id: "3", label: "3호선", shortLabel: "3호선", group: "seoul", brand: "#EF7C1C", dark: "#EF7C1C", light: "#EF7C1C", badgeText: "#FFFFFF" },
  { id: "4", label: "4호선", shortLabel: "4호선", group: "seoul", brand: "#00A5DE", dark: "#00A5DE", light: "#00A5DE", badgeText: "#FFFFFF" },
  { id: "5", label: "5호선", shortLabel: "5호선", group: "seoul", brand: "#996CAC", dark: "#996CAC", light: "#996CAC", badgeText: "#FFFFFF" },
  { id: "6", label: "6호선", shortLabel: "6호선", group: "seoul", brand: "#CD7C2F", dark: "#CD7C2F", light: "#CD7C2F", badgeText: "#FFFFFF" },
  { id: "7", label: "7호선", shortLabel: "7호선", group: "seoul", brand: "#747F00", dark: "#96A414", light: "#747F00", badgeText: "#FFFFFF" },
  { id: "8", label: "8호선", shortLabel: "8호선", group: "seoul", brand: "#E6186C", dark: "#E6186C", light: "#E6186C", badgeText: "#FFFFFF" },
  { id: "L9", label: "9호선", shortLabel: "9호선", group: "seoul", brand: "#BDB092", dark: "#BDB092", light: "#918260", badgeText: "#0B110E" },

  // 코레일 광역전철
  { id: "GJ", label: "경의중앙선", shortLabel: "경의중앙", group: "korail", brand: "#77C4A3", dark: "#77C4A3", light: "#3E9674", badgeText: "#0B110E" },
  { id: "GC", label: "경춘선", shortLabel: "경춘선", group: "korail", brand: "#178C72", dark: "#178C72", light: "#178C72", badgeText: "#FFFFFF" },
  { id: "SB", label: "수인분당선", shortLabel: "수인분당", group: "korail", brand: "#FABE00", dark: "#FABE00", light: "#C99300", badgeText: "#0B110E" },
  { id: "GG", label: "경강선", shortLabel: "경강선", group: "korail", brand: "#0054A6", dark: "#3478D6", light: "#0054A6", badgeText: "#FFFFFF" },
  // OSM colour(#5EAC41)가 에버라인(#56AD2D)과 겹쳐 공식 연두색으로 정규화한다.
  { id: "SH", label: "서해선", shortLabel: "서해선", group: "korail", brand: "#8FC31F", dark: "#8FC31F", light: "#6B9A0E", badgeText: "#0B110E" },

  // 민자·GTX
  { id: "AREX", label: "공항철도", shortLabel: "공항철도", group: "private", brand: "#0079AC", dark: "#1E96C8", light: "#0079AC", badgeText: "#FFFFFF" },
  // OSM colour(#B81B30) 대신 공식 CI(#D4003B)를 적용해 다크·라이트 시인성을 함께 확보한다.
  { id: "SBD", label: "신분당선", shortLabel: "신분당", group: "private", brand: "#D4003B", dark: "#E62E54", light: "#D4003B", badgeText: "#FFFFFF" },
  { id: "GTXA", label: "GTX-A", shortLabel: "GTX-A", group: "private", brand: "#9A6292", dark: "#B274A8", light: "#9A6292", badgeText: "#FFFFFF" },

  // 경전철·인천
  { id: "UI", label: "우이신설선", shortLabel: "우이신설", group: "light", brand: "#B7C450", dark: "#B7C450", light: "#899624", badgeText: "#0B110E" },
  { id: "SL", label: "신림선", shortLabel: "신림선", group: "light", brand: "#6789CA", dark: "#6789CA", light: "#6789CA", badgeText: "#FFFFFF" },
  { id: "GOLD", label: "김포골드라인", shortLabel: "김포골드", group: "light", brand: "#A17800", dark: "#C49716", light: "#A17800", badgeText: "#FFFFFF" },
  // OSM colour(#FD8100)가 3호선(#EF7C1C)과 겹쳐 공식 귤색으로 정규화한다.
  { id: "UJB", label: "의정부경전철", shortLabel: "의정부", group: "light", brand: "#FDA600", dark: "#FDA600", light: "#D18200", badgeText: "#0B110E" },
  { id: "EVER", label: "에버라인", shortLabel: "에버라인", group: "light", brand: "#56AD2D", dark: "#56AD2D", light: "#56AD2D", badgeText: "#FFFFFF" },
  { id: "IC1", label: "인천1호선", shortLabel: "인천1", group: "light", brand: "#759CCE", dark: "#759CCE", light: "#4F78AD", badgeText: "#0B110E" },
  { id: "IC2", label: "인천2호선", shortLabel: "인천2", group: "light", brand: "#F5A251", dark: "#F5A251", light: "#D47A24", badgeText: "#0B110E" },
];

export const CAPITAL_LINE_ORDER: readonly string[] = CAPITAL_LINE_LIST.map(line => line.id);

export const CAPITAL_LINE_COLORS: Readonly<Record<string, CapitalLineColorSpec>> = Object.fromEntries(
  CAPITAL_LINE_LIST.map(line => [line.id, line]),
);

export function getCapitalLineColor(id: string | number, theme?: MapTheme): string {
  const spec = CAPITAL_LINE_COLORS[String(id)];
  if (!spec) return "#74867c";
  if (theme === "dark") return spec.dark;
  if (theme === "light") return spec.light;
  return spec.brand;
}

export function getCapitalLineBadgeStyle(id: string | number): CSSProperties {
  const spec = CAPITAL_LINE_COLORS[String(id)];
  if (!spec) return { backgroundColor: "#74867c", color: "#FFFFFF" };
  return { backgroundColor: spec.brand, color: spec.badgeText };
}
