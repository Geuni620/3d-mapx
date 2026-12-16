import { COMPARE_PRESET_SETS, sharedDestination, type CandidateComparisonRow } from "./travel-compare";
import type { TravelNetwork } from "./travel-network";
import { TravelPlaceSearch } from "./travel-place-search";
import type { TravelEndpoint } from "./travel-route";
import { endpointKey, MAX_CANDIDATES, tripKey, type SavedTrip } from "./travel-storage";
import { endpointLabel, minutesText } from "./travel-time-format";
import type { TravelYear } from "./travel-years";

function formatCandidateDelta(row: CandidateComparisonRow): string {
  const baseline = row.years[0]?.seconds;
  const final = row.years.at(-1)?.seconds;
  if (baseline === null || baseline === undefined || final === null || final === undefined) return "";
  const diffMinutes = Math.round(final / 60) - Math.round(baseline / 60);
  if (diffMinutes < 0) {
    if (!row.futureLines2040.length) return `2026 대비 −${-diffMinutes}분`;
    const lead = row.futureLines2040[0];
    const extra = row.futureLines2040.length > 1 ? ` 외 ${row.futureLines2040.length - 1}` : "";
    return `2026 대비 −${-diffMinutes}분 · ${lead}${extra}`;
  }
  if (diffMinutes > 0) return `2026 대비 +${diffMinutes}분`;
  if (baseline - final >= 1 && row.futureLines2040.length > 0) {
    return `1분 미만 단축 · ${row.futureLines2040[0]}`;
  }
  return "2026과 동일";
}

export function TravelComparePanel({
  candidates,
  rows,
  year,
  labelNetwork,
  origin,
  destination,
  busLoading,
  activeTripId,
  onSelectCandidate,
  onAddCandidate,
  onAddCurrent,
  onRemoveCandidate,
  onLoadPreset,
  onClearCandidates,
}: {
  candidates: SavedTrip[];
  rows: CandidateComparisonRow[];
  year: TravelYear;
  labelNetwork: TravelNetwork;
  origin: TravelEndpoint | null;
  destination: TravelEndpoint | null;
  busLoading: boolean;
  activeTripId: string | null;
  onSelectCandidate: (trip: SavedTrip) => void;
  onAddCandidate: (origin: TravelEndpoint, destination: TravelEndpoint) => void;
  onAddCurrent: () => void;
  onRemoveCandidate: (id: string) => void;
  onLoadPreset: (presetId: string) => void;
  onClearCandidates: () => void;
}) {
  const commonTarget = sharedDestination(candidates);
  const addTarget = commonTarget ?? (destination ? {
    endpoint: destination,
    label: endpointLabel(destination, labelNetwork) ?? "도착지",
  } : null);
  const currentId = origin && destination ? tripKey(origin, destination) : null;
  const currentSaved = Boolean(currentId && candidates.some(item => item.id === currentId));
  const maxSelectedSeconds = Math.max(0, ...rows.map(row => row.selectedSeconds ?? 0));

  return (
    <div className="travel-compare">
      {addTarget && candidates.length < MAX_CANDIDATES && (
        <div className="travel-compare-adder">
          <TravelPlaceSearch
            network={labelNetwork}
            role="출발지"
            ariaLabel={`${addTarget.label}행 출발 후보 추가`}
            placeholder={`${addTarget.label}행 출발 후보 추가 · 역 또는 아파트`}
            choose={picked => {
              if (endpointKey(picked) === endpointKey(addTarget.endpoint)) return;
              onAddCandidate(picked, addTarget.endpoint);
            }}
          />
        </div>
      )}

      {origin && destination && !currentSaved && candidates.length < MAX_CANDIDATES && (
        <button type="button" className="travel-compare-add-current" onClick={onAddCurrent}>
          + 현재 구간 비교에 담기
        </button>
      )}

      {busLoading && (
        <p className="travel-bus-status" role="status">
          버스 노선을 불러오는 중입니다. 완료되면 버스·자동 최적 비교도 반영됩니다.
        </p>
      )}

      {candidates.length === 0 ? (
        <div className="travel-compare-empty">
          <p>후보 역이나 아파트를 최대 {MAX_CANDIDATES}곳까지 담아 2026~2040년 출퇴근 변화를 나란히 비교할 수 있습니다.</p>
          <div className="travel-compare-presets">
            {COMPARE_PRESET_SETS.map(preset => (
              <button key={preset.id} type="button" onClick={() => onLoadPreset(preset.id)}>
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <ul className="travel-compare-list" aria-label="후보지 비교 목록">
            {rows.map(row => {
              const isActive = activeTripId === row.trip.id;
              const ratio = row.selectedSeconds && maxSelectedSeconds > 0
                ? Math.max(8, Math.round((row.selectedSeconds / maxSelectedSeconds) * 100))
                : 0;
              const deltaText = formatCandidateDelta(row);
              return (
                <li key={row.trip.id} className="travel-compare-card" data-active={isActive ? "" : undefined}>
                  <button type="button" className="travel-compare-main" onClick={() => onSelectCandidate(row.trip)}>
                    <div className="travel-compare-head">
                      <div className="travel-compare-title">
                        {commonTarget ? (
                          <>
                            <strong>{row.trip.originLabel}</strong>
                            <small>→ {row.trip.destinationLabel} · {row.modeLabel}</small>
                          </>
                        ) : (
                          <>
                            <strong>{row.trip.originLabel} → {row.trip.destinationLabel}</strong>
                            <small>{row.modeLabel}</small>
                          </>
                        )}
                      </div>
                      {(row.isFastestSelected || row.isLargestGain) && (
                        <span className="travel-compare-tags">
                          {row.isFastestSelected && <span className="travel-compare-tag" data-tone="fastest">최단</span>}
                          {row.isLargestGain && <span className="travel-compare-tag" data-tone="gain">최대 단축</span>}
                        </span>
                      )}
                    </div>

                    <div className="travel-compare-metric">
                      {row.selectedSeconds !== null ? (
                        <strong>{minutesText(row.selectedSeconds)}<span>분</span></strong>
                      ) : (
                        <strong className="travel-compare-empty-time">경로 없음</strong>
                      )}
                      {deltaText && <span className="travel-compare-delta">{deltaText}</span>}
                    </div>

                    {ratio > 0 && (
                      <div className="travel-compare-bar" aria-hidden="true">
                        <span style={{ width: `${ratio}%` }} />
                      </div>
                    )}

                    <div className="travel-compare-years">
                      {row.years.map(item => (
                        <span key={item.year} data-selected={item.year === year ? "" : undefined}>
                          <small>{item.year}</small>
                          <b>{item.seconds !== null ? `${minutesText(item.seconds)}분` : "—"}</b>
                        </span>
                      ))}
                    </div>
                  </button>
                  <button
                    type="button"
                    className="travel-compare-remove"
                    aria-label={`${row.trip.originLabel} → ${row.trip.destinationLabel} 비교에서 삭제`}
                    onClick={() => onRemoveCandidate(row.trip.id)}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="travel-compare-footer">
            <span>비교 {candidates.length}/{MAX_CANDIDATES} · 대표 수단 기준</span>
            <button type="button" className="travel-text-action" onClick={onClearCandidates}>전체 비우기</button>
          </div>
        </>
      )}
    </div>
  );
}
