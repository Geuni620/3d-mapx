// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import XrayOverview from "./xray-overview";

const handlers = new Map<string, Set<(event: { originalEvent?: unknown }) => void>>();
const mapMock = {
  getPitch: vi.fn(() => 0),
  easeTo: vi.fn(),
  fitBounds: vi.fn(),
  on: vi.fn((name: string, fn: (event: { originalEvent?: unknown }) => void) => {
    const set = handlers.get(name) ?? new Set();
    set.add(fn);
    handlers.set(name, set);
  }),
  off: vi.fn((name: string, fn: (event: { originalEvent?: unknown }) => void) => {
    handlers.get(name)?.delete(fn);
  }),
};

const surfaceMock = {
  set: vi.fn(),
  dispose: vi.fn(),
};
const xraySurfaceMock = vi.fn<(...args: unknown[]) => typeof surfaceMock>(() => surfaceMock);

vi.mock("react-map-gl/maplibre", () => ({
  useMap: () => ({ current: { getMap: () => mapMock } }),
}));
vi.mock("./xray-surface", () => ({
  xraySurface: (...args: unknown[]) => xraySurfaceMock(...args),
}));
vi.mock("./tunnel-tubes", () => ({
  default: ({ line }: { line?: number }) => <div data-testid="mock-tubes" data-line={String(line ?? "")} />,
}));

beforeEach(() => {
  handlers.clear();
  vi.clearAllMocks();
  mapMock.getPitch.mockReturnValue(0);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("자유 탐색형 지하 X-ray", () => {
  it("지표만 투과하고 드래그·줌·회전을 해도 X-ray가 꺼지지 않는다", () => {
    const close = vi.fn();
    render(<XrayOverview theme="dark" focusedLine={2} close={close} />);

    expect(xraySurfaceMock).toHaveBeenCalledWith(mapMock, "dark", false);
    expect(surfaceMock.set).toHaveBeenCalledWith(true);
    expect(mapMock.easeTo).toHaveBeenCalledWith({ pitch: 50, duration: 0 });

    for (const eventName of ["dragstart", "zoomstart", "rotatestart"]) {
      for (const fn of handlers.get(eventName) ?? []) fn({ originalEvent: {} });
    }
    expect(close).not.toHaveBeenCalled();
  });

  it("전체 보기와 대표 환승역 칩이 카메라를 이동하고, Esc와 닫기 버튼으로만 종료된다", () => {
    const close = vi.fn();
    const view = render(<XrayOverview theme="light" close={close} />);

    const allButton = screen.getByRole("button", { name: "전체" });
    fireEvent.click(allButton);
    expect(allButton.getAttribute("aria-pressed")).toBe("true");
    expect(mapMock.fitBounds).toHaveBeenCalledOnce();

    const dongdaemun = screen.getByRole("button", { name: "동대문" });
    fireEvent.click(dongdaemun);
    expect(dongdaemun.getAttribute("aria-pressed")).toBe("true");
    expect(allButton.getAttribute("aria-pressed")).toBe("false");
    expect(mapMock.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 16.8, pitch: 58, bearing: 25 }));

    // 사용자가 지도를 움직이면 환승역 하이라이트만 풀리고 X-ray는 유지된다.
    act(() => {
      for (const fn of handlers.get("dragstart") ?? []) fn({ originalEvent: {} });
    });
    expect(dongdaemun.getAttribute("aria-pressed")).toBe("false");
    expect(close).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "지하 X-ray 끄기" }));
    expect(close).toHaveBeenCalledTimes(2);

    view.unmount();
    expect(surfaceMock.dispose).toHaveBeenCalledOnce();
  });
});
