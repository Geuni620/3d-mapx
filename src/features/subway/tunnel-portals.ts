import { getSubwayMapPaths } from "./subway-paths";
import type { SubwayLineNumber } from "./subway-constants";
import { calculateCoordinateDistanceMeters } from "./subway-route-sampler";
import type { TrackPosition } from "./track-position";

export interface SubwayTunnelPortal {
  id: string;
  lineNumber: SubwayLineNumber;
  longitude: number;
  latitude: number;
}

const PORTAL_MERGE_METERS = 70;

function isSurfacePosition(position: TrackPosition) {
  return position === "surface" || position === "open";
}

let cachedPortals: SubwayTunnelPortal[] | undefined;

/**
 * 선로의 지상(surface/open)과 지하(underground) 구간이 맞닿는 터널 입출구 좌표를 추출한다.
 * 상·하행 병렬 선로의 같은 포털은 반경 70m 이내에서 하나로 묶는다.
 */
export function getSubwayTunnelPortals(): readonly SubwayTunnelPortal[] {
  if (cachedPortals) return cachedPortals;

  const paths = getSubwayMapPaths();
  const portals: SubwayTunnelPortal[] = [];

  for (let i = 1; i < paths.length; i++) {
    const prev = paths[i - 1];
    const curr = paths[i];
    if (prev.lineNumber !== curr.lineNumber) continue;

    const prevEnd = prev.path.at(-1);
    const currStart = curr.path[0];
    if (!prevEnd || !currStart) continue;
    // 같은 원본 세그먼트에서 이어진 인접 구간만 전환점으로 본다.
    if (Math.abs(prevEnd[0] - currStart[0]) > 1e-5 || Math.abs(prevEnd[1] - currStart[1]) > 1e-5) continue;

    const entersOrExitsTunnel =
      (isSurfacePosition(prev.position) && curr.position === "underground") ||
      (prev.position === "underground" && isSurfacePosition(curr.position));
    if (!entersOrExitsTunnel) continue;

    const [longitude, latitude] = currStart;
    const duplicate = portals.some(
      existing =>
        existing.lineNumber === curr.lineNumber &&
        calculateCoordinateDistanceMeters([existing.longitude, existing.latitude], [longitude, latitude]) < PORTAL_MERGE_METERS,
    );
    if (duplicate) continue;

    portals.push({
      id: `portal-${curr.lineNumber}-${portals.length}`,
      lineNumber: curr.lineNumber,
      longitude,
      latitude,
    });
  }

  cachedPortals = portals;
  return cachedPortals;
}

export function tunnelPortalsGeoJson(): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: getSubwayTunnelPortals().map(portal => ({
      type: "Feature",
      properties: {
        id: portal.id,
        lineNumber: String(portal.lineNumber),
      },
      geometry: {
        type: "Point",
        coordinates: [portal.longitude, portal.latitude],
      },
    })),
  };
}
