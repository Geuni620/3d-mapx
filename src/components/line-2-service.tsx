import { useLine2Fleet } from "../features/subway/line-2-fleet-context";
import { useTrainClockStore, useTrainTime } from "../app/train-clock";
import { useCallback, useEffect, useRef, useState } from "react";
import { LngLatBounds } from "maplibre-gl";
import { createPortal } from "react-dom";
import { Marker, useMap } from "react-map-gl/maplibre";
import { SEOUL_SUBWAY_OSM_NETWORK } from "../features/subway/osm-subway-network";
import type { ScheduledTrain } from "../features/subway/line-2-timetable";
import { createSubwayScreenProjector, subwayCameraOffset } from "../features/subway/subway-screen-projection";
import type { RenderedTrains } from "../features/subway/subway-train-custom-layer";
import { Line2FleetOverview } from "./line-2-fleet-overview";
import { Line2FollowCard } from "./line-2-follow-card";
import { Line2TrainMarker } from "./line-2-train-marker";
import { line2DirectionName } from "../features/subway/line-2-presentation";
import { createSubwayTrainCameraFollower } from "../features/subway/subway-train-camera-follow";
import { focusSubwayTrain } from "../features/subway/subway-train-camera";
import { SUBWAY_TRAIN_CAR_SPACING_METERS } from "../features/subway/subway-train-dimensions";
import { LINE_2_MAIN_CAR_COUNT } from "../features/subway/subway-train-model";
import { DETAIL_START } from "../features/subway/line-2-main-simulation";
import "./line-2-service.css";

const DEPOTS = [
  { name: "군자차량기지", longitude: 127.053306, latitude: 37.558724, osm: 425074031 },
  { name: "신정차량기지", longitude: 126.865996, latitude: 37.511497, osm: 612318436 },
];
const bounds = SEOUL_SUBWAY_OSM_NETWORK.serviceRoutes
  .filter((r) => r.direction === "outer-loop")
  .flatMap((r) => r.path)
  .reduce((box, p) => box.extend(p), new LngLatBounds());
DEPOTS.forEach((d) => bounds.extend([d.longitude, d.latitude]));

export type InitialTrainView = "overview" | "follow" | "keep";

export function Line2Service({ zoom, requestedTrain, renderedTrains, boardOpen, onInspect, initialTrainView, selectedId, select, controlsHost, mapOnly=false }: {
  mapOnly?:boolean;
  controlsHost: HTMLDivElement | null;
  renderedTrains: RenderedTrains;
  zoom: number; requestedTrain: { id: string | null } | null;
  selectedId: string | null; select: (id: string | null) => void;
  boardOpen: boolean; onInspect: () => void; initialTrainView: InitialTrainView;
}) {
  const getLine2Fleet = useLine2Fleet();
  const clock = useTrainClockStore();
  const { time } = useTrainTime();
  const { current: mapRef } = useMap();
  const fleet = getLine2Fleet(time);
  const [following, setFollowing] = useState(false);
  const [depot, setDepot] = useState<string | null>(null);
  const selected = fleet.find((t) => t.id === selectedId);
  useEffect(() => {
    if (!requestedTrain) return;
    select(requestedTrain.id);
    setFollowing(requestedTrain.id !== null);
    setDepot(null);
  }, [requestedTrain, select]);
  useEffect(() => {
    if (!selectedId || selected) return;
    select(null);
    setFollowing(false);
  }, [selectedId, selected, select]);
  // 초기 열차 보기 effect 의존성에 들어가 매 렌더 다시 실행되지 않게 한다.
  const inspect = useCallback(
    (train: ScheduledTrain, animate = true) => {
      const map = mapRef?.getMap();
      if (!map) return;
      onInspect();
      select(train.id);
      setFollowing(true);
      setDepot(null);
      focusSubwayTrain(map, LINE_2_MAIN_CAR_COUNT, (offset) => ({
        sampler: train.sampler,
        frontDistanceMeters: train.getMotion(clock.forecast(offset)).frontDistanceMeters,
      }), animate && !matchMedia("(prefers-reduced-motion: reduce)").matches);
    },
    [mapRef, clock, onInspect, select],
  );

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !following || !selected || boardOpen) return;
    const train = selected;
    const project = createSubwayScreenProjector(map);
    const follower = createSubwayTrainCameraFollower();
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let previousTime: number | undefined;
    let frame = 0;
    const cancel = () => {
      setFollowing(false);
      if (map.isEasing()) map.stop();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    const zoomStart = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) setFollowing(false);
    };
    function follow(frameTime: number) {
      frame = requestAnimationFrame(follow);
      if (document.hidden || map!.isMoving() || map!.isEasing()) return;
      const now = clock.now();
      const { playing, rate } = clock.getSnapshot();
      // 일시정지나 탐색 직후, 고배속에서는 화면을 현재 운행 위치에 바로 맞춘다.
      if (!playing || rate !== 1 || reducedMotion.matches ||
          (previousTime !== undefined && (now < previousTime || now - previousTime > 1000))) {
        follower.reset();
      }
      previousTime = now;
      const motion = train.getMotion(now);
      const distance = motion.frontDistanceMeters - (LINE_2_MAIN_CAR_COUNT - 1) * SUBWAY_TRAIN_CAR_SPACING_METERS / 2;
      const coordinate = follower.next(train.sampler.sample(distance).coordinate, frameTime);
      const elevation = train.sampler.elevationAt?.(distance) ?? 0;
      const point = project(coordinate, elevation);
      const center = map!.transform.centerPoint;
      if (Math.hypot(point.x - center.x, point.y - center.y) < 1) return;
      const view = { zoom: map!.getZoom(), pitch: map!.getPitch(), bearing: map!.getBearing() };
      map!.easeTo({ center: coordinate, offset: subwayCameraOffset(map!, coordinate, elevation, view), duration: 0 });
    }
    map.on("dragstart", cancel);
    map.on("zoomstart", zoomStart);
    window.addEventListener("keydown", escape);
    frame = requestAnimationFrame(follow);
    return () => {
      cancelAnimationFrame(frame);
      map.off("dragstart", cancel);
      map.off("zoomstart", zoomStart);
      window.removeEventListener("keydown", escape);
    };
  }, [mapRef, following, selected, clock, boardOpen]);
  useEffect(() => { if (boardOpen) setFollowing(false); }, [boardOpen]);

  // 초기 열차 보기 effect 의존성에 들어가 매 렌더 다시 실행되지 않게 한다.
  const overview = useCallback(
    (animate = true) => {
      const map = mapRef?.getMap();
      if (!map) return;
      setFollowing(false);
      const debug =
        import.meta.env.DEV && new URLSearchParams(location.search).get("debug") === "1";
      const left = debug && map.getContainer().clientWidth >= 768 ? 282 : 38;
      map.fitBounds(bounds, {
        padding: { top: 76, bottom: 100, left, right: 38 },
        maxZoom: 12.15,
        pitch: 0,
        bearing: 0,
        linear: true,
        duration: animate && !matchMedia("(prefers-reduced-motion: reduce)").matches ? 1000 : 0,
      });
    },
    [mapRef],
  );
  const initialized = useRef(false);
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || initialized.current) return;
    function initialize() {
      if (initialized.current) return;
      initialized.current = true;
      if (initialTrainView === "keep") return;
      const followOnMount = initialTrainView === "follow";
      const query = new URLSearchParams(location.search);
      const trains = getLine2Fleet(clock.now());
      if ((followOnMount || query.get("view") === "line2") && trains.length) {
        const first =
          trains.find(
            (t) =>
              t.direction === "outer-loop" &&
              t.getMotion(clock.now()).speedMetersPerSecond > 3,
          ) ?? trains[0];
        inspect(first, false);
      } else if (
        followOnMount || !(import.meta.env.DEV && query.get("debug") === "1") ||
        query.get("view") === "network"
      )
        overview(false);
      if (import.meta.env.DEV && query.get("debug") === "1" && query.has("zoom")) {
        const level = Number(query.get("zoom"));
        if (Number.isFinite(level) && level >= 0 && level <= 22) mapRef?.getMap().setZoom(level);
      }
    }
    if (map.loaded() || map.isStyleLoaded()) initialize();
    else map.once("load", initialize);
    return () => {
      map.off("load", initialize);
    };
  }, [mapRef, inspect, overview, clock, initialTrainView, getLine2Fleet]);
  const outer = fleet.filter((t) => t.direction === "outer-loop").length;
  return (
    <>
      {(!mapOnly || zoom < DETAIL_START) && (
        <div className="line2-symbol-plane">
          <Line2FleetOverview
            trains={fleet}
            renderedTrains={renderedTrains}
            selectedId={boardOpen ? null : selected?.id ?? null}
          />
        </div>
      )}
      {!mapOnly && DEPOTS.map((d) => (
        <Marker key={d.name} longitude={d.longitude} latitude={d.latitude} anchor="center">
          <button
            type="button"
            className="line2-depot"
            aria-label={d.name}
            title={d.name}
            aria-expanded={depot === d.name}
            onClick={(e) => {
              e.stopPropagation();
              setDepot((old) => (old === d.name ? null : d.name));
            }}
          >
            <span aria-hidden="true">▥</span>
            {(depot === d.name || zoom > 13) && <b>{d.name}</b>}
          </button>
        </Marker>
      ))}
      {selected && !boardOpen && <>
        {following && <Line2TrainMarker train={selected} />}
        <Line2FollowCard train={selected} time={time} following={following} onToggle={() => {
          if (!following) inspect(selected);
          else {
            setFollowing(false);
            mapRef?.getMap().stop();
          }
        }} />
      </>}
      {controlsHost && createPortal(<section className="line2-service-panel" aria-label="2호선 본선">
        <header className="line2-service-header">
          <h2>2호선 본선</h2>
          <span className="line2-service-counts">{fleet.length
            ? <>내선 <b>{fleet.length - outer}</b> · 외선 <b>{outer}</b>편성</>
            : "현재 운행 없음"}
          </span>
        </header>
        <div className="line2-service-actions">
          <select
            aria-label="시간표 열차 선택"
            value={selected?.id ?? ""}
            onChange={(e) => {
              const t = fleet.find((candidate) => candidate.id === e.target.value);
              if (t) {
                controlsHost.closest<HTMLElement>("[popover]")?.hidePopover();
                inspect(t);
              }
              else { select(null); setFollowing(false); mapRef?.getMap().stop(); }
            }}
          >
            <option value="">열차 선택</option>
            {(["inner-loop", "outer-loop"] as const).map((dir) => (
              <optgroup key={dir} label={dir === "inner-loop" ? "내선" : "외선"}>
                {fleet
                  .filter((t) => t.direction === dir)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {line2DirectionName(t)} {t.number}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          {selected && (
            <button type="button" className="line2-service-focus" onClick={() => {
              controlsHost.closest<HTMLElement>("[popover]")?.hidePopover();
              inspect(selected);
            }}>
              열차 위치
            </button>
          )}
          <button type="button" onClick={() => {
            controlsHost.closest<HTMLElement>("[popover]")?.hidePopover();
            overview();
          }}>
            순환선 전체
          </button>
        </div>
        <footer className="line2-service-sources">
          <a href="https://www.data.go.kr/data/15098251/fileData.do" target="_blank" rel="noreferrer">
            시간표 기준 추정
          </a>
          <a href={`${import.meta.env.BASE_URL}rolling-stock/credits.txt`} target="_blank" rel="noreferrer">
            차량 에셋
          </a>
        </footer>
      </section>, controlsHost)}
    </>
  );
}
