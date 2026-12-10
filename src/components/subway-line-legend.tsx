import { useState, type CSSProperties } from "react";
import type { MapTheme } from "../app/seoul-daylight";
import {
  CAPITAL_LINE_COLORS,
  CAPITAL_LINE_GROUPS,
  CAPITAL_LINE_LIST,
  getCapitalLineColor,
} from "../features/subway/capital-line-colors";
import "./subway-line-legend.css";

interface SubwayLineLegendProps {
  theme: MapTheme;
  focusedLineId?: string;
  onSelectLine: (lineId: string | null) => void;
  defaultOpen?: boolean;
}

const PREVIEW_LINE_IDS = ["1", "2", "3", "4", "5", "6", "7", "8", "L9", "SB", "SBD", "GTXA"] as const;

export function SubwayLineLegend({
  theme,
  focusedLineId,
  onSelectLine,
  defaultOpen = false,
}: SubwayLineLegendProps) {
  const [open, setOpen] = useState(defaultOpen);
  const focused = focusedLineId ? CAPITAL_LINE_COLORS[focusedLineId] : undefined;

  return (
    <aside className="capital-line-legend" aria-label="수도권 노선 색상 범례 및 필터">
      <div className="capital-line-legend-bar">
        <button
          type="button"
          className="capital-line-legend-toggle"
          aria-expanded={open}
          onClick={() => setOpen(previous => !previous)}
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
            {open ? "▴" : "▾"}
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

      {open && (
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
    </aside>
  );
}
