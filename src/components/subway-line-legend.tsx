import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { MapTheme } from "../app/seoul-daylight";
import {
  CAPITAL_LINE_COLORS,
  CAPITAL_LINE_GROUPS,
  CAPITAL_LINE_LIST,
  getCapitalLineColor,
} from "../features/subway/capital-line-colors";
import "./subway-line-legend.css";

export type LegendPanelMode = "none" | "lines" | "search";

interface SubwayLineLegendProps {
  theme: MapTheme;
  focusedLineId?: string;
  onSelectLine: (lineId: string | null) => void;
  defaultOpen?: boolean;
  panel?: LegendPanelMode;
  onPanelChange?: (panel: LegendPanelMode) => void;
  searchContent?: ReactNode;
}

const PREVIEW_LINE_IDS = ["1", "2", "3", "4", "5", "6", "7", "8", "L9", "SB", "SBD", "GTXA"] as const;

export function SubwayLineLegend({
  theme,
  focusedLineId,
  onSelectLine,
  defaultOpen = false,
  panel: controlledPanel,
  onPanelChange,
  searchContent,
}: SubwayLineLegendProps) {
  const [uncontrolledPanel, setUncontrolledPanel] = useState<LegendPanelMode>(defaultOpen ? "lines" : "none");
  const panel = controlledPanel ?? uncontrolledPanel;
  const setPanel = (next: LegendPanelMode) => {
    if (controlledPanel === undefined) setUncontrolledPanel(next);
    onPanelChange?.(next);
  };
  const setPanelRef = useRef(setPanel);
  setPanelRef.current = setPanel;

  const containerRef = useRef<HTMLElement>(null);
  const isOpen = panel !== "none";
  const linesOpen = panel === "lines";
  const searchOpen = panel === "search";
  const focused = focusedLineId ? CAPITAL_LINE_COLORS[focusedLineId] : undefined;

  useEffect(() => {
    if (!isOpen) return;
    // 지도 등 바깥 영역 클릭·드래그나 Esc 입력 시 열린 노선·검색 패널을 즉시 닫는다.
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && containerRef.current?.contains(event.target)) return;
      setPanelRef.current("none");
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setPanelRef.current("none");
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  return (
    <aside ref={containerRef} className="capital-line-legend" aria-label="수도권 노선 색상 범례 및 필터">
      <div className="capital-line-legend-bar">
        {searchContent !== undefined && (
          <>
            <button
              type="button"
              className="capital-line-search-toggle"
              aria-label="역·장래 철도 검색"
              aria-expanded={searchOpen}
              title="역·장래 철도 검색 (/)"
              onClick={() => setPanel(searchOpen ? "none" : "search")}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <circle cx="7" cy="7" r="4.8" fill="none" stroke="currentColor" strokeWidth="1.7" />
                <path d="M10.7 10.7 14 14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
            <span className="capital-line-bar-divider" aria-hidden="true" />
          </>
        )}

        <button
          type="button"
          className="capital-line-legend-toggle"
          aria-expanded={linesOpen}
          onClick={() => setPanel(linesOpen ? "none" : "lines")}
        >
          <span>노선</span>
          {!focused && (
            <span className="capital-line-legend-preview" aria-hidden="true">
              {PREVIEW_LINE_IDS.map(id => (
                <i key={id} style={{ backgroundColor: getCapitalLineColor(id, theme) }} />
              ))}
            </span>
          )}
          <span className="capital-line-legend-caret" aria-hidden="true">
            {linesOpen ? "▴" : "▾"}
          </span>
        </button>

        {focused && (
          <span
            className="capital-line-legend-active"
            style={{ "--legend-line-color": getCapitalLineColor(focused.id, theme) } as CSSProperties}
          >
            <i aria-hidden="true" />
            <span>{focused.label}</span>
            <button
              type="button"
              aria-label={`${focused.label} 필터 해제`}
              onClick={() => onSelectLine(null)}
            >
              ×
            </button>
          </span>
        )}
      </div>

      {linesOpen && (
        <div className="capital-line-legend-panel">
          {CAPITAL_LINE_GROUPS.map(group => (
            <section key={group.id} className="capital-line-legend-group" aria-label={group.label}>
              <h3>{group.label}</h3>
              <div className="capital-line-legend-chips">
                {CAPITAL_LINE_LIST.filter(line => line.group === group.id).map(line => {
                  const active = focusedLineId === line.id;
                  const color = getCapitalLineColor(line.id, theme);
                  return (
                    <button
                      key={line.id}
                      type="button"
                      className="capital-line-legend-chip"
                      aria-pressed={active}
                      style={{ "--legend-line-color": color } as CSSProperties}
                      onClick={() => onSelectLine(active ? null : line.id)}
                    >
                      <i aria-hidden="true" />
                      <span>{line.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {searchOpen && searchContent !== undefined && (
        <div className="capital-line-legend-panel capital-line-search-panel" role="region" aria-label="역·장래 철도 검색">
          {searchContent}
        </div>
      )}
    </aside>
  );
}
