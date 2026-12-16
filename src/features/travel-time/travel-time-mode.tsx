import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapLayerMouseEvent } from "maplibre-gl";
import type { MapTheme } from "../../app/seoul-daylight";
import { BASE_GRAPH, FUTURE_LINES } from "./travel-time-data";
import { REGIONAL_LINES, REGIONAL_TIMINGS } from "./travel-regional";
import { endpointCoordinate, TIMELINE_PRESET, routeBounds, travelFitPadding, unionBounds } from "./travel-time-format";
import { TravelTimeLayers } from "./travel-time-layers";
import { buildTravelNetwork, TIME_BANDS, type TimeBand, type TravelNetwork } from "./travel-network";
import { TravelTimePanel, type YearResult } from "./travel-time-panel";
import { compareAccessModes, type TravelEndpoint } from "./travel-route";
import { readTravelUrl, writeTravelUrl } from "./travel-url";
import { defaultMode, modeApplies } from "./travel-mode-display";
import { TRAVEL_YEARS } from "./travel-years";
import { getBusNetwork, loadBusNetwork, loadBusShapes } from "./load-bus-network";
import BusVehicles from "./bus-vehicles";
import { useYearTimeline } from "./year-timeline";
import { journeyParts, resolvedParts } from "./journey-paths";
import { nearbyComplexes } from "./travel-access";
import { streetKey, type StreetPaths, type StreetRequest } from "./street-data";
import "./travel-time.css";

const STATION_PICK_RADIUS_PX = 18;

export default function TravelTimeMode({ theme, settingsOpen, onClose }: { theme: MapTheme; settingsOpen: boolean; onClose: () => void }) {
  const { current: mapRef } = useMap();
  const [initial] = useState(() => readTravelUrl(location.search));
  const [autoplay] = useState(() => new URLSearchParams(location.search).get("timeline") === "play");
  const [band, setBand] = useState<TimeBand>(initial.band ?? TIME_BANDS[0]);
  const [selectedMode, setMode] = useState(initial.mode);
  const [od, setOd] = useState(() => autoplay && !initial.origin && !initial.destination ? {
    origin: {kind:"station" as const,complex:TIMELINE_PRESET.origin},
    destination: {kind:"station" as const,complex:TIMELINE_PRESET.destination},
  } : { origin: initial.origin, destination: initial.destination });
  const [streets,setStreets] = useState<StreetPaths>({});
  const worker = useRef<Worker | null>(null);
  const requested = useRef(new Set<string>());
  useEffect(() => () => { worker.current?.terminate(); worker.current=null; requested.current.clear(); }, []);
  const [showReference, setShowReference] = useState(false);
  const [busStatus, setBusStatus] = useState<"loading" | "ready" | "shaped" | "error">(() => getBusNetwork() ? "ready" : "loading");
  const timeline = useYearTimeline(initial.year ?? 2026, autoplay, busStatus !== "loading");
  const year = timeline.year;
  const networkStatus = busStatus === "shaped" ? "ready" : busStatus;
  useEffect(() => {
    let active = true;
    if (busStatus === "loading") {
      loadBusNetwork().then(() => { if (active) setBusStatus("ready"); },
        () => { if (active) setBusStatus("error"); });
    } else if (busStatus === "ready") {
      loadBusShapes().then(applied => { if (active && applied) setBusStatus("shaped"); });
    }
    return () => { active = false; };
  }, [busStatus]);

  // 수단·연도를 전환할 때는 같은 출발·도착의 탐색 결과를 재사용한다.
  const networks = useMemo(
    () => TRAVEL_YEARS.map(value => buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, value, band, REGIONAL_LINES, REGIONAL_TIMINGS)),
    [band],
  );
  // 경로 탐색 비용이 커서 출발·도착·도로 자료가 바뀔 때만 다시 계산한다.
  const comparisons = useMemo(() => networks.map(network => {
    const { origin, destination } = od;
    return origin && destination && busStatus !== "loading" ? compareAccessModes(network, origin, destination, getBusNetwork(), streets) : [];
  }), [networks, od, busStatus, streets]);
  // 출발·도착 종류상 해당 없는 수단은 결과에서 빼고, 명시적인 선택도 해당될 때만 따른다.
  const explicitMode = selectedMode && modeApplies(selectedMode, od.origin, od.destination) ? selectedMode : null;
  const mode = explicitMode ?? defaultMode(od.origin, od.destination);
  const results: YearResult[] = networks.map((network, i) => ({
    year: network.year, network, choices: comparisons[i].filter(choice => modeApplies(choice.mode, od.origin, od.destination)),
    route: comparisons[i].find(choice => choice.mode === mode)?.route ?? null,
  }));
  const current = results.find(result => result.year === year)!;
  // 도로 형상 요청 effect와 경로 맞춤 effect가 이 참조에 의존한다.
  const parts = useMemo(()=>journeyParts(current.route,current.network,theme),[current.route,current.network,theme]);
  useEffect(()=>{
    if (!od.origin || !od.destination || !current.route) return;
    const batch: StreetRequest[]=[];
    function add(request:StreetRequest) {
      if (requested.current.has(request.key)) return;
      requested.current.add(request.key);
      batch.push(request);
    }
    for (const part of parts) if(part.street) add(part.street);
    // 도보로 갈 수 있는 후보 역도 같은 도로망으로 비교해야 승차역을 고를 수 있다.
    for (const network of networks) for (const endpoint of [od.origin,od.destination]) {
      if (endpoint.kind!=="point") continue;
      for (const {complex} of nearbyComplexes(network,endpoint.coordinate)) {
        const [from,to]=endpoint===od.origin ? [endpoint.coordinate,complex.coordinate] : [complex.coordinate,endpoint.coordinate];
        add({mode:"walk",from,to,key:streetKey("walk",from,to)});
      }
    }
    if (!batch.length) return;
    const unavailable = (keys:Iterable<string>)=>setStreets(old=>{
      const next={...old};
      for(const key of keys) if (!(key in next)) next[key]=null;
      return next;
    });
    if (typeof Worker === "undefined") { unavailable(batch.map(r=>r.key)); return; }
    worker.current ??= new Worker(new URL("./street-worker.ts",import.meta.url),{type:"module"});
    worker.current.onerror=()=>{unavailable(requested.current);worker.current?.terminate();worker.current=null;};
    worker.current.onmessage=(event:MessageEvent<StreetPaths>)=>setStreets(old=>({...old,...event.data}));
    worker.current.postMessage(batch);
  },[od,networks,current.route,parts]);
  const missingStreets = parts.filter(p=>p.street && !(p.street.key in streets)).length;
  const failedStreets = parts.filter(p=>p.street && streets[p.street.key]===null).length;

  useEffect(() => {
    const url = new URL(writeTravelUrl(location.href, { active: true, ...od, year, band, mode: explicitMode }));
    if (timeline.auto.current || timeline.playing) url.searchParams.set("timeline", "play");
    else url.searchParams.delete("timeline");
    history.replaceState(history.state, "", url);
  }, [od, year, band, explicitMode, timeline.playing, timeline.auto]);
  useEffect(() => () => {
    history.replaceState(history.state, "", writeTravelUrl(location.href, {
      active: false, origin: null, destination: null, year: TRAVEL_YEARS[0], band: TIME_BANDS[0],
    }));
  }, []);

  // 지도 클릭 핸들러는 한 번만 붙이고, 그 해 역 목록은 ref로 읽는다.
  const networkRef = useRef<TravelNetwork>(current.network);
  useEffect(() => { networkRef.current = current.network; }, [current.network]);
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || settingsOpen) return;
    const onClick = (event: MapLayerMouseEvent) => {
      if ((event.originalEvent.target as HTMLElement | null)?.closest?.(".travel-panel")) return;
      let picked: string | null = null;
      let best = STATION_PICK_RADIUS_PX;
      for (const complex of networkRef.current.complexes.values()) {
        const point = map.project(complex.coordinate);
        const distance = Math.hypot(point.x - event.point.x, point.y - event.point.y);
        if (distance < best) { best = distance; picked = complex.id; }
      }
      const endpoint: TravelEndpoint = picked
        ? { kind: "station", complex: picked }
        : { kind: "point", coordinate: [event.lngLat.lng, event.lngLat.lat] };
      // 선택 경로 위 차량의 클릭이 소비되면 출발·도착은 그대로 둔다.
      queueMicrotask(() => {
        if (event.defaultPrevented) return;
        setMode(null);
        setOd(previous => previous.origin && !previous.destination
          ? { origin: previous.origin, destination: endpoint }
          : { origin: endpoint, destination: null });
      });
    };
    map.on("click", onClick);
    return () => {
      map.off("click", onClick);
    };
  }, [mapRef, settingsOpen]);

  // 연도별 경로를 같은 범위에서 비교한다. 패널이 보이면 패널이 차지하는 실제 공간을 비우고,
  // 패널이 아직 없거나 숨겨져 있어도 경로 맞춤은 건너뛰지 않는다(공유 링크 첫 화면).
  // 형상만 늦게 도착하면 사용자가 이동한 카메라는 유지한다.
  const getRouteBounds = useEffectEvent(() => {
    const latest = networks.at(-1)!;
    const extra = [endpointCoordinate(od.origin, latest), endpointCoordinate(od.destination, latest)].filter(Boolean) as [number, number][];
    for (const part of resolvedParts(parts,streets)) for (const point of part.path) extra.push(point);
    return unionBounds(results.map(result => routeBounds(result.route, extra)));
  });
  const lastLayoutRef = useRef("");
  const fitUpdatedRoute = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !od.origin || !od.destination) return;
    const container = map.getContainer();
    const panel = container.querySelector<HTMLElement>(".travel-panel");
    let userMoved = false;
    const manualMove = (event: {originalEvent?: unknown}) => { if (event.originalEvent) userMoved = true; };
    const fit = (animate = true) => {
      const bounds = getRouteBounds();
      if (!bounds) return;
      const shown = panel?.getClientRects().length ? panel : null;
      const padding = travelFitPadding(container.clientWidth, shown && { width: shown.offsetWidth, height: shown.offsetHeight });
      const layout = [container.clientWidth, container.clientHeight, padding.bottom, padding.right, ...bounds.flat()].join(",");
      if (layout === lastLayoutRef.current) return;
      const isInitial = lastLayoutRef.current === "";
      lastLayoutRef.current = layout;
      const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
      // 역 상세에서 넘어오면 카메라 기준 고도가 남아 있어 경로가 화면 밖으로 밀린다.
      if (map.getCenterElevation()) map.jumpTo({ elevation: 0 });
      map.fitBounds(bounds, {
        padding,
        maxZoom: 14,
        bearing: 0,
        pitch: 0,
        duration: !animate || reduced || isInitial ? 0 : 480,
        easing: t => 1 - (1 - t) ** 3,
      });
    };
    fit(true);
    fitUpdatedRoute.current = () => { if (!userMoved) fit(true); };
    map.on("movestart", manualMove);
    const observer = new ResizeObserver(() => fit(true));
    observer.observe(container);
    if (panel) observer.observe(panel);
    return () => { observer.disconnect(); map.off("movestart", manualMove); fitUpdatedRoute.current=undefined; };
  }, [mapRef, od, band, mode, networkStatus]);
  useEffect(() => { fitUpdatedRoute.current?.(); }, [parts, streets]);

  // BusVehicles의 렌더러 effect가 이 참조에 의존한다.
  const rides = useMemo(() => current.route?.legs.flatMap(leg => leg.kind === "access" && leg.mode === "bus" ? leg.bus : []) ?? [], [current.route]);
  const picking = !od.origin ? "origin" : !od.destination ? "destination" : null;

  return <>
    {rides.length > 0 && <BusVehicles theme={theme} rides={rides} band={band}/>}
    <TravelTimeLayers lines={FUTURE_LINES.lines} year={year} reveal={timeline.reveal} endReveal={timeline.clearReveal} showReference={showReference}
      route={current.route} network={current.network} theme={theme} origin={od.origin} destination={od.destination} parts={parts} streets={streets} />
    <TravelTimePanel
      streetStatus={missingStreets ? "보행로와 도로 경로를 찾는 중…" : failedStreets ? "일부 구간의 도로 경로를 확인할 수 없습니다. 해당 시간은 거리 기반 추정입니다." : undefined}
      onChoose={endpoint=>{setMode(null);setOd(previous=>previous.origin && !previous.destination ?
        {origin:previous.origin,destination:endpoint}:{origin:endpoint,destination:null});}}
      busStatus={networkStatus} onRetryBus={() => setBusStatus("loading")}
      results={results}
      mode={mode}
      onMode={setMode}
      showReference={showReference}
      onShowReference={setShowReference}
      year={year}
      onYear={timeline.select} playing={timeline.playing} onPlay={() => {
        if (!timeline.playing && !od.origin && !od.destination) {
          setOd({origin:{kind:"station",complex:TIMELINE_PRESET.origin}, destination:{kind:"station",complex:TIMELINE_PRESET.destination}});
        }
        timeline.toggle();
      }}
      band={band}
      onBand={setBand}
      origin={od.origin}
      destination={od.destination}
      picking={picking}
      onPreset={(origin, destination) => {
        setMode(null);
        setOd({ origin: { kind: "station", complex: origin }, destination: { kind: "station", complex: destination } });
      }}
      onSwap={() => setOd(previous => ({ origin: previous.destination, destination: previous.origin }))}
      onReset={() => { setMode(null); setOd({ origin: null, destination: null }); }}
      onClose={onClose}
    />
  </>;
}
