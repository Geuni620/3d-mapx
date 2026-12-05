import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../../app/seoul-daylight";
import { useTrainClockStore, useTrainTime } from "../../night-pulse/train-clock";
import { stationById } from "../capital-network";
import { useLine2Fleet } from "../line-2-fleet-context";
import { SUBWAY_LINE_COLORS, type SubwayLineNumber } from "../subway-constants";
import { trackPositionLabel } from "../track-position";
import { DepthReading } from "./depth-reading";
import { nearestTrain, trainFrame, trainInfo } from "./inspection-train";
import { stationDepth, trainDepth } from "./station-depth";
import { inspectionCamera, type Target } from "./xray-camera";
import { resolveXray, useXrayState, XrayContext, xrayEntry, type InspectionRequest } from "./xray-state";
import { xraySurface } from "./xray-surface";

interface Props {
  request: InspectionRequest | "url";
  stationId?: string;
  theme: MapTheme;
  close: () => void;
}

const TunnelTubes = lazy(() => import("./tunnel-tubes"));

function InspectionTubes({ theme, line }: { theme: MapTheme; line?: SubwayLineNumber }) {
  const { active } = useXrayState();
  return active ? <Suspense fallback={null}><TunnelTubes theme={theme} line={line}/></Suspense> : null;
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
    const target: Target = { center: station ? [station.longitude, station.latitude] : map.getCenter().toArray(),
      elevation: -(depth?.meters ?? 0), bearing: map.getBearing() };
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
  const [closeFollow,setCloseFollow] = useState(() => new URLSearchParams(location.search).get("close") === "1");
  const closeRef = useRef(closeFollow);
  closeRef.current = closeFollow;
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
      const pose = train && trainFrame(train, clock.now(), map.getCanvas().clientWidth, closeRef.current);
      if (train && !pose) { cancel(); return; }
      const transitioning = camera.update(pose || target, current.current, now, Boolean(train), closeRef.current ? "close" : undefined);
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
  useEffect(() => { wakeCamera.current?.(); }, [state.active]);

  const info = useMemo(() => train && trainInfo(train, clock.now()), [train, clock]);
  const display = info && train && frame && trainDepth(info.stops,
    Array.isArray(train) ? time : train.serviceClock?.toSchedule(time) ?? time, frame.position, info.depthAt);
  const depth = display ? display.depth : station ? stationDepth(station.id) : null;
  return <XrayContext.Provider value={state}>
    <InspectionTubes theme={theme} line={info?.line}/>
    <aside className="xray-card" data-xray={state.active} data-reason={state.reason ?? undefined} aria-label="지하 엑스레이">
      <header><b>{info && <i style={{ backgroundColor: SUBWAY_LINE_COLORS[info.line] }} />}
        {info ? info.line + "호선 · " + info.title : station ? station.lineLabel + " · " + station.name : "지하 엑스레이"}</b>
        <button type="button" aria-label="엑스레이 보기 닫기" onClick={close}>×</button></header>
      <DepthReading depth={depth} />
      {state.active && (info || (station && /^[1-8]$/.test(station.line))) && <small>터널 단면 · 앱 추정</small>}
      {display?.station && <p>{display.dwelling ? "정차" : "다음 역"} · {display.station}</p>}
      {!train && !session.manual && <p>이 시각에 추적할 운행 열차가 없습니다.</p>}
      {train && <button type="button" className="xray-close-follow" aria-pressed={closeFollow} onClick={() => {
        const url = new URL(location.href);
        if (closeFollow) url.searchParams.delete("close"); else url.searchParams.set("close","1");
        history.replaceState(history.state,"",url);
        setCloseFollow(!closeFollow);
      }}>근접 추적 {closeFollow ? "켜짐" : "꺼짐"}</button>}
      <footer><small>{train ? "추적 중 · " + (state.reason === "auto" ? "자동 전환" : trackPositionLabel[position ?? "unknown"]) : "수동 보기"}</small>
        <button type="button" aria-label="엑스레이" aria-pressed={state.active} onClick={() => setOverride(!state.active)}>엑스레이 {state.active ? "켜짐" : "꺼짐"}</button></footer>
    </aside>
  </XrayContext.Provider>;
}
