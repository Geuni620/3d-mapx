import { bridgeLength, northPortal, southPortal } from "./bridge-alignment";

// 고도는 레일 윗면 기준 미터다.
const DANGSAN_RAIL_HEIGHT = 18;

function smooth(t: number) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}
// Horizontal limits follow the OSM viaduct and portals. Vertical control points are visual estimates.
const profile = [[southPortal, 0], [-240, 10], [0, 10], [290, DANGSAN_RAIL_HEIGHT],
  [bridgeLength - 300, DANGSAN_RAIL_HEIGHT], [bridgeLength, 6], [northPortal, 0]] as const;
export function railHeightAt(along: number) {
  if (along <= southPortal || along >= northPortal) return 0;
  for (let i = 1; i < profile.length; i++) {
    const [end, next] = profile[i];
    if (along <= end) {
      const [start, prev] = profile[i - 1];
      return prev + (next - prev) * smooth((along - start) / (end - start));
    }
  }
  return 0;
}
