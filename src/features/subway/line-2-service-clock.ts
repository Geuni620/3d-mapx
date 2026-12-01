// 관측과 시간표의 차이를 재생 시각에 적용한다. 시계가 항상 앞으로 가야 역 순서와 차량 진행 방향이 유지된다.
const RAMP_MS = 4_000;
const MAX_RATE_CHANGE = 0.8;

interface ClockSample {
  offset: number;
  drift: number;
  driftPerSecond: number;
}

export function clockTransition(start: number, from: ClockSample, target: number) {
  const delta = target - from.offset - from.drift * RAMP_MS / 2;
  const duration = Math.max(2 * RAMP_MS, RAMP_MS + Math.abs(delta) / MAX_RATE_CHANGE);
  return { start, from, target, duration, peak: delta / (duration - RAMP_MS) };
}

export const scheduledClock: ClockSample = { offset: 0, drift: 0, driftPerSecond: 0 };

export function sampleClock(change: ReturnType<typeof clockTransition>, time: number): ClockSample {
  const { start, from, target, duration, peak } = change;
  const t = time - start;
  if (t >= duration) return { offset: target, drift: 0, driftPerSecond: 0 };
  if (t < RAMP_MS) {
    const slope = (peak - from.drift) / RAMP_MS;
    return { offset: from.offset + t * (from.drift + slope * t / 2),
      drift: from.drift + slope * t, driftPerSecond: slope * 1000 };
  }
  const left = duration - t;
  if (left < RAMP_MS) {
    return { offset: target - peak * left * left / (2 * RAMP_MS),
      drift: peak * left / RAMP_MS, driftPerSecond: -peak * 1000 / RAMP_MS };
  }
  return { offset: target - peak * (left - RAMP_MS / 2), drift: peak, driftPerSecond: 0 };
}
