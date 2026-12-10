import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../../app/seoul-daylight";
import { TrainRouteStrip } from "../../../components/train-route-strip";
import { useTrainClockStore, useTrainTime } from "../../night-pulse/train-clock";
import { stationById } from "../capital-network";
import { useLine2Fleet } from "../line-2-fleet-context";
import { describeArrival } from "../line-2-presentation";
import { SUBWAY_LINE_COLORS, type SubwayLineNumber } from "../subway-constants";
import { trackPositionLabel } from "../track-position";
import { DepthReading } from "./depth-reading";
import { nearestTrain, trainFrame, trainInfo } from "./inspection-train";
import { stationDepth, trainDepth } from "./station-depth";
import { TrainElevationProfile } from "./train-elevation-profile";
import { formatDelayBadge, getTrainTelemetry, type DoorPhase, type MotionPhase } from "./train-telemetry";
import { inspectionCamera, type Target } from "./xray-camera";
import { resolveXray, useXrayState, XrayContext, xrayEntry, type InspectionRequest } from "./xray-state";
import { xraySurface } from "./xray-surface";

interface Props {
  request: InspectionRequest | "url";
  stationId?: string;
  theme: MapTheme;
  close: () => void;
}

type FollowViewMode = "side" | "close" | "cab";

const TunnelTubes = lazy(() => import("./tunnel-tubes"));

const motionLabels: Record<MotionPhase, string> = {
  accelerating: "가속",
  cruising: "정속",
  braking: "감속",
  dwelling: "정차",
};

const doorPhaseLabels: Record<DoorPhase, string> = {
  closed: "폐문",
  opening: "열림",
  open: "개방",
  closing: "닫힘",
};

const shortSideLabels = { left: "좌", right: "우" } as const;

const viewModeOptions: readonly { value: FollowViewMode; label: string }[] = [
  { value: "side", label: "측면" },
  { value: "close", label: "근접" },
  { value: "cab", label: "운전실" },
];

function initialFollowView(): FollowViewMode {
  const params = new URLSearchParams(location.search);
  if (params.get("cab") === "1") return "cab";
  if (params.get("close") === "1") return "close";
  return "side";
}

function InspectionTubes({ theme, line }: { theme: MapTheme; line?: SubwayLineNumber }) {
  const { active } = useXrayState();
  return active ? <Suspense fallback={null}><TunnelTubes theme={theme} line={line} /></Suspense> : null;
}

export default function XrayInspection({ request, stationId, theme, close }: Props) {
  const { current: ref } = useMap();
  const map = ref!.getMap();
  const clock = useTrainClockStore();
  const fleet = useLine2Fleet();
  const { time } = useTrainTime();
  const [session] = useState(() => {
    const entry = request === "url" ? xrayEntry(new URLSearchParams(location.search)) : request;
    // 전체 지도에서 여는 재현 링크는 공식 심도와 시간표가 함께 있는 산성역으로 시작한다.
    const station = stationById.get(stationId ?? "") ?? (map.getZoom() < 13 ? stationById.get("osm-node-6094326966") : undefined);
    const depth = station && stationDepth(station.id);
    const target: Target = {
      center: station ? [station.longitude, station.latitude] : map.getCenter().toArray(),
      elevation: -(depth?.meters ?? 0),
      bearing: map.getBearing(),
    };
    const train = entry && "train" in entry ? entry.train :
      entry?.mode === "nearby" && station ? nearestTrain(station, clock.now(), fleet) : null;
    return { station, target, train, manual: entry && "mode" in entry && entry.mode === "manual" };
  });
  const { train, station, target } = session;
  const frame = train && trainFrame(train, time);
  const position = frame?.position;
  const [override, setOverride] = useState<boolean | null>(session.manual ? true : null);
  const [lastPosition, setLastPosition] = useState(position);
  if (position !== lastPosition) {
    setLastPosition(position);
    setOverride(null);
  }
  const [viewMode, setViewMode] = useState<FollowViewMode>(initialFollowView);
  const [stopsOpen, setStopsOpen] = useState(false);
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const state = resolveXray(position, override);
  const current = useRef(state.active);
  const finish = useRef(close);
  const wakeCamera = useRef<(() => void) | null>(null);
  useLayoutEffect(() => { current.current = state.active; finish.current = close; }, [state.active, close]);

  const surface = useRef<ReturnType<typeof xraySurface> | null>(null);
  useEffect(() => {
    const view = xraySurface(map, theme);
    surface.current = view;
    view.set(current.current);
    return () => { view.dispose(); surface.current = null; };
  }, [map, theme]);
  useEffect(() => { surface.current?.set(state.active); }, [state.active]);

  useEffect(() => {
    const camera = inspectionCamera(map);
    let raf = 0, previousFrame = -Infinity;
    const cancel = () => finish.current();
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") cancel(); };
    const gesture = (e: { originalEvent?: unknown }) => { if (e.originalEvent) cancel(); };
    function tick() {
      const now = performance.now();
      // 차량 레이어와 같은 24fps에서 추적하고, 정차한 좌표에는 카메라 이벤트를 보내지 않는다.
      if (now - previousFrame + .5 < 1000 / 24) { raf = requestAnimationFrame(tick); return; }
      previousFrame = now;
      const mode = viewModeRef.current;
      const pose = train && trainFrame(train, clock.now(), map.getCanvas().clientWidth, mode === "close");
      if (train && !pose) { cancel(); return; }
      const framing = mode === "side" ? undefined : mode;
      const transitioning = camera.update(pose || target, current.current, now, Boolean(train), framing);
      if (!train && session.manual && !current.current && !transitioning) { cancel(); return; }
      if (train || transitioning) raf = requestAnimationFrame(tick);
    }
    const wake = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
    wake();
    wakeCamera.current = wake;
    map.on("dragstart", gesture);
    map.on("zoomstart", gesture);
    map.on("rotatestart", gesture);
    window.addEventListener("keydown", escape);
    return () => {
      cancelAnimationFrame(raf);
      map.off("dragstart", gesture);
      map.off("zoomstart", gesture);
      map.off("rotatestart", gesture);
      window.removeEventListener("keydown", escape);
      wakeCamera.current = null;
      camera.release();
    };
  }, [map, clock, target, train, session.manual]);
  useEffect(() => { wakeCamera.current?.(); }, [state.active, viewMode]);

  function changeViewMode(next: FollowViewMode) {
    const url = new URL(location.href);
    url.searchParams.delete("close");
    url.searchParams.delete("cab");
    if (next === "close") url.searchParams.set("close", "1");
    else if (next === "cab") url.searchParams.set("cab", "1");
    history.replaceState(history.state, "", url);
    setViewMode(next);
  }

  const info = useMemo(() => train && trainInfo(train, clock.now()), [train, clock]);
  const serviceClock = train && !Array.isArray(train) ? train.serviceClock : undefined;
  const scheduledTime = serviceClock?.toSchedule(time) ?? time;
  const display = info && train && frame && trainDepth(info.stops, scheduledTime, frame.position, info.depthAt);
  const depth = display ? display.depth : station ? stationDepth(station.id) : null;
  const telemetry = info && train
    ? getTrainTelemetry(train, time, info.line, info.stops, info.coordinateAt ?? (() => null))
    : null;
  const liveDelayBadge = telemetry && telemetry.delaySeconds !== null ? formatDelayBadge(telemetry.delaySeconds) : null;
  const lineColor = info ? SUBWAY_LINE_COLORS[info.line] : undefined;
  const cardStyle = lineColor ? ({ "--train-color": lineColor } as CSSProperties) : undefined;

  const depthValue = depth?.meters != null
    ? `-${depth.meters}`
    : telemetry && telemetry.altitudeMeters < -1
      ? `-${Math.abs(Math.round(telemetry.altitudeMeters))}`
      : telemetry && telemetry.altitudeMeters > 1.5
        ? `+${Math.round(telemetry.altitudeMeters)}`
        : "0";
  const depthSub = depth?.meters != null
    ? `지하 · ${depth.estimated ? "보간" : "공식"}`
    : telemetry
      ? (telemetry.altitudeMeters < -1 ? "지하 · 추정" : telemetry.altitudeMeters > 1.5 ? "고가 · 추정" : trackPositionLabel[telemetry.trackPosition])
      : "";

  const doorSideShort = telemetry?.doorSide ? shortSideLabels[telemetry.doorSide] : null;
  const doorSub = telemetry
    ? telemetry.departureCountdownSeconds !== null
      ? `출발 ${telemetry.departureCountdownSeconds}초`
      : telemetry.nextDoorSide
        ? `다음 ${shortSideLabels[telemetry.nextDoorSide]}쪽`
        : "주행"
    : "";

  const nextStop = info?.stops.find(stop => stop.arrivalMs !== null && stop.arrivalMs > scheduledTime);
  const nextEta = nextStop?.arrivalMs != null
    ? describeArrival(serviceClock?.toWallTime(nextStop.arrivalMs) ?? nextStop.arrivalMs, time)
    : null;

  return <XrayContext.Provider value={state}>
    <InspectionTubes theme={theme} line={info?.line} />
    <aside
      className={train ? "xray-card xray-hud" : "xray-card"}
      style={cardStyle}
      data-xray={state.active}
      data-reason={state.reason ?? undefined}
      aria-label={train ? "열차 추적 텔레메트리" : "지하 엑스레이"}
    >
      <header>
        <div className="xray-header-row">
          <b>
            {lineColor && <i style={{ backgroundColor: lineColor }} />}
            {info ? `${info.line}호선 · ${info.title}` : station ? `${station.lineLabel} · ${station.name}` : "지하 엑스레이"}
          </b>
          {liveDelayBadge && (
            <span className="xray-delay-badge" data-tone={liveDelayBadge.tone}>
              {liveDelayBadge.label}
            </span>
          )}
        </div>
        <button type="button" aria-label="엑스레이 보기 닫기" onClick={close}>×</button>
      </header>

      {telemetry && info ? (
        <>
          <div className="xray-metrics">
            <div className="xray-metric">
              <strong className="xray-metric-value">
                {telemetry.speedKmh}<small> km/h</small>
              </strong>
              <span className="xray-metric-sub" data-motion={telemetry.motion}>
                {motionLabels[telemetry.motion]}
              </span>
            </div>

            <div className="xray-metric">
              <strong className="xray-metric-value">
                {depthValue}<small>m</small>
              </strong>
              <span className="xray-metric-sub">{depthSub}</span>
            </div>

            <div className="xray-metric">
              <strong className="xray-door-value">
                <i
                  className="xray-door-led"
                  data-phase={telemetry.doorPhase}
                  style={{ opacity: telemetry.doorPhase === "closed" ? 0.35 : Math.max(0.35, telemetry.doorLight) }}
                  aria-hidden="true"
                />
                {doorPhaseLabels[telemetry.doorPhase]}
                {doorSideShort ? `·${doorSideShort}` : ""}
              </strong>
              <span className="xray-metric-sub">{doorSub}</span>
            </div>
          </div>

          <TrainElevationProfile
            lineColor={SUBWAY_LINE_COLORS[info.line]}
            samples={telemetry.elevationProfile}
            stops={telemetry.profileStops}
            spanMeters={telemetry.elevationRangeMeters}
            currentAltitudeMeters={telemetry.altitudeMeters}
          />

          {info.stops.length > 0 && (
            <div className="xray-next-section">
              <button
                type="button"
                className="xray-next-bar"
                aria-expanded={stopsOpen}
                onClick={() => setStopsOpen(!stopsOpen)}
              >
                <span className="xray-next-main">
                  <small>{nextStop ? "다음" : "종착"}</small>
                  <strong>{nextStop?.station ?? info.stops.at(-1)?.station}</strong>
                  {nextEta && <em className="xray-next-eta">{nextEta}</em>}
                </span>
                <span className="xray-next-toggle">
                  정차역 {info.stops.length} {stopsOpen ? "▴" : "▾"}
                </span>
              </button>
              {stopsOpen && (
                <div className="xray-route-wrap">
                  <TrainRouteStrip stops={info.stops} time={time} clock={serviceClock} />
                </div>
              )}
            </div>
          )}

          <div className="xray-controls">
            <div className="xray-view-modes" role="group" aria-label="추적 카메라 시점">
              {viewModeOptions.map(option => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={viewMode === option.value}
                  onClick={() => changeViewMode(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="xray-toggle-btn"
              aria-label="엑스레이"
              aria-pressed={state.active}
              onClick={() => setOverride(!state.active)}
            >
              X-ray
            </button>
          </div>
        </>
      ) : (
        <>
          <DepthReading depth={depth} />
          {state.active && (info || (station && /^[1-8]$/.test(station.line))) && <small>터널 단면 · 앱 추정</small>}
          {display?.station && <p>{display.dwelling ? "정차" : "다음 역"} · {display.station}</p>}
          {!train && !session.manual && <p>이 시각에 추적할 운행 열차가 없습니다.</p>}
          <footer>
            <small>{train ? "추적 중 · " + (state.reason === "auto" ? "자동 전환" : trackPositionLabel[position ?? "unknown"]) : "수동 보기"}</small>
            <button type="button" aria-label="엑스레이" aria-pressed={state.active} onClick={() => setOverride(!state.active)}>엑스레이 {state.active ? "켜짐" : "꺼짐"}</button>
          </footer>
        </>
      )}
    </aside>
  </XrayContext.Provider>;
}
