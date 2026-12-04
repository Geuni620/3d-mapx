import { useEffect, useMemo, useRef, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapLayerMouseEvent } from "maplibre-gl";
import type { MapTheme } from "../../app/seoul-daylight";
import { BASE_GRAPH, FUTURE_LINES } from "./travel-time-data";
import { REGIONAL_LINES, REGIONAL_TIMINGS } from "./travel-regional";
import { endpointCoordinate, routeBounds, routeFailure, travelFitPadding, unionBounds } from "./travel-time-format";
import { TravelTimeLayers } from "./travel-time-layers";
import { buildTravelNetwork, TIME_BANDS, type TimeBand, type TravelNetwork } from "./travel-network";
import { TravelTimePanel, type YearResult } from "./travel-time-panel";
import { compareAccessModes, type TravelEndpoint } from "./travel-route";
import { readTravelUrl, writeTravelUrl } from "./travel-url";
import { TRAVEL_YEARS, type TravelYear } from "./travel-years";
import "./travel-time.css";

const STATION_PICK_RADIUS_PX = 18;

export default function TravelTimeMode({ theme, settingsOpen, onClose }: { theme: MapTheme; settingsOpen: boolean; onClose: () => void }) {
  const { current: mapRef } = useMap();
  const [initial] = useState(() => readTravelUrl(location.search));
  const [year, setYear] = useState<TravelYear>(initial.year ?? TRAVEL_YEARS[0]);
  const [band, setBand] = useState<TimeBand>(initial.band ?? TIME_BANDS[0]);
  const [od, setOd] = useState({ origin: initial.origin, destination: initial.destination });
  const [showReference, setShowReference] = useState(false);

  // 연도별 그래프 구성 + 3개 연도 탐색은 합쳐 수 ms~수십 ms다. 숫자 애니메이션·지도 이벤트로 다시 그릴 때마다
  // 반복하지 않도록 시간대와 출발·도착이 바뀔 때만 계산한다.
  const networks = useMemo(
    () => TRAVEL_YEARS.map(value => buildTravelNetwork(BASE_GRAPH, FUTURE_LINES.lines, value, band, REGIONAL_LINES, REGIONAL_TIMINGS)),
    [band],
  );
  const results = useMemo<YearResult[]>(() => networks.map(network => {
    const { origin, destination } = od;
    const failure = origin && destination
      ? routeFailure(origin, network) ?? routeFailure(destination, network)
      : null;
    const comparisons = origin && destination && !failure ? compareAccessModes(network, origin, destination) : [];
    const defaultMode = origin?.kind === "station" && destination?.kind === "station" ? "walk" : "auto";
    const route = comparisons.find(result => result.mode === defaultMode)?.route ?? null;
    return { year: network.year, network, route, failure, comparisons };
  }), [networks, od]);
  const current = results.find(result => result.year === year)!;

  useEffect(() => {
    history.replaceState(history.state, "", writeTravelUrl(location.href, { active: true, ...od, year, band }));
  }, [od, year, band]);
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
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !od.origin || !od.destination) return;
    const latest = networks.at(-1)!;
    const extra = [endpointCoordinate(od.origin, latest), endpointCoordinate(od.destination, latest)].filter(Boolean) as [number, number][];
    const bounds = unionBounds(results.map(result => routeBounds(result.route, extra)));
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
  }, [mapRef, od, networks, results]);

  const picking = !od.origin ? "origin" : !od.destination ? "destination" : null;

  return <>
    <TravelTimeLayers lines={FUTURE_LINES.lines} year={year} showReference={showReference}
      route={current.route} network={current.network} theme={theme} origin={od.origin} destination={od.destination} />
    <TravelTimePanel
      results={results}
      showReference={showReference}
      onShowReference={setShowReference}
      year={year}
      onYear={setYear}
      band={band}
      onBand={setBand}
      origin={od.origin}
      destination={od.destination}
      picking={picking}
      onPreset={(origin, destination) => setOd({
        origin: { kind: "station", complex: origin },
        destination: { kind: "station", complex: destination },
      })}
      onSwap={() => setOd(previous => ({ origin: previous.destination, destination: previous.origin }))}
      onReset={() => setOd({ origin: null, destination: null })}
      onClose={onClose}
    />
  </>;
}
