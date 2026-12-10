import { getSubwayServiceMidnight } from "../features/subway/line-2-timetable";
import { getTripRouteStops } from "../features/subway/train-route-stops";
import { TrainRouteStrip } from "./train-route-strip";
import { trackPositionLabel } from "../features/subway/track-position";
import { useLine2Fleet } from "../features/subway/line-2-fleet-context";
import type { RefObject } from "react";
import type { CinemaTrainInput } from "../features/cinema/cinema-tour";
import { useTrainClockStore, useTrainTime } from "../features/night-pulse/train-clock";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapMouseEvent } from "maplibre-gl";
import { getLine1SectionLabel, getLine1TrackSection, getLine1TripPresentation } from "../features/subway/line-1-sections";
import { line2Headsign } from "../features/subway/line-2-presentation";
import type { ScheduledTrain } from "../features/subway/line-2-timetable";
import {
  getActiveSubwayTrips, getScheduledSubwayTrips, getSubwayServiceSecond, getSubwayTripJourney, sampleSubwayTrip, type TimetableTrip,
} from "../features/subway/subway-timetable";
import {
  sampleOverviewTrainIcon, trainHitScore, trainIconSegments, type OverviewTrainIcon, type Pixel,
} from "../features/subway/subway-overview-icon";
import { LINE_2_MAIN_CAR_COUNT } from "../features/subway/subway-train-model";
import { focusSubwayTrain } from "../features/subway/subway-train-camera";
import { createSubwayScreenProjector } from "../features/subway/subway-screen-projection";
import { getCapitalLineBadgeStyle } from "../features/subway/capital-line-colors";
import { SUBWAY_LINE_COLORS, type SubwayLineNumber } from "../features/subway/subway-constants";
import "./subway-train-hover.css";
import { Line1SectionDetails } from "./line-1-section-key";

interface HoveredTrain {
  train: TimetableTrip | ScheduledTrain;
  line: SubwayLineNumber;
  origin: string;
  destination: string;
  headsign: string;
  section?: string;
  trip?: TimetableTrip;
  icon: OverviewTrainIcon;
  tooltip: Pixel;
  focus: () => void;
}

const HOVER_REFRESH_MS = 90;

export function SubwayTrainHover({ selectedTrip, onSelectTrip, cinemaInput, selectedLines, onLine2Focus, pulse, inspectTrain }: {
  inspectTrain?: (train: HoveredTrain["train"]) => void;
  selectedTrip: TimetableTrip | null;
  onSelectTrip: (trip: TimetableTrip | null) => void;
  pulse: boolean;
  cinemaInput: RefObject<CinemaTrainInput>;
  selectedLines: readonly SubwayLineNumber[];
  onLine2Focus: (train: { id: string | null; clearStation?: boolean }) => void;
}) {
  const getLine2Fleet = useLine2Fleet();
  const clock = useTrainClockStore();
  const { current: mapRef } = useMap();
  const [hover, setHover] = useState<HoveredTrain | null>(null);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;
    const canvas = map.getCanvas();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let pointer: Pixel | undefined;
    let hovered: HoveredTrain | null = null;
    let hoverTimer = 0;
    let lastSecond = -1;
    let otherTrips: ReturnType<typeof getActiveSubwayTrips> = [];
    let line2Trains: ReturnType<typeof getLine2Fleet> = [];
    const project = createSubwayScreenProjector(map);

    const pick = (pointer: Pixel, intent: "hover" | "select"): HoveredTrain | null => {
      const timestamp = clock.now();
      const second = Math.floor(timestamp / 1000);
      if (lastSecond !== second) {
        lastSecond = second;
        otherTrips = getActiveSubwayTrips(timestamp, selectedLines);
        line2Trains = selectedLines.includes(2) ? getLine2Fleet(timestamp) : [];
      }
      const zoom = map.getZoom();
      const viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
      let closest: HoveredTrain | null = null;
      let bestScore = Infinity;
      const consider = (
        train: HoveredTrain["train"], icon: OverviewTrainIcon | undefined, line: SubwayLineNumber,
        journey: () => Pick<HoveredTrain, "origin" | "destination" | "headsign" | "section" | "trip" | "focus">,
      ) => {
        if (!icon) return;
        const score = trainHitScore(pointer, icon, train === hovered?.train, intent);
        if (score >= bestScore) return;
        // 긴 편성은 가리킨 차량에, 전경의 점은 열차 선두에 말풍선을 붙인다.
        let anchor = icon.front;
        for (const car of icon.cars ?? []) {
          if (Math.hypot(car.front.x - pointer.x, car.front.y - pointer.y) <
              Math.hypot(anchor.x - pointer.x, anchor.y - pointer.y)) anchor = car.front;
        }
        const tooltip = {
          x: Math.max(8, Math.min(anchor.x + 14, viewport.width - 232)),
          y: anchor.y + 110 < viewport.height ? anchor.y + 14 : Math.max(8, anchor.y - 104),
        };
        closest = { ...journey(), train, line, icon, tooltip };
        bestScore = score;
      };
      const seconds = getSubwayServiceSecond(timestamp);
      for (const trip of otherTrips) {
        const pose = sampleSubwayTrip(trip, seconds);
        if (!pose) continue;
        const icon = sampleOverviewTrainIcon(pose.sampler, pose.frontDistanceMeters, pose.carCount, project, viewport, zoom, pose.front, { pulse });
        consider(trip, icon, pose.line, () => {
          const journey = getSubwayTripJourney(trip);
          const presentation = trip[0] === 1 ? {
            ...getLine1TripPresentation(trip),
            section: getLine1SectionLabel(getLine1TrackSection(pose.path, pose.frontDistanceMeters)),
            line1Trip: trip,
          } : { ...journey, headsign: `${journey.destination}행` };
          return {
            ...presentation, trip,
            focus: () => {
              onLine2Focus({ id: null, clearStation: true });
              focusSubwayTrain(
                map, pose.carCount, offset => sampleSubwayTrip(trip, getSubwayServiceSecond(clock.forecast(offset))) ?? pose,
                !reduced.matches,
              );
            },
          };
        });
      }
      for (const train of line2Trains) {
        const motion = train.getMotion(timestamp);
        const icon = sampleOverviewTrainIcon(train.sampler, motion.frontDistanceMeters, LINE_2_MAIN_CAR_COUNT, project, viewport, zoom, undefined, { pulse });
        consider(train, icon, 2, () => ({
          origin: train.origin,
          destination: train.destination,
          headsign: `${line2Headsign(train)} · ${train.number}${train.inferredNumber?.(timestamp) ? " (추정)" : ""}`,
          focus: () => {
            onLine2Focus({ id: train.id });
            focusSubwayTrain(map, LINE_2_MAIN_CAR_COUNT, offset => ({
              sampler: train.sampler,
              frontDistanceMeters: train.getMotion(clock.forecast(offset)).frontDistanceMeters,
            }), !reduced.matches);
          },
        }));
      }
      return closest;
    };
    const refreshHover = () => {
      if (!pointer) return;
      hovered = pick(pointer, "hover");
      canvas.toggleAttribute("data-train-hover", Boolean(hovered));
      setHover(hovered);
      hoverTimer = window.setTimeout(refreshHover, HOVER_REFRESH_MS);
    };
    const leave = () => {
      window.clearTimeout(hoverTimer);
      hoverTimer = 0;
      pointer = undefined;
      if (!hovered) return;
      hovered = null;
      canvas.removeAttribute("data-train-hover");
      setHover(null);
    };
    const move = (event: MapMouseEvent) => {
      if (event.originalEvent.buttons) { leave(); return; }
      pointer = event.point;
      if (!hoverTimer) hoverTimer = window.setTimeout(refreshHover, 30);
    };
    const click = (event: MapMouseEvent) => {
      if (event.defaultPrevented) { onSelectTrip(null); return; }
      const train = pick(event.point, "select");
      leave();
      onSelectTrip(train?.trip ?? null);
      if (train) {
        event.preventDefault();
        cinemaInput.current.restoreBeforeFocus?.();
        if (inspectTrain) inspectTrain(train.train);
        else train.focus();
      } else {
        if (map.isEasing()) map.stop();
        onLine2Focus({ id: null });
      }
    };

    const input = cinemaInput.current;
    input.hasTrainAt = point => Boolean(pick(point, "select"));
    map.on("mousemove", move);
    map.on("mouseout", leave);
    map.on("click", click);
    map.on("dragstart", leave);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("pointerdown", leave);
    window.addEventListener("blur", leave);
    return () => {
      delete input.hasTrainAt;
      map.off("mousemove", move);
      map.off("mouseout", leave);
      map.off("click", click);
      map.off("dragstart", leave);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("pointerdown", leave);
      window.removeEventListener("blur", leave);
      leave();
    };
  }, [mapRef, onLine2Focus, selectedLines, clock, cinemaInput, pulse, getLine2Fleet, onSelectTrip, inspectTrain]);

  const card = selectedTrip && selectedLines.includes(selectedTrip[0]) &&
    <TripCard trip={selectedTrip} onClose={() => onSelectTrip(null)} />;
  if (!hover) return card;
  const { icon, tooltip, line, origin, destination, headsign, section } = hover;
  const height = Math.max(14, icon.bodyWidth + 8);
  return <>
    {card}
    {trainIconSegments(icon).map(({ front, rear }, index) => {
      const length = Math.hypot(front.x - rear.x, front.y - rear.y);
      if (length < 0.2) {
        if (icon.bodyLength !== 0) return null;
        return <div key={index} className="subway-train-hover-area" aria-hidden="true" style={{
          left: front.x - height / 2, top: front.y - height / 2, width: height, height, borderRadius: "50%",
        }} />;
      }
      const angle = Math.atan2(front.y - rear.y, front.x - rear.x);
      return <div key={index} className="subway-train-hover-area" aria-hidden="true" style={{
        left: rear.x, top: rear.y, width: length + 6, height,
        transform: `rotate(${angle}rad) translate(-3px, ${-height / 2}px)`,
      }} />;
    })}
    <div className="subway-train-hover-tooltip" role="tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
      <div><span className="subway-train-hover-line" style={getCapitalLineBadgeStyle(line)}>{line}호선</span>
        <strong>{headsign}</strong></div>
      <span>{origin} → {destination} · {icon.carCount}량 · {trackPositionLabel[icon.position ?? "unknown"]}</span>
      {section && <span className="line1-tooltip-section">{section}</span>}
    </div>
  </>;
}

function TripCard({ trip, onClose }: { trip: TimetableTrip; onClose: () => void }) {
  const { time } = useTrainTime();
  const pose = getScheduledSubwayTrips(time).includes(trip)
    ? sampleSubwayTrip(trip, getSubwayServiceSecond(time))
    : undefined;
  const midnight = getSubwayServiceMidnight(time);
  const stops = useMemo(() => getTripRouteStops(trip, midnight), [trip, midnight]);
  const { origin, destination } = getSubwayTripJourney(trip);
  const line1 = trip[0] === 1;
  const service = line1 ? getLine1TripPresentation(trip).service : null;
  const color = SUBWAY_LINE_COLORS[trip[0]];
  return <section className="line1-card train-trip-card" style={{ "--train-color": color } as CSSProperties}
    aria-label={`${trip[0]}호선 열차 정보`}>
    <header className="line1-card-header">
      <span className="line1-chip" style={{ background: color }}>{trip[0]}</span>
      <div><h2>{destination}행</h2><p>{[service, `${trip[4]}량`, `${origin} 출발`,
        pose && trackPositionLabel[pose.sampler.trackPositionAt?.(pose.frontDistanceMeters) ?? "unknown"]].filter(Boolean).join(" · ")}</p></div>
      <button type="button" aria-label="열차 정보 닫기" onClick={onClose}>×</button>
    </header>
    {pose ? <>
      {line1 && <p className="line1-train-detail">{getLine1SectionLabel(getLine1TrackSection(pose.path, pose.frontDistanceMeters))}</p>}
      <TrainRouteStrip key={trip.join("/")} stops={stops} time={time} />
    </> : <p className="line1-train-detail">이 시각에는 운행하지 않습니다.</p>}
    {line1 && <Line1SectionDetails />}
  </section>;
}
