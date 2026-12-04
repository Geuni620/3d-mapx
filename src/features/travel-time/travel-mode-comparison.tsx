import type { AccessComparison } from "./travel-route";
import type { BusLoadStatus } from "./bus-ride-display";
import { comparisonLabel, type ComparisonMode } from "./travel-mode-display";
import { TravelModeIcon } from "./travel-mode-icon";
import { minutesText } from "./travel-time-format";

export function TravelModeComparison({ choices, mode, stationPair, onMode, busStatus }: {
  choices: AccessComparison[];
  stationPair: boolean;
  mode: ComparisonMode;
  onMode: (mode: ComparisonMode) => void;
  busStatus: BusLoadStatus;
}) {
  return <section className="travel-comparison" aria-label="수단별 총시간">
    <h3>수단별 총시간</h3>
    <div className="travel-mode-options">
      {choices.map(({ mode: id, route }) => {
        const unavailable = id === "bus" && busStatus === "loading" ? "로딩 중" : "이용 불가";
        return <button key={id} type="button" data-mode={id} aria-pressed={mode === id}
          disabled={!route} onClick={() => onMode(id)}>
          <span><TravelModeIcon mode={stationPair && id === "walk" ? "rail" : id} />{comparisonLabel(id, stationPair)}</span>
          <b>{route ? `${minutesText(route.totalSeconds)}분` : unavailable}</b>
        </button>;
      })}
    </div>
  </section>;
}
