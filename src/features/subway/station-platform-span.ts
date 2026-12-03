import { SUBWAY_TRAIN_CAR_SPACING_METERS } from "./subway-train-dimensions";

/** 선로를 따른 x에서 승강장 다각형의 횡단면 경계를 찾는다. */
export function platformSides(ring: [number, number][], x: number) {
  const sides: number[] = [];
  for (let i = 1; i < ring.length; i++) {
    const [ax, az] = ring[i - 1], [bx, bz] = ring[i];
    if ((ax > x) !== (bx > x)) sides.push(az + (bz - az) * (x - ax) / (bx - ax));
  }
  return sides.sort((a, b) => a - b);
}

const carsByLine: Record<string, number> = { "1": 10, "2": 10, "3": 10, "4": 10, "5": 8, "6": 8, "7": 8, "8": 6 };
const branchCars: Record<string, number> = {
  "1:광명": 4,
  "2:신설동": 4, "2:용두": 4, "2:신답": 4, "2:용답": 4,
  "2:까치산": 6, "2:신정네거리": 6, "2:양천구청": 6, "2:도림천": 6,
};

/** 외곽이 없는 역의 대표 승강장은 해당 편성을 수용하고, 등록 면적이 있으면 그 면적을 유지한다. */
export function schematicPlatformSize(station: { line: string; name: string }, area?: number | null) {
  const cars = branchCars[station.line + ":" + station.name.split("(")[0]] ?? carsByLine[station.line] ?? 0;
  // 본선 모형의 양 끝 연결기와 지도 좌표계 환산 오차까지 대표 외곽 안에 둔다.
  const formationLength = cars > 0 ? cars * SUBWAY_TRAIN_CAR_SPACING_METERS + 1 : 0;
  const length = Math.max(area && area > 0 ? Math.sqrt(area * 11) : 76, formationLength);
  return { length, width: area && area > 0 ? area / length : 12 };
}
