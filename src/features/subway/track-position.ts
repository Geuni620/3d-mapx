import positions from "./data/track-positions.json";
import type { SubwayLineNumber } from "./subway-constants";

export type TrackPosition = "surface" | "open" | "underground" | "unknown";
export type TrackRange = [endVertex: number, position: TrackPosition];

export const trackRanges = positions as unknown as {
  network: Record<SubwayLineNumber, TrackRange[][]>;
  service: Record<string, TrackRange[]>;
  timetable: TrackRange[][];
};

export const trackPositionLabel: Record<TrackPosition, string> = {
  surface: "지상",
  open: "지상 추정",
  underground: "지하",
  unknown: "구간 미확인",
};

export function trackContrast(position: TrackPosition) {
  if (position === "underground") return 0.42;
  if (position === "unknown") return 0.70;
  return 1;
}

export const TUNNEL_BODY_TINT = "#a2b1c4";
