import { describe, expect, it } from "vitest";
import {
  createDroneState,
  createEmptyDroneInput,
  DRONE_MAX_ALTITUDE,
  DRONE_MIN_ALTITUDE,
  droneSpeedKmh,
  formatCompassHeading,
  stepDroneState,
} from "./drone-physics";

describe("drone-physics", () => {
  it("moves north when heading is 0 and forward is pressed", () => {
    let state = createDroneState(126.97, 37.55, 100, 0);
    const input = { ...createEmptyDroneInput(), forward: true };
    for (let i = 0; i < 20; i++) {
      state = stepDroneState(state, input, 0.05);
    }

    expect(state.lat).toBeGreaterThan(37.55);
    expect(Math.abs(state.lng - 126.97)).toBeLessThan(1e-6);
    expect(state.pitch).toBeLessThan(0);
    expect(droneSpeedKmh(state)).toBeGreaterThan(50);
  });

  it("moves east when heading is 90 degrees and forward is pressed", () => {
    let state = createDroneState(126.97, 37.55, 100, 90);
    const input = { ...createEmptyDroneInput(), forward: true };
    for (let i = 0; i < 20; i++) {
      state = stepDroneState(state, input, 0.05);
    }

    expect(state.lng).toBeGreaterThan(126.97);
    expect(Math.abs(state.lat - 37.55)).toBeLessThan(1e-6);
  });

  it("clamps altitude within min and max flight envelope", () => {
    let low = createDroneState(126.97, 37.55, DRONE_MIN_ALTITUDE + 2, 0);
    const descend = { ...createEmptyDroneInput(), descend: true };
    for (let i = 0; i < 40; i++) low = stepDroneState(low, descend, 0.05);
    expect(low.altitude).toBe(DRONE_MIN_ALTITUDE);

    let high = createDroneState(126.97, 37.55, DRONE_MAX_ALTITUDE - 2, 0);
    const ascend = { ...createEmptyDroneInput(), ascend: true };
    for (let i = 0; i < 40; i++) high = stepDroneState(high, ascend, 0.05);
    expect(high.altitude).toBe(DRONE_MAX_ALTITUDE);
  });

  it("decelerates smoothly to hover when inputs are released", () => {
    let state = createDroneState(126.97, 37.55, 100, 0);
    const forward = { ...createEmptyDroneInput(), forward: true };
    for (let i = 0; i < 20; i++) state = stepDroneState(state, forward, 0.05);
    expect(droneSpeedKmh(state)).toBeGreaterThan(50);

    const idle = createEmptyDroneInput();
    for (let i = 0; i < 80; i++) state = stepDroneState(state, idle, 0.05);
    expect(droneSpeedKmh(state)).toBeLessThan(0.5);
  });

  it("formats compass cardinal labels accurately", () => {
    expect(formatCompassHeading(0)).toEqual({ degrees: 0, cardinal: "N" });
    expect(formatCompassHeading(Math.PI / 2)).toEqual({ degrees: 90, cardinal: "E" });
    expect(formatCompassHeading(Math.PI)).toEqual({ degrees: 180, cardinal: "S" });
    expect(formatCompassHeading((Math.PI * 3) / 2)).toEqual({ degrees: 270, cardinal: "W" });
  });
});
