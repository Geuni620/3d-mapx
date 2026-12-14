import type { AccessComparison, AccessMode, TravelEndpoint } from "./travel-route";

export type ComparisonMode = AccessComparison["mode"];
export const MODE_LABELS: Record<ComparisonMode, string> = {
  auto: "자동 최적", transit: "대중교통 통합", walk: "도보", bike: "자전거", ddareungi: "따릉이", bus: "버스", car: "환승주차", "car-only": "승용차 단독",
};
export function comparisonLabel(mode: ComparisonMode, stationPair: boolean) {
  return mode === "walk" ? (stationPair ? "역 간 철도" : "도보·철도") : MODE_LABELS[mode];
}

/**
 * 출발·도착의 종류만으로 답이 될 수 없는 수단을 거른다. 경로를 찾지 못한 "이용 불가"와 달리 카드를 그리지 않는다.
 * 역 끝점에는 역 밖 구간이 없어 자전거·따릉이가 붙을 자리가 없고, 환승주차는 출발 쪽에만 있다.
 * 역 쌍의 자동 최적은 역 간 철도·버스·승용차 단독 중 최솟값이라 늘 다른 카드와 겹친다.
 */
export function modeApplies(mode: ComparisonMode, origin: TravelEndpoint | null, destination: TravelEndpoint | null) {
  const originPoint = origin?.kind === "point";
  const anyPoint = originPoint || destination?.kind === "point";
  switch (mode) {
    case "auto": case "transit": case "bike": case "ddareungi": return anyPoint;
    case "car": return originPoint;
    default: return true;
  }
}

/**
 * 역 쌍은 연도별 철도 변화가 질문이라 역 간 철도를 대표로 둔다.
 * 지점이 끼면 사용자가 고를 수 있는 가장 빠른 답(자동 최적)을 대표로 둔다.
 */
export function defaultMode(origin: TravelEndpoint | null, destination: TravelEndpoint | null): ComparisonMode {
  return origin?.kind === "station" && destination?.kind === "station" ? "walk" : "auto";
}

export const ACCESS_COLORS = {
  walk: { light: "#4b5d56", dark: "#c9d6d0" },
  bike: { light: "#7652a4", dark: "#cca3f5" },
  ddareungi: { light: "#14764e", dark: "#63d89b" },
  bus: { light: "#2668ab", dark: "#83baff" },
  car: { light: "#a05224", dark: "#f6ad78" },
} satisfies Record<AccessMode, { light: string; dark: string }>;
