import { COMPARISON_MODES, MODE_LABELS, type ComparisonMode, type ModeComparison } from "./travel-access";
import { TravelModeIcon } from "./travel-mode-icon";
import { minutesText } from "./travel-time-format";

export function TravelModeComparison({ choices, mode, onMode }: {
  choices: ModeComparison[];
  mode: ComparisonMode;
  onMode: (mode: ComparisonMode) => void;
}) {
  return <section className="travel-comparison" aria-label="수단별 총시간">
    <h3>수단별 총시간</h3>
    <div className="travel-mode-options">
      {COMPARISON_MODES.map(id => {
        const choice = choices.find(item => item.mode === id);
        return <button key={id} type="button" data-mode={id} aria-pressed={mode === id}
          disabled={!choice?.route} onClick={() => onMode(id)}>
          <span><TravelModeIcon mode={id} />{MODE_LABELS[id]}</span>
          <b>{choice?.route ? `${minutesText(choice.route.totalSeconds)}분` : choice ? "이용 불가" : "미연결"}</b>
        </button>;
      })}
    </div>
  </section>;
}
