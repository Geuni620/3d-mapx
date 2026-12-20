export const GA_MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]+$/i;

type GtagFn = (command: string, target: string, params?: Record<string, string | number | boolean>) => void;

export function normalizeGaMeasurementId(value?: string): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || !GA_MEASUREMENT_ID_PATTERN.test(trimmed)) return undefined;
  return trimmed;
}

// 개발·테스트·광고차단기 환경에서 gtag가 없으면 조용히 무시한다.
export function trackEvent(name: string, params?: Record<string, string | number | boolean>): void {
  const gtag = (globalThis as { gtag?: GtagFn }).gtag;
  if (typeof gtag !== "function") return;
  gtag("event", name, params);
}
