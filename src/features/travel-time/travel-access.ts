import type { Coordinate } from "./travel-time-data";
import type { RouteLeg, TravelRoute } from "./travel-route";

// PR A가 병합되면 접근 구간 타입과 비교 함수는 travel-route에서 가져온다.
export type AccessMode = "walk" | "bike" | "ddareungi" | "bus" | "car";
export type ComparisonMode = AccessMode | "auto" | "car-only";
export interface AccessLeg {
  kind: "access";
  role: "access" | "egress" | "direct";
  mode: AccessMode;
  seconds: number;
  meters: number;
  from: Coordinate;
  to: Coordinate;
  name: string;
  estimated: true;
  parts: { label: string; seconds: number }[];
  path: Coordinate[];
  facilities?: { kind: "bus-stop" | "bike-station" | "parking"; name: string; coordinate: Coordinate }[];
}

export type DisplayRoute = Omit<TravelRoute, "legs"> & { legs: (RouteLeg | AccessLeg)[] };
export type ModeComparison = { mode: ComparisonMode; route: DisplayRoute | null };

export const COMPARISON_MODES: ComparisonMode[] = ["auto", "walk", "bike", "ddareungi", "bus", "car", "car-only"];
export const MODE_LABELS: Record<ComparisonMode, string> = {
  auto: "자동 최적", walk: "도보", bike: "자전거", ddareungi: "따릉이", bus: "버스", car: "승용차 P&R", "car-only": "승용차 단독",
};

export const ACCESS_COLORS = {
  walk: { light: "#4b5d56", dark: "#c9d6d0" },
  bike: { light: "#7652a4", dark: "#cca3f5" },
  ddareungi: { light: "#14764e", dark: "#63d89b" },
  bus: { light: "#2668ab", dark: "#83baff" },
  car: { light: "#a05224", dark: "#f6ad78" },
} satisfies Record<AccessMode, { light: string; dark: string }>;
