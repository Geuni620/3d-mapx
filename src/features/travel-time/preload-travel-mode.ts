let travelModePromise: Promise<typeof import("./travel-time-mode")> | undefined;

/** 소요시간 모드 청크를 한 번만 미리 불러와 첫 진입 지연을 줄인다. */
export function preloadTravelMode() {
  travelModePromise ??= import("./travel-time-mode");
  return travelModePromise;
}
