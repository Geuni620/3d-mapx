import type { AccessComparison } from "./travel-route";
import { comparisonLabel, type ComparisonMode } from "./travel-mode-display";
import { TravelModeIcon } from "./travel-mode-icon";
import { minutesText } from "./travel-time-format";

export function TravelModeComparison({ choices, mode, stationPair, onMode }: {
  choices: AccessComparison[];
  stationPair: boolean;
  mode: ComparisonMode;
  onMode: (mode: ComparisonMode) => void;
}) {
  return <section className="travel-comparison" aria-label="수단별 총시간">
    <h3>수단별 총시간</h3>
    <div className="travel-mode-options">
      {choices.map(({ mode: id, route }) => {
        return <button key={id} type="button" data-mode={id} aria-pressed={mode === id}
          disabled={!route} onClick={() => onMode(id)}>
          <span><TravelModeIcon mode={stationPair && id === "walk" ? "rail" : id} />{comparisonLabel(id, stationPair)}</span>
          <b>{route ? `${minutesText(route.totalSeconds)}분` : "이용 불가"}</b>
        </button>;
      })}
    </div>
  </section>;
}
