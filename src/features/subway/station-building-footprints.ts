export const STATION_SHELL_PROPERTY = "mapx_station_shell";

export interface BuildingFootprint {
  bounds: readonly number[];
  occupancy: number;
  tag: string;
  shell?: string;
  canopy?: { corners: readonly (readonly [number, number])[]; base: number; top: number };
}

// OSM way/1156295066의 2번 출구 차양. 첫 점과 마지막 점이 본체에 붙고 가운데 두 점은 광장 쪽 끝이다.
export const ungilsanCanopy: BuildingFootprint = {
  bounds: [127.3095069,37.5543845,127.3104698,37.5550367], occupancy: .43369,
  tag: "ungilsan-exit-two-portico_exterior",
  canopy: {
    corners: [[127.3101691,37.554476],[127.310115,37.5543845],[127.3100698,37.5544031],[127.310115,37.5545061]],
    base: 2.96, top: 3.39,
  },
};

// OpenFreeMap은 z14 원본을 근거리에서 확대해 쓴다.
export function buildingTileBounds([west, south, east, north]: readonly number[]) {
  const x = (lng: number) => (lng + 180) / 360 * 16384;
  const y = (lat: number) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 16384;
  return [x(west), y(north), x(east), y(south)];
}
