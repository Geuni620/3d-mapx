import type { BusRide } from "./travel-access";
import { ACCESS_COLORS } from "./travel-mode-display";

const BLUE = ACCESS_COLORS.bus;
const GREEN = { light: "#21783d", dark: "#78d887" };
const RED = { light: "#b52f3d", dark: "#ff8792" };
const YELLOW = { light: "#916300", dark: "#ffce59" };

export function busColor({ region, routeType }: Pick<BusRide, "region" | "routeType">) {
  if (/광역|직행좌석/.test(routeType)) return RED;
  if (region === "gyeonggi") {
    if (routeType.includes("좌석")) return BLUE;
    if (routeType.includes("마을")) return YELLOW;
    if (routeType.includes("일반")) return GREEN;
  } else {
    if (/지선|마을/.test(routeType)) return GREEN;
    if (routeType.includes("순환")) return YELLOW;
  }
  return BLUE;
}
