// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeoulSubwayExplorer } from "./seoul-subway-explorer";

vi.mock("../../components/seoul-subway-map", () => ({
  SeoulSubwayMap: ({
    travel,
    menuOpen,
    inspection,
  }: {
    travel: boolean;
    menuOpen: boolean;
    inspection: { request: unknown };
  }) => (
    <div
      data-testid="mock-subway-map"
      data-travel={String(travel)}
      data-menu-open={String(menuOpen)}
      data-inspection={inspection.request ? "active" : "none"}
    />
  ),
}));

vi.mock("../atlas/map-search", () => ({
  default: () => <div data-testid="mock-map-search">검색 입력</div>,
}));

function dispatchBeforeToggle(element: HTMLElement, newState: "open" | "closed") {
  const event = new Event("beforetoggle", { bubbles: false });
  Object.defineProperty(event, "newState", { value: newState });
  fireEvent(element, event);
}

beforeEach(() => {
  history.replaceState(null, "", "/");
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
});

describe("지도 상단 컨트롤 상호배타 동작", () => {
  it("소요시간이 열린 상태에서 보기 시트를 열면 소요시간이 즉시 닫히고, 반대로 소요시간을 열면 보기 시트가 닫힌다", () => {
    const { container } = render(<SeoulSubwayExplorer />);
    const travelButton = screen.getByRole("button", { name: "소요시간" });
    const viewButton = screen.getByRole("button", { name: "보기" });
    const popover = container.querySelector("#map-view-sheet") as HTMLElement;
    const hidePopover = vi.fn(() => dispatchBeforeToggle(popover, "closed"));
    Object.defineProperty(popover, "hidePopover", { configurable: true, value: hidePopover });

    // 1. 소요시간 열기
    fireEvent.click(travelButton);
    expect(travelButton.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("mock-subway-map").getAttribute("data-travel")).toBe("true");

    // 2. 소요시간이 열린 상태에서 보기 시트 열기 -> 소요시간 즉시 종료
    dispatchBeforeToggle(popover, "open");
    expect(travelButton.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("mock-subway-map").getAttribute("data-travel")).toBe("false");
    expect(viewButton.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: /지하 엑스레이/ })).toBeTruthy();

    // 3. 보기 시트가 열린 상태에서 소요시간 열기 -> hidePopover 호출 및 보기 시트 닫힘
    fireEvent.click(travelButton);
    expect(hidePopover).toHaveBeenCalled();
    expect(viewButton.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: /지하 엑스레이/ })).toBeNull();
    expect(travelButton.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("mock-subway-map").getAttribute("data-travel")).toBe("true");
  });

  it("좌상단 노선·검색 패널과 우상단 보기 시트·소요시간이 동시에 열리지 않는다", () => {
    const { container } = render(<SeoulSubwayExplorer />);
    const linesButton = screen.getByRole("button", { name: /노선/ });
    const searchButton = screen.getByRole("button", { name: "역·장래 철도 검색" });
    const travelButton = screen.getByRole("button", { name: "소요시간" });
    const viewButton = screen.getByRole("button", { name: "보기" });
    const popover = container.querySelector("#map-view-sheet") as HTMLElement;
    const hidePopover = vi.fn(() => dispatchBeforeToggle(popover, "closed"));
    Object.defineProperty(popover, "hidePopover", { configurable: true, value: hidePopover });

    // 노선 패널 열기 -> 보기 시트를 열면 노선 패널이 닫힌다
    fireEvent.click(linesButton);
    expect(linesButton.getAttribute("aria-expanded")).toBe("true");
    dispatchBeforeToggle(popover, "open");
    expect(linesButton.getAttribute("aria-expanded")).toBe("false");
    expect(viewButton.getAttribute("aria-expanded")).toBe("true");

    // 보기 시트가 열린 상태에서 / 단축키로 검색을 열면 보기 시트가 닫힌다
    fireEvent.keyDown(window, { key: "/" });
    expect(hidePopover).toHaveBeenCalled();
    expect(viewButton.getAttribute("aria-expanded")).toBe("false");
    expect(searchButton.getAttribute("aria-expanded")).toBe("true");

    // 검색이 열린 상태에서 소요시간을 열면 검색 패널이 닫힌다(소요시간 종료 후에도 닫힘 유지)
    fireEvent.click(travelButton);
    expect(travelButton.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(travelButton);
    expect(screen.getByRole("button", { name: "역·장래 철도 검색" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("보기 시트 안의 지하 엑스레이, 지하 전체 보기, 수도권 전체 지도를 누르면 보기 시트가 깔끔하게 닫힌다", () => {
    const { container } = render(<SeoulSubwayExplorer />);
    const viewButton = screen.getByRole("button", { name: "보기" });
    const popover = container.querySelector("#map-view-sheet") as HTMLElement;
    const hidePopover = vi.fn(() => dispatchBeforeToggle(popover, "closed"));
    Object.defineProperty(popover, "hidePopover", { configurable: true, value: hidePopover });

    // 지하 엑스레이
    hidePopover.mockClear();
    dispatchBeforeToggle(popover, "open");
    fireEvent.click(screen.getByRole("button", { name: /지하 엑스레이/ }));
    expect(hidePopover).toHaveBeenCalled();
    expect(viewButton.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: /지하 엑스레이/ })).toBeNull();
    expect(screen.getByTestId("mock-subway-map").getAttribute("data-inspection")).toBe("active");

    // 지하 전체 보기
    hidePopover.mockClear();
    dispatchBeforeToggle(popover, "open");
    fireEvent.click(screen.getByRole("button", { name: /지하 전체 보기/ }));
    expect(hidePopover).toHaveBeenCalled();
    expect(viewButton.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: /지하 전체 보기/ })).toBeNull();
    expect(screen.getByTestId("mock-subway-map").getAttribute("data-inspection")).toBe("active");

    // 수도권 전체 지도
    hidePopover.mockClear();
    dispatchBeforeToggle(popover, "open");
    fireEvent.click(screen.getByRole("button", { name: "수도권 전체 지도" }));
    expect(hidePopover).toHaveBeenCalled();
    expect(viewButton.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "수도권 전체 지도" })).toBeNull();
    expect(screen.getByTestId("mock-subway-map").getAttribute("data-inspection")).toBe("none");
  });
});
