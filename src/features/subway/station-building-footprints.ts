export const STATION_SHELL_PROPERTY = "mapx_station_shell";

export interface BuildingFootprint {
  bounds: readonly number[];
  occupancy: number;
  tag: string;
  shell?: string;
}

// OpenFreeMap은 z14 원본을 근거리에서 확대해 쓴다.
export function buildingTileBounds([west, south, east, north]: readonly number[]) {
  const x = (lng: number) => (lng + 180) / 360 * 16384;
  const y = (lat: number) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 16384;
  return [x(west), y(north), x(east), y(south)];
}
