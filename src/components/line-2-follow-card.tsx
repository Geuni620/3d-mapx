import { TrainRouteStrip } from "./train-route-strip";
import { trackPositionLabel } from "../features/subway/track-position";
import type { ScheduledTrain } from "../features/subway/line-2-timetable";
import { describeLine2Motion, line2DirectionName, line2Headsign } from "../features/subway/line-2-presentation";
import "./line-2-follow-card.css";

export function Line2FollowCard({ train, time, following, onToggle }: {
  train: ScheduledTrain;
  time: number;
  following: boolean;
  onToggle: () => void;
}) {
  const inferred = train.inferredNumber?.(time);
  const position = train.sampler.trackPositionAt?.(train.getMotion(time).frontDistanceMeters) ?? "unknown";
  return (
    <section className="line2-detail-card line2-follow-card" aria-label="2호선 열차 추적">
      <header className="line2-detail-header">
        <span className="line2-detail-chip" aria-hidden="true">2</span>
        <div>
          <h2>{line2DirectionName(train)} {train.number}</h2>
          <p>{train.origin} 출발 · {line2Headsign(train)}{inferred && ` · 관측 ${inferred} 추정`}</p>
        </div>
        <button type="button" className="line2-follow-switch" aria-pressed={following}
          aria-label="자동 추적" onClick={onToggle}>{following ? "추적 중" : "추적 시작"}</button>
      </header>
      <p className="line2-follow-motion">{describeLine2Motion(train, time)} · {trackPositionLabel[position]}</p>
      <TrainRouteStrip key={train.id} stops={train.scheduledStops} time={time} clock={train.serviceClock} />
      <footer className="line2-detail-note"><kbd>ESC</kbd> 추적 해제 · 열차 위치 기준 예상 시각</footer>
    </section>
  );
}
