// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MapSearch from "./map-search";

afterEach(() => {
  cleanup();
});

describe("MapSearch", () => {
  it("검색어와 범위가 비어 있을 때는 목록을 숨기고 검색 입력 시 결과를 표시한다", () => {
    const choose = vi.fn();
    const { container } = render(<MapSearch choose={choose} />);

    expect(container.querySelector(".map-search-results")).toBeNull();

    const input = screen.getByRole("searchbox", { name: "지도 검색" });
    fireEvent.change(input, { target: { value: "구의" } });

    const results = container.querySelector(".map-search-results");
    expect(results).not.toBeNull();
    expect(results?.querySelector(".line-badge")).not.toBeNull();
    expect(screen.getByRole("button", { name: /구의/ })).toBeTruthy();
  });

  it("역 범위 칩을 선택하고 스크롤 끝에 도달하면 추가 항목을 자동으로 불러온다", () => {
    const { container } = render(<MapSearch choose={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "역" }));

    const list = container.querySelector(".map-search-results") as HTMLDivElement;
    expect(list).not.toBeNull();

    const itemCount = () => list.querySelectorAll("button:not(.map-search-more)").length;
    expect(itemCount()).toBe(30);

    Object.defineProperty(list, "clientHeight", { configurable: true, value: 320 });
    Object.defineProperty(list, "scrollHeight", { configurable: true, value: 1200 });
    Object.defineProperty(list, "scrollTop", { configurable: true, value: 860 });
    fireEvent.scroll(list);

    expect(itemCount()).toBe(60);
  });
});
