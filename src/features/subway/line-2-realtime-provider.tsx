import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { LINE_2_POSITION_PATH, type SubwayPositionResult } from "../../../shared/subway-position";
import { useTrainClockStore, useTrainTime } from "../night-pulse/train-clock";
import { createLine2Realtime } from "./line-2-realtime";
import { Line2FleetContext } from "./line-2-fleet-context";

const POLL_MS = 30_000;

export function Line2RealtimeProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const clock = useTrainClockStore();
  const mode = useSyncExternalStore(clock.subscribe, () => clock.getSnapshot().mode);
  const [realtime] = useState(() => createLine2Realtime(() => clock.getSnapshot().mode === "live"));
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!enabled || mode !== "live") return;
    let active = true;
    let timer: number;
    let request: AbortController | undefined;
    async function poll() {
      if (!active || document.hidden || request) return;
      request = new AbortController();
      try {
        const response = await fetch(`${LINE_2_POSITION_PATH}?line=${encodeURIComponent("2호선")}`, {
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(8_000)]),
        });
        if (!response.ok) throw new Error("실시간 위치 요청 실패");
        const result: SubwayPositionResult = await response.json();
        if (!active) return;
        if (result.status === "ok" && Array.isArray(result.trains)) {
          realtime.update(result.trains, clock.now());
          setAvailable(result.trains.length > 0);
        } else setAvailable(false);
      } catch {
        if (active) setAvailable(false);
      } finally {
        request = undefined;
        if (active) timer = window.setTimeout(poll, POLL_MS);
      }
    }
    function onVisibility() {
      window.clearTimeout(timer);
      if (!document.hidden) void poll();
    }
    document.addEventListener("visibilitychange", onVisibility);
    void poll();
    return () => {
      active = false;
      request?.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      setAvailable(false);
    };
  }, [clock, enabled, mode, realtime]);

  return (
    <Line2FleetContext.Provider value={realtime.getFleet}>
      {children}
      {enabled && <Freshness newest={mode === "live" && available ? realtime.newestObservation : undefined} />}
    </Line2FleetContext.Provider>
  );
}

function Freshness({ newest }: { newest?: (time: number) => number | null }) {
  const { time } = useTrainTime();
  const observed = newest?.(time);
  const age = observed == null ? null : Math.max(0, Math.floor((time - observed) / 1_000));
  return <span className="line2-freshness" aria-label="2호선 위치 데이터 신선도" data-live={age !== null}>
    2호선 {age === null ? "시간표" : `실시간 · ${age < 60 ? `${age}초` : `${Math.floor(age / 60)}분`} 전`}
  </span>;
}
