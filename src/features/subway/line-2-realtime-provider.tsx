import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { LINE_2_POSITION_PATH, type SubwayPositionResult } from "../../../shared/subway-position";
import { useTrainClockStore, useTrainTime } from "../../app/train-clock";
import { createLine2Realtime, line2Freshness } from "./line-2-realtime";
import { Line2FleetContext } from "./line-2-fleet-context";

const POLL_MS = 30_000;

export function Line2RealtimeProvider({ enabled, children, showStatus=true }: { enabled: boolean; children: ReactNode;showStatus?:boolean }) {
  const clock = useTrainClockStore();
  const mode = useSyncExternalStore(clock.subscribe, () => clock.getSnapshot().mode);
  const [realtime] = useState(() => createLine2Realtime(() => clock.getSnapshot().mode === "live"));
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!enabled || mode !== "live") return;
    let active = true;
    let unconfigured = false;
    let timer: number;
    let request: AbortController | undefined;
    async function poll() {
      if (!active || unconfigured || document.hidden || request) return;
      request = new AbortController();
      try {
        const response = await fetch(`${LINE_2_POSITION_PATH}?line=${encodeURIComponent("2호선")}`, {
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(8_000)]),
        });
        if (!response.ok) throw new Error("실시간 위치 요청 실패");
        const result: SubwayPositionResult = await response.json();
        if (!active) return;
        if (result.status === "ok" && Array.isArray(result.trains)) {
          setAvailable(realtime.update(result.trains, clock.now()) > 0);
        } else {
          // 서버에 인증키가 없으면 시간표 폴백 상태가 바뀌지 않으므로 반복 조회를 멈춘다.
          if (result.status === "unavailable" && result.reason === "unconfigured") {
            unconfigured = true;
          }
          setAvailable(false);
        }
      } catch {
        if (active) setAvailable(false);
      } finally {
        request = undefined;
        if (active && !unconfigured) timer = window.setTimeout(poll, POLL_MS);
      }
    }
    function onVisibility() {
      window.clearTimeout(timer);
      if (!document.hidden && !unconfigured) void poll();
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
      {enabled && showStatus && <Freshness realtime={realtime} available={available && mode === "live"} />}
    </Line2FleetContext.Provider>
  );
}

function Freshness({ realtime, available }: { realtime: ReturnType<typeof createLine2Realtime>; available: boolean }) {
  const { time } = useTrainTime();
  const status = realtime.status(time);
  return <span className="line2-freshness" aria-label="2호선 위치 데이터 신선도"
    title="실시간 보정 편성 수 / 지도에 표시한 본선 편성 수" data-live={available && status.matched > 0}>
    2호선 {line2Freshness(status, time, available)}
  </span>;
}
