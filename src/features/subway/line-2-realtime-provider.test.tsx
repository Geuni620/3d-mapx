// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTrainClock, TrainClock } from "../../app/train-clock";
import { Line2RealtimeProvider } from "./line-2-realtime-provider";

describe("Line2RealtimeProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("서버 응답이 unconfigured이면 추가 폴링과 가시성 재조회를 중단한다", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ status: "unavailable", reason: "unconfigured" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const clock = createTrainClock({ search: new URLSearchParams(), reduced: false, replaceTime() {} });

    render(
      <TrainClock.Provider value={clock}>
        <Line2RealtimeProvider enabled showStatus={false}>
          <div />
        </Line2RealtimeProvider>
      </TrainClock.Provider>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(60_000);
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("off-hours 등 일시 불가 상태에서는 30초 주기로 다시 조회한다", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ status: "unavailable", reason: "off-hours" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const clock = createTrainClock({ search: new URLSearchParams(), reduced: false, replaceTime() {} });

    render(
      <TrainClock.Provider value={clock}>
        <Line2RealtimeProvider enabled showStatus={false}>
          <div />
        </Line2RealtimeProvider>
      </TrainClock.Provider>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
