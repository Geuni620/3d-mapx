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
import { TRAVEL_YEARS } from "./travel-years";
import { getBusNetwork, loadBusNetwork, loadBusShapes } from "./load-bus-network";
import BusVehicles from "./bus-vehicles";
import { useYearTimeline } from "./year-timeline";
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
  const mode = selectedMode ?? (od.origin?.kind === "station" && od.destination?.kind === "station" ? "walk" : "auto");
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
  const comparisons = useMemo(() => networks.map(network => {
    const { origin, destination } = od;
    return origin && destination && busStatus !== "loading" ? compareAccessModes(network, origin, destination) : [];
  }), [networks, od, busStatus]);
  const results = useMemo<YearResult[]>(() => networks.map((network, i) => ({
    year: network.year, network, choices: comparisons[i],
    route: comparisons[i].find(choice => choice.mode === mode)?.route ?? null,
  })), [networks, comparisons, mode]);
  const current = results.find(result => result.year === year)!;

  useEffect(() => {
    const url = new URL(writeTravelUrl(location.href, { active: true, ...od, year, band, mode: selectedMode }));
    if (timeline.auto.current || timeline.playing) url.searchParams.set("timeline", "play");
    else url.searchParams.delete("timeline");
    history.replaceState(history.state, "", url);
  }, [od, year, band, selectedMode, timeline.playing, timeline.auto]);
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
      setMode(null);
      setOd(previous => previous.origin && !previous.destination
        ? { origin: previous.origin, destination: endpoint }
        : { origin: endpoint, destination: null });
    };
    map.on("click", onClick);
    return () => {
      map.off("click", onClick);
    };
  }, [mapRef, settingsOpen]);

  // 세 연도의 경로를 같은 범위에서 비교한다. 패널이 보이면 패널이 차지하는 실제 공간을 비우고,
  // 패널이 아직 없거나 숨겨져 있어도 경로 맞춤은 건너뛰지 않는다(공유 링크 첫 화면).
  // 형상만 늦게 도착하면 사용자가 이동한 카메라는 유지한다.
  const getRouteBounds = useEffectEvent(() => {
    const latest = networks.at(-1)!;
    const extra = [endpointCoordinate(od.origin, latest), endpointCoordinate(od.destination, latest)].filter(Boolean) as [number, number][];
    return unionBounds(results.map(result => routeBounds(result.route, extra)));
  });
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !od.origin || !od.destination) return;
    const bounds = getRouteBounds();
    if (!bounds) return;
    const container = map.getContainer();
    const panel = container.querySelector<HTMLElement>(".travel-panel");
    let lastLayout = "";
    const fit = () => {
      const shown = panel?.getClientRects().length ? panel : null;
      const padding = travelFitPadding(container.clientWidth, shown && { width: shown.offsetWidth, height: shown.offsetHeight });
      const layout = [container.clientWidth, container.clientHeight, padding.bottom, padding.right].join(",");
      if (layout === lastLayout) return;
      lastLayout = layout;
      // 역 상세에서 넘어오면 카메라 기준 고도가 남아 있어 경로가 화면 밖으로 밀린다.
      map.jumpTo({ elevation: 0 });
      map.fitBounds(bounds, { padding, maxZoom: 14, bearing: 0, pitch: 0, duration: 0 });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    if (panel) observer.observe(panel);
    return () => observer.disconnect();
  }, [mapRef, od, band, mode, networkStatus]);

  const rides = useMemo(() => current.route?.legs.flatMap(leg => leg.kind === "access" && leg.mode === "bus" ? leg.bus : []) ?? [], [current.route]);
  const picking = !od.origin ? "origin" : !od.destination ? "destination" : null;

  return <>
    {rides.length > 0 && <BusVehicles theme={theme} rides={rides} band={band}/>}
    <TravelTimeLayers lines={FUTURE_LINES.lines} year={year} reveal={timeline.reveal} endReveal={timeline.clearReveal} showReference={showReference}
      route={current.route} network={current.network} theme={theme} origin={od.origin} destination={od.destination} />
    <TravelTimePanel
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
