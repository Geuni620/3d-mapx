const SNOW_ACCUMULATION_MS = 26_000;

/** URL `?snow=0..1` 값이 있으면 고정 적설 비율을 반환한다. */
export function parseSnowOverride(search: string): number | null {
  const raw = new URLSearchParams(search).get("snow");
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed)) : null;
}

/** 경과 시간에 따라 0→1로 부드럽게 쌓이는 적설 진행률 곡선(ease-out). */
export function computeSnowProgress(elapsedMs: number): number {
  const linear = Math.max(0, Math.min(1, elapsedMs / SNOW_ACCUMULATION_MS));
  return 1 - (1 - linear) ** 2.2;
}
