// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SubwayLineLegend } from "../../components/subway-line-legend";
import { REGIONAL_LINES } from "../travel-time/regional-lines";
import {
  CAPITAL_LINE_COLORS,
  CAPITAL_LINE_LIST,
  getCapitalLineBadgeStyle,
  getCapitalLineColor,
} from "./capital-line-colors";
import { operatingLines } from "./capital-network";
import { SUBWAY_LINE_COLORS, SUBWAY_LINES } from "./subway-constants";

afterEach(cleanup);

describe("수도권 24개 노선 단일 색상 레지스트리", () => {
  it("24개 운행 노선 전체를 빠짐없이 정의하고 기존 상수·광역 노선과 색상을 일치시킨다", () => {
    expect(CAPITAL_LINE_LIST).toHaveLength(24);
    expect(operatingLines.map(line => line.id).sort()).toEqual(
      CAPITAL_LINE_LIST.map(line => line.id).sort(),
    );

    for (const lineNumber of SUBWAY_LINES) {
      expect(SUBWAY_LINE_COLORS[lineNumber]).toBe(CAPITAL_LINE_COLORS[String(lineNumber)].brand);
    }

    for (const regional of REGIONAL_LINES) {
      expect(regional.color).toBe(CAPITAL_LINE_COLORS[regional.id].brand);
    }
  });

  it("OSM 불일치 3개 노선(서해선·의정부·신분당선)을 공식 CI 색상으로 정규화한다", () => {
    expect(CAPITAL_LINE_COLORS.SH.brand).toBe("#8FC31F");
    expect(CAPITAL_LINE_COLORS.UJB.brand).toBe("#FDA600");
    expect(CAPITAL_LINE_COLORS.SBD.brand).toBe("#D4003B");
  });

  it("1~8호선 뱃지는 흰 글자, 밝은 노랑·베이지·민트 계열은 어두운 글자를 사용한다", () => {
    for (const lineNumber of SUBWAY_LINES) {
      expect(getCapitalLineBadgeStyle(lineNumber).color).toBe("#FFFFFF");
    }
    for (const brightId of ["L9", "GJ", "SB", "SH", "UI", "UJB", "IC1", "IC2"]) {
      expect(getCapitalLineBadgeStyle(brightId).color).toBe("#0B110E");
    }
  });

  it("다크·라이트 테마에 맞춰 최소 보정된 대비색을 반환한다", () => {
    // 다크에서 묻히는 어두운 노선은 명도를 소폭 올린다.
    expect(getCapitalLineColor("1", "dark")).toBe("#2F7DE1");
    expect(getCapitalLineColor("SBD", "dark")).toBe("#E62E54");
    // 라이트에서 날아가는 밝은 노선은 명도를 소폭 낮추고, 핵심 1~8호선은 원형을 유지한다.
    expect(getCapitalLineColor("SB", "light")).toBe("#C99300");
    expect(getCapitalLineColor("2", "light")).toBe("#00A84D");
  });
});

describe("SubwayLineLegend", () => {
  it("기본 접힘 상태에서 펼치면 24개 노선이 보이고 클릭 시 포커스·해제가 동작한다", () => {
    const onSelectLine = vi.fn();
    const { rerender } = render(
      <SubwayLineLegend theme="dark" onSelectLine={onSelectLine} />,
    );

    const toggle = screen.getByRole("button", { name: /노선/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "GTX-A" })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("button").length).toBeGreaterThanOrEqual(25);

    fireEvent.click(screen.getByRole("button", { name: "GTX-A" }));
    expect(onSelectLine).toHaveBeenCalledWith("GTXA");

    rerender(<SubwayLineLegend theme="dark" focusedLineId="GTXA" onSelectLine={onSelectLine} />);
    expect(screen.getByRole("button", { name: "GTX-A" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "GTX-A 필터 해제" }));
    expect(onSelectLine).toHaveBeenCalledWith(null);
  });

  it("패널 바깥을 클릭하거나 Esc를 누르면 열린 노선·검색 패널이 자동으로 닫힌다", () => {
    render(
      <div>
        <div data-testid="map-surface" />
        <SubwayLineLegend
          theme="dark"
          onSelectLine={() => {}}
          searchContent={<p>검색 영역</p>}
        />
      </div>,
    );

    const linesToggle = screen.getByRole("button", { name: /노선/ });
    fireEvent.click(linesToggle);
    expect(linesToggle.getAttribute("aria-expanded")).toBe("true");

    fireEvent.pointerDown(screen.getByTestId("map-surface"));
    expect(linesToggle.getAttribute("aria-expanded")).toBe("false");

    const searchToggle = screen.getByRole("button", { name: "역·장래 철도 검색" });
    fireEvent.click(searchToggle);
    expect(searchToggle.getAttribute("aria-expanded")).toBe("true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(searchToggle.getAttribute("aria-expanded")).toBe("false");
  });
});
