import { useState } from "react";
import type { ScheduledStop, ScheduledTrain } from "../features/subway/line-2-timetable";
import { formatSeoulClock } from "../features/night-pulse/train-clock";
import { describeArrival } from "../features/subway/line-2-presentation";
import "./train-route-strip.css";

export function TrainRouteStrip({ stops, time, clock }: {
  stops: readonly ScheduledStop[]; time: number; clock?: ScheduledTrain["serviceClock"];
}) {
  const [expanded, setExpanded] = useState(false);
  const scheduled = clock?.toSchedule(time) ?? time;
  const upcoming = stops.findIndex(stop => stop.arrivalMs !== null && stop.arrivalMs > scheduled);
  const next = upcoming < 0 ? stops.length : upcoming;
  const last = Math.max(0, next - 1);
  const dwelling = scheduled >= (stops[last]?.arrivalMs ?? -Infinity) && scheduled < (stops[last]?.departureMs ?? Infinity);
  const first = expanded ? 0 : Math.min(last, Math.max(0, stops.length - 4));
  const visible = expanded ? stops : stops.slice(first, first + 4);
  return <div className="train-route">
    <div className="train-route-heading">
      <h3>정차역</h3>
      {stops.length > 4 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "현재 구간" : `전체 ${stops.length}역`} <span aria-hidden="true">{expanded ? "−" : "+"}</span>
      </button>}
    </div>
    <ul className="train-route-stops">
      {visible.map((stop, i) => {
        const index = first + i;
        const current = index === last && dwelling;
        const timestamp = stop.arrivalMs ?? stop.departureMs!;
        const estimated = clock?.toWallTime(timestamp) ?? timestamp;
        return <li key={index} data-state={current ? "current" : index < next ? "past" : index === next ? "next" : "future"}>
          <i aria-hidden="true" />
          <span>{stop.station}</span>
          <small>{current ? "정차 중" : index === next ? `다음 · ${describeArrival(estimated, time)}` : formatSeoulClock(estimated)}</small>
        </li>;
      })}
    </ul>
  </div>;
}
