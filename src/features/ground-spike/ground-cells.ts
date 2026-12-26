import { lonLatOf, mercatorMeters } from "./ground-tile-codec";

// 바닥을 굽는 칸. 웹 메르카토르 타일 격자를 그대로 써서 이웃 칸과 모서리가 정확히 맞는다.
// 가까운 곳은 잘게(17단계, 한 변 약 240m), 먼 곳은 크게(15단계, 약 970m) 굽고 텍스처 크기는 같다.

/** 칸 텍스처의 한 변(텍셀). 바깥 한 줄씩은 이웃 칸의 첫 줄과 같은 자리라 보간이 칸 경계에서 끊기지 않는다. */
export const CELL_TEXELS = 512;
export const CELL_INNER = CELL_TEXELS - 2;
export const MIN_LEVEL = 15, MAX_LEVEL = 17;
/**
 * 굽을 때 칸 둘레에 더 두는 여유(m). 틈 메우기와 교차로 묶기는 둘레 20m씩을, 차선을 끊는 거리는 그 결과의 1m 안쪽을 본다.
 * 이만큼 넓혀 구운 뒤 가운데만 잘라 쓰면 이웃 칸과 같은 값이 나온다.
 */
export const BAKE_MARGIN = 48;

export interface CellFrame {
  /** 북서 모서리의 메르카토르 좌표와 한 변의 길이. */
  x0: number; y0: number; span: number;
  /** 칸 가운데 위도에서 메르카토르 좌표 1의 길이(m)와 칸 한 변의 길이(m). */
  unit: number; width: number;
}

export function cellFrame(level: number, x: number, y: number): CellFrame {
  const span = 1 / 2 ** level, unit = mercatorMeters(lonLatOf((x + 0.5) * span, (y + 0.5) * span)[1]);
  return { x0: x * span, y0: y * span, span, unit, width: span * unit };
}

/** 자료 조각 폴더(public/ground-tiles 또는 VITE_GROUND_TILES_URL)의 주소. 워커는 제 위치를 기준으로 삼으므로 화면 쪽에서 구해 넘긴다. */
export function groundTilesUrl() {
  const configured = import.meta.env.VITE_GROUND_TILES_URL?.trim();
  if (configured) return configured.endsWith("/") ? configured : `${configured}/`;
  return `${new URL(import.meta.env.BASE_URL, location.href).href}ground-tiles/`;
}

export function cellId(level: number, x: number, y: number) {
  return `${level}/${x}/${y}`;
}
