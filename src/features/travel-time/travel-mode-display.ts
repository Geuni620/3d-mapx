import type { AccessComparison, AccessMode } from "./travel-route";

export type ComparisonMode = AccessComparison["mode"];
export const MODE_LABELS: Record<ComparisonMode, string> = {
  auto: "자동 최적", walk: "도보", bike: "자전거", ddareungi: "따릉이", bus: "버스", car: "승용차 P&R", "car-only": "승용차 단독",
};
export function comparisonLabel(mode: ComparisonMode, stationPair: boolean) {
  return mode === "walk" ? (stationPair ? "역 간 철도" : "도보·대중교통") : MODE_LABELS[mode];
}

export const ACCESS_COLORS = {
  walk: { light: "#4b5d56", dark: "#c9d6d0" },
  bike: { light: "#7652a4", dark: "#cca3f5" },
  ddareungi: { light: "#14764e", dark: "#63d89b" },
  bus: { light: "#2668ab", dark: "#83baff" },
  car: { light: "#a05224", dark: "#f6ad78" },
} satisfies Record<AccessMode, { light: string; dark: string }>;
