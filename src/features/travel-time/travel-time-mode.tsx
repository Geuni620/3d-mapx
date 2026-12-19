import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapLayerMouseEvent } from "maplibre-gl";
import type { MapTheme } from "../../app/seoul-daylight";
import { BASE_GRAPH, FUTURE_LINES } from "./travel-time-data";
import { REGIONAL_LINES, REGIONAL_TIMINGS } from "./travel-regional";
import { endpointCoordinate, endpointLabel, minutesText, TIMELINE_PRESET, routeBounds, travelFitPadding, unionBounds, yearSwitchSummary } from "./travel-time-format";
import { TravelTimeLayers, type CandidateMapPin } from "./travel-time-layers";
import { buildTravelNetwork, TIME_BANDS, type TimeBand, type TravelNetwork } from "./travel-network";
import { TravelTimePanel, type TravelTab, type YearResult } from "./travel-time-panel";
import { compareAccessModes, type TravelEndpoint } from "./travel-route";
import { readTravelUrl, writeTravelUrl } from "./travel-url";
import { defaultMode, modeApplies } from "./travel-mode-display";
import { TRAVEL_YEARS, type TravelYear } from "./travel-years";
import { getBusNetwork, loadBusNetwork, loadBusShapes } from "./load-bus-network";
import { useYearTimeline } from "./year-timeline";
import { journeyParts, legFocusTarget, resolvedParts } from "./journey-paths";
import { nearbyComplexes } from "./travel-access";
import { streetKey, type StreetPaths, type StreetRequest } from "./street-data";
import { COMPARE_PRESET_SETS, evaluateCandidates } from "./travel-compare";
import {
  addCandidate,
  clearRecentTrips,
  endpointKey,
  loadCandidates,
  loadRecentTrips,
  removeCandidate,
  replaceCandidates,
  saveRecentTrip,
  tripKey,
  type SavedTrip,
} from "./travel-storage";
import "./travel-time.css";

const BusVehicles = lazy(() => import("./bus-vehicles"));
const STATION_PICK_RADIUS_PX = 18;
const networkCache = new Map<string, TravelNetwork[]>();

function getTravelNetworks(band: TimeBand): TravelNetwork[] {
  const cached = networkCache.get(band.id);
  if (cached) return cached;
  const built = TRAVEL_YEARS.map(value => buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, value, band, REGIONAL_LINES, REGIONAL_TIMINGS));
  networkCache.set(band.id, built);
  return built;
}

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
  const [tab, setTab] = useState<TravelTab>("route");
  const [selectedLegIndex, setSelectedLegIndex] = useState<number | null>(null);
  const selectedLegRef = useRef<number | null>(null);
  selectedLegRef.current = selectedLegIndex;
  const noticeIdRef = useRef(0);
  const [yearNotice, setYearNotice] = useState<{ id: number; year: TravelYear; detail: string } | null>(null);
  const [recents, setRecents] = useState<SavedTrip[]>(() => loadRecentTrips());
  const [candidates, setCandidates] = useState<SavedTrip[]>(() => loadCandidates());
  const lastSavedRecentRef = useRef("");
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

  // 수단·연도를 전환할 때는 같은 출발·도착의 탐색 결과를 재사용하고 시간대별 구축망은 캐시한다.
  const networks = useMemo(() => getTravelNetworks(band), [band]);
  // 경로 탐색 비용이 커서 출발·도착·도로 자료가 바뀔 때만 다시 계산하며 버스망 대기 중에도 철도·자차를 즉시 계산한다.
  const comparisons = useMemo(() => networks.map(network => {
    const { origin, destination } = od;
    return origin && destination ? compareAccessModes(network, origin, destination, busStatus === "loading" ? undefined : getBusNetwork(), streets) : [];
  }), [networks, od, busStatus, streets]);
  // 출발·도착 종류상 해당 없는 수단은 결과에서 빼고, 명시적인 선택도 해당될 때만 따른다.
  const explicitMode = selectedMode && modeApplies(selectedMode, od.origin, od.destination) ? selectedMode : null;
  const mode = explicitMode ?? defaultMode(od.origin, od.destination);
  const results: YearResult[] = networks.map((network, i) => ({
    year: network.year, network, choices: comparisons[i].filter(choice => modeApplies(choice.mode, od.origin, od.destination)),
    route: comparisons[i].find(choice => choice.mode === mode)?.route ?? null,
  }));
  const current = results.find(result => result.year === year)!;
  const labelNetwork = networks.at(-1)!;
  const hasAnyRoute = results.some(result => result.route !== null);
  useEffect(() => {
    if (!od.origin || !od.destination || busStatus === "loading" || !hasAnyRoute) {
      if (!od.origin || !od.destination) lastSavedRecentRef.current = "";
      return;
    }
    const key = tripKey(od.origin, od.destination);
    if (lastSavedRecentRef.current === key) return;
    lastSavedRecentRef.current = key;
    const originLabel = endpointLabel(od.origin, labelNetwork) ?? "출발지";
    const destinationLabel = endpointLabel(od.destination, labelNetwork) ?? "도착지";
    setRecents(saveRecentTrip({ origin: od.origin, destination: od.destination, originLabel, destinationLabel }));
  }, [od, busStatus, hasAnyRoute, labelNetwork]);
  // 후보 비교 탭이 열렸을 때만 최대 4개 후보 × 4개 연도의 다익스트라 탐색을 실행한다.
  const candidateRows = useMemo(
    () => tab === "compare" ? evaluateCandidates(candidates, networks, year, busStatus === "loading" ? undefined : getBusNetwork(), streets) : [],
    [tab, candidates, networks, year, busStatus, streets],
  );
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
      if (endpoint.kind==="point") {
        for (const {complex} of nearbyComplexes(network,endpoint.coordinate)) {
          const [from,to]=endpoint===od.origin ? [endpoint.coordinate,complex.coordinate] : [complex.coordinate,endpoint.coordinate];
          add({mode:"walk",from,to,key:streetKey("walk",from,to)});
        }
        continue;
      }
      const originComplex = network.complexes.get(endpoint.complex);
      if (!originComplex) continue;
      for (const link of network.walkTransfers.get(endpoint.complex) ?? []) {
        const target = network.complexes.get(link.to);
        if (!target) continue;
        const [from,to]=endpoint===od.origin ? [originComplex.coordinate,target.coordinate] : [target.coordinate,originComplex.coordinate];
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
      if ((event.originalEvent.target as HTMLElement | null)?.closest?.(".travel-panel, .travel-candidate-pin")) return;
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
    fitUpdatedRoute.current = () => { if (!userMoved && selectedLegRef.current === null) fit(true); };
    map.on("movestart", manualMove);
    const observer = new ResizeObserver(() => { if (selectedLegRef.current === null) fit(true); });
    observer.observe(container);
    if (panel) observer.observe(panel);
    return () => { observer.disconnect(); map.off("movestart", manualMove); fitUpdatedRoute.current=undefined; };
  }, [mapRef, od, band, mode, networkStatus]);
  useEffect(() => { fitUpdatedRoute.current?.(); }, [parts, streets]);

  useEffect(() => {
    setSelectedLegIndex(null);
  }, [od, year, band, mode]);
  useEffect(() => {
    setYearNotice(null);
  }, [od]);
  useEffect(() => {
    if (!yearNotice) return;
    const timer = window.setTimeout(() => setYearNotice(null), 2200);
    return () => window.clearTimeout(timer);
  }, [yearNotice]);
  useEffect(() => {
    if (tab !== "route") setSelectedLegIndex(null);
  }, [tab]);
  useEffect(() => {
    if (selectedLegIndex === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedLegIndex(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedLegIndex]);

  const getLegFocus = useEffectEvent(() =>
    legFocusTarget(current.route, selectedLegIndex, parts, streets, current.network),
  );
  const prevSelectedLegRef = useRef<number | null>(null);
  useEffect(() => {
    const prev = prevSelectedLegRef.current;
    prevSelectedLegRef.current = selectedLegIndex;
    const map = mapRef?.getMap();
    if (!map) return;
    if (selectedLegIndex === null) {
      if (prev !== null) {
        lastLayoutRef.current = "";
        fitUpdatedRoute.current?.();
      }
      return;
    }
    const target = getLegFocus();
    if (!target) return;
    const container = map.getContainer();
    const panel = container.querySelector<HTMLElement>(".travel-panel");
    const shown = panel?.getClientRects().length ? panel : null;
    const padding = travelFitPadding(container.clientWidth, shown && { width: shown.offsetWidth, height: shown.offsetHeight });
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (map.getCenterElevation()) map.jumpTo({ elevation: 0 });
    if (target.center && target.zoom) {
      map.easeTo({
        center: target.center,
        zoom: Math.max(map.getZoom(), target.zoom),
        bearing: 0,
        pitch: 0,
        padding,
        duration: reduced ? 0 : 480,
        easing: t => 1 - (1 - t) ** 3,
      });
      return;
    }
    map.fitBounds(target.bounds, {
      padding: { top: padding.top + 32, bottom: padding.bottom + 46, left: padding.left + 32, right: padding.right + 32 },
      maxZoom: 15.1,
      bearing: 0,
      pitch: 0,
      duration: reduced ? 0 : 520,
      easing: t => 1 - (1 - t) ** 3,
    });
  }, [mapRef, selectedLegIndex]);

  // BusVehicles의 렌더러 effect가 이 참조에 의존한다.
  const rides = useMemo(() => current.route?.legs.flatMap(leg => leg.kind === "access" && leg.mode === "bus" ? leg.bus : []) ?? [], [current.route]);
  const picking = !od.origin ? "origin" : !od.destination ? "destination" : null;
  const currentTripId = od.origin && od.destination ? tripKey(od.origin, od.destination) : null;
  const isCurrentSaved = Boolean(currentTripId && candidates.some(item => item.id === currentTripId));

  function saveCandidatePair(origin: TravelEndpoint, destination: TravelEndpoint) {
    const originLabel = endpointLabel(origin, labelNetwork) ?? "출발지";
    const destinationLabel = endpointLabel(destination, labelNetwork) ?? "도착지";
    setCandidates(addCandidate({ origin, destination, originLabel, destinationLabel }));
  }

  function toggleSaveCurrent() {
    if (!od.origin || !od.destination || !currentTripId) return;
    if (isCurrentSaved) {
      setCandidates(removeCandidate(currentTripId));
      return;
    }
    saveCandidatePair(od.origin, od.destination);
  }

  function selectSavedTrip(trip: SavedTrip) {
    setMode(null);
    setOd({ origin: trip.origin, destination: trip.destination });
  }

  function loadComparePreset(presetId: string) {
    const preset = COMPARE_PRESET_SETS.find(item => item.id === presetId);
    if (!preset) return;
    const destination: TravelEndpoint = { kind: "station", complex: preset.destination };
    const inputs = preset.origins.map(name => {
      const origin: TravelEndpoint = { kind: "station", complex: name };
      return {
        origin,
        destination,
        originLabel: endpointLabel(origin, labelNetwork) ?? name,
        destinationLabel: endpointLabel(destination, labelNetwork) ?? preset.destination,
      };
    });
    const saved = replaceCandidates(inputs);
    setCandidates(saved);
    if (saved[0]) selectSavedTrip(saved[0]);
  }

  const candidatePins: CandidateMapPin[] = [];
  if (tab === "compare") {
    const seenOrigins = new Set<string>();
    const activeOriginKey = od.origin ? endpointKey(od.origin) : null;
    for (const row of candidateRows) {
      const originKey = endpointKey(row.trip.origin);
      if (originKey === activeOriginKey || seenOrigins.has(originKey)) continue;
      const coordinate = endpointCoordinate(row.trip.origin, labelNetwork);
      if (!coordinate) continue;
      seenOrigins.add(originKey);
      candidatePins.push({
        id: row.trip.id,
        coordinate,
        label: row.trip.originLabel,
        minutesText: row.selectedSeconds !== null ? `${minutesText(row.selectedSeconds)}분` : "—",
        fastest: row.isFastestSelected,
        onSelect: () => selectSavedTrip(row.trip),
      });
    }
  }

  function selectYear(next: TravelYear) {
    timeline.select(next);
    const targetIndex = results.findIndex(item => item.year === next);
    if (targetIndex < 0) return;
    const targetResult = results[targetIndex];
    const prevChrono = targetIndex > 0 ? results[targetIndex - 1] : null;
    const summary = yearSwitchSummary(FUTURE_LINES.lines, targetResult, prevChrono, results[0], mode);
    setYearNotice({ id: ++noticeIdRef.current, year: next, detail: summary.detail });
  }

  return <>
    {rides.length > 0 && <Suspense fallback={null}><BusVehicles theme={theme} rides={rides} band={band}/></Suspense>}
    <TravelTimeLayers lines={FUTURE_LINES.lines} year={year} reveal={timeline.reveal} endReveal={timeline.clearReveal} showReference={showReference}
      route={current.route} network={current.network} theme={theme} origin={od.origin} destination={od.destination} parts={parts} streets={streets}
      candidatePins={candidatePins} selectedLegIndex={selectedLegIndex} />
    {yearNotice && (
      <div key={yearNotice.id} className="travel-year-feedback" role="status" aria-live="polite">
        <b>{yearNotice.year}년</b>
        <span>{yearNotice.detail}</span>
      </div>
    )}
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
      onYear={selectYear} playing={timeline.playing} onPlay={() => {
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
      selectedLegIndex={selectedLegIndex}
      onSelectLeg={setSelectedLegIndex}
      tab={tab}
      onTabChange={setTab}
      recents={recents}
      onSelectTrip={selectSavedTrip}
      onClearRecents={() => setRecents(clearRecentTrips())}
      candidates={candidates}
      candidateRows={candidateRows}
      isCurrentSaved={isCurrentSaved}
      onToggleSaveCurrent={toggleSaveCurrent}
      onAddCandidate={saveCandidatePair}
      onRemoveCandidate={id => setCandidates(removeCandidate(id))}
      onLoadComparePreset={loadComparePreset}
      onClearCandidates={() => setCandidates(replaceCandidates([]))}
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
