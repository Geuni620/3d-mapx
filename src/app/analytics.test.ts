// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeGaMeasurementId, trackEvent } from "./analytics";

describe("Google Analytics 헬퍼", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("유효한 GA4 측정 ID만 정규화한다", () => {
    expect(normalizeGaMeasurementId(" G-AB12CD34 ")).toBe("G-AB12CD34");
    expect(normalizeGaMeasurementId("g-test123")).toBe("g-test123");
    expect(normalizeGaMeasurementId("")).toBeUndefined();
    expect(normalizeGaMeasurementId("   ")).toBeUndefined();
    expect(normalizeGaMeasurementId("UA-12345-1")).toBeUndefined();
    expect(normalizeGaMeasurementId("G-BAD'VALUE")).toBeUndefined();
    expect(normalizeGaMeasurementId(undefined)).toBeUndefined();
  });

  it("gtag가 있으면 event 명령으로 호출하고 없으면 무시한다", () => {
    expect(() => trackEvent("travel_mode_open")).not.toThrow();

    const gtag = vi.fn();
    vi.stubGlobal("gtag", gtag);
    trackEvent("bus_vehicles_toggle", { enabled: true });
    expect(gtag).toHaveBeenCalledWith("event", "bus_vehicles_toggle", { enabled: true });
  });
});
