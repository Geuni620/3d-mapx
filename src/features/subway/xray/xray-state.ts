import { createContext, useContext } from "react";
import type { TimetableTrip } from "../subway-timetable";
import type { ScheduledTrain } from "../line-2-timetable";
import type { TrackPosition } from "../track-position";

export interface XrayState { active: boolean; reason: "auto" | "manual" | null }
export type InspectableTrain = ScheduledTrain | TimetableTrip;
export type InspectionRequest = { train: InspectableTrain } | { mode: "manual" | "nearby" } | { mode: "overview"; stationId?: string };

export const XrayContext = createContext<XrayState>({ active: false, reason: null });
export const useXrayState = () => useContext(XrayContext);

export function xrayEntry(search: URLSearchParams): InspectionRequest | null {
  if (search.get("xray") === "overview") return { mode: "overview" };
  if (search.get("follow") === "1") return { mode: "nearby" };
  return search.get("xray") === "1" ? { mode: "manual" } : null;
}

export function resolveXray(position: TrackPosition | undefined, override: boolean | null): XrayState {
  if (override !== null) return { active: override, reason: override ? "manual" : null };
  return position === "underground" ? { active: true, reason: "auto" } : { active: false, reason: null };
}
