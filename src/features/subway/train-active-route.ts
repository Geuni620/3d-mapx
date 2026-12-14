import { LngLatBounds, type Map as MapLibreMap } from "maplibre-gl";
import { getLine1SectionLabel, getLine1TrackSection, getLine1TripPresentation } from "./line-1-sections";
import { line2Headsign } from "./line-2-presentation";
import { getSubwayServiceMidnight, type ScheduledStop, type ScheduledTrain } from "./line-2-timetable";
import { SEOUL_SUBWAY_OSM_NETWORK, type SubwayCoordinate } from "./osm-subway-network";
import type { SubwayLineNumber } from "./subway-constants";
import { calculateCoordinateDistanceMeters, type SubwayRouteSampler } from "./subway-route-sampler";
import {
  getSubwayServiceSecond,
  getSubwayTripJourney,
  getSubwayTripLegRoutes,
  sampleSubwayTrip,
  type SubwayTripLegRoute,
  type TimetableTrip,
} from "./subway-timetable";
import { trackPositionLabel } from "./track-position";
import { getTripRouteStops } from "./train-route-stops";
import { LINE_2_MAIN_CAR_COUNT } from "./subway-train-model";
import type { InspectableTrain } from "./xray/xray-state";

export interface ActiveTrainStop {
  name: string;
  coordinate: SubwayCoordinate;
  status: "passed" | "next" | "upcoming" | "destination";
  arrivalMs: number | null;
  departureMs: number | null;
}

export interface StaticActiveTrainPath {
  line: SubwayLineNumber;
  origin: string;
  destination: string;
  headsign: string;
  carCount: number;
  serviceLabel?: string;
  fullCoordinates: SubwayCoordinate[];
  totalMeters: number;
  stopTemplates: {
    name: string;
    coordinate: SubwayCoordinate;
    arrivalMs: number | null;
    departureMs: number | null;
  }[];
  /** 연속 시각(timeMs)에 대한 전체 경로 대비 진행률(0~1)과 현재 좌표를 반환한다. */
  sampleProgress(timeMs: number): {
    progress: number;
    coordinate: SubwayCoordinate;
    positionLabel: string;
    dwelling: boolean;
  } | null;
}

export interface ActiveTrainRouteSnapshot {
  line: SubwayLineNumber;
  origin: string;
  destination: string;
  headsign: string;
  carCount: number;
  serviceLabel?: string;
  sectionLabel?: string;
  positionLabel: string;
  currentCoordinate: SubwayCoordinate;
  passedCoordinates: SubwayCoordinate[];
  remainingCoordinates: SubwayCoordinate[];
  stops: ActiveTrainStop[];
  nextStop?: ActiveTrainStop;
  remainingStopCount: number;
  progressRatio: number;
  dwelling: boolean;
}

// 정적 전체 경로는 열차 선택 시 1회만 생성하므로 50m 간격으로 부드럽게 샘플링한다.
const STATIC_SAMPLE_STEP_METERS = 50;

const tripStopsCache = new WeakMap<TimetableTrip, { midnight: number; stops: readonly ScheduledStop[] }>();

function cachedTripRouteStops(trip: TimetableTrip, midnight: number): readonly ScheduledStop[] {
  const cached = tripStopsCache.get(trip);
  if (cached && cached.midnight === midnight) return cached.stops;
  const stops = getTripRouteStops(trip, midnight);
  tripStopsCache.set(trip, { midnight, stops });
  return stops;
}

function appendSampledSegment(
  target: SubwayCoordinate[],
  sampler: SubwayRouteSampler,
  startMeters: number,
  endMeters: number,
) {
  const span = Math.abs(endMeters - startMeters);
  const steps = Math.max(1, Math.min(120, Math.ceil(span / STATIC_SAMPLE_STEP_METERS)));
  for (let i = 0; i <= steps; i++) {
    const distance = startMeters + ((endMeters - startMeters) * i) / steps;
    const coord = sampler.sample(distance).coordinate;
    const prev = target.at(-1);
    if (!prev || Math.abs(prev[0] - coord[0]) > 1e-6 || Math.abs(prev[1] - coord[1]) > 1e-6) {
      target.push(coord);
    }
  }
}

function appendLoopSegment(
  target: SubwayCoordinate[],
  sampler: SubwayRouteSampler,
  startMeters: number,
  distanceDelta: number,
) {
  if (distanceDelta <= 0) return;
  const total = sampler.totalDistanceMeters;
  const steps = Math.max(2, Math.min(500, Math.ceil(distanceDelta / STATIC_SAMPLE_STEP_METERS)));
  for (let i = 0; i <= steps; i++) {
    const raw = startMeters + (distanceDelta * i) / steps;
    const wrapped = ((raw % total) + total) % total;
    const coord = sampler.sample(wrapped).coordinate;
    const prev = target.at(-1);
    if (!prev || Math.abs(prev[0] - coord[0]) > 1e-6 || Math.abs(prev[1] - coord[1]) > 1e-6) {
      target.push(coord);
    }
  }
}

function pathLengthMeters(coords: readonly SubwayCoordinate[]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += calculateCoordinateDistanceMeters(coords[i - 1], coords[i]);
  }
  return total;
}

function normalizeStopName(name: string) {
  return name.split("(")[0].replaceAll(" ", "");
}

function buildStaticTimetablePath(trip: TimetableTrip, referenceTimeMs: number): StaticActiveTrainPath | null {
  const legRoutes: SubwayTripLegRoute[] = getSubwayTripLegRoutes(trip);
  if (!legRoutes.length) return null;

  const midnight = getSubwayServiceMidnight(referenceTimeMs);
  const scheduledStops = cachedTripRouteStops(trip, midnight);
  const { origin, destination } = getSubwayTripJourney(trip);

  const fullCoordinates: SubwayCoordinate[] = [];
  const legStartOffsets: number[] = [];
  const legLengths: number[] = [];
  const stopCoords: SubwayCoordinate[] = [];

  if (legRoutes[0].sampler) {
    stopCoords.push(legRoutes[0].sampler.sample(legRoutes[0].from).coordinate);
  }

  let runningMeters = 0;
  for (const leg of legRoutes) {
    legStartOffsets.push(runningMeters);
    const beforeCount = fullCoordinates.length;
    if (leg.sampler) {
      appendSampledSegment(fullCoordinates, leg.sampler, leg.from, leg.to);
    }
    const legSegment = fullCoordinates.slice(Math.max(0, beforeCount - 1));
    const len = pathLengthMeters(legSegment);
    legLengths.push(len);
    runningMeters += len;
    if (!leg.passesStation && leg.sampler) {
      stopCoords.push(leg.sampler.sample(leg.to).coordinate);
    }
  }

  if (fullCoordinates.length < 2 || runningMeters <= 0) return null;

  const stopTemplates = scheduledStops.flatMap((stop, i) => {
    const coordinate = stopCoords[i];
    if (!coordinate) return [];
    return [{
      name: stop.station,
      coordinate,
      arrivalMs: stop.arrivalMs,
      departureMs: stop.departureMs,
    }];
  });

  const line1 = trip[0] === 1;
  const line1Presentation = line1 ? getLine1TripPresentation(trip) : undefined;

  return {
    line: trip[0],
    origin,
    destination,
    headsign: line1Presentation ? line1Presentation.headsign : `${destination}행`,
    carCount: trip[4],
    serviceLabel: line1Presentation?.service,
    fullCoordinates,
    totalMeters: runningMeters,
    stopTemplates,
    sampleProgress(timeMs: number) {
      const seconds = getSubwayServiceSecond(timeMs);
      const pose = sampleSubwayTrip(trip, seconds, true);
      if (!pose) return null;

      let elapsed = seconds - trip[1];
      let legIndex = legRoutes.length - 1;
      for (let i = 0; i < legRoutes.length; i++) {
        const dur = legRoutes[i].travel + legRoutes[i].dwell;
        if (elapsed < dur || i === legRoutes.length - 1) {
          legIndex = i;
          break;
        }
        elapsed -= dur;
      }

      const leg = legRoutes[legIndex];
      const legSpan = leg.to - leg.from;
      const legFraction = Math.abs(legSpan) > 1e-3
        ? Math.max(0, Math.min(1, (pose.frontDistanceMeters - leg.from) / legSpan))
        : 0;
      const traveled = legStartOffsets[legIndex] + legLengths[legIndex] * legFraction;
      const progress = Math.max(0, Math.min(1, traveled / runningMeters));

      const detailPose = sampleSubwayTrip(trip, seconds);
      const trackPos = detailPose?.sampler.trackPositionAt?.(detailPose.frontDistanceMeters) ?? "unknown";
      return {
        progress,
        coordinate: pose.front,
        positionLabel: trackPositionLabel[trackPos],
        dwelling: pose.dwelling,
      };
    },
  };
}

function buildStaticLine2Path(train: ScheduledTrain, referenceTimeMs: number): StaticActiveTrainPath | null {
  const route = SEOUL_SUBWAY_OSM_NETWORK.serviceRoutes.find(r => r.direction === train.direction);
  if (!route) return null;

  const stopLookup = new Map(route.stops.map(s => [normalizeStopName(s.name), s] as const));
  const totalLoop = train.sampler.totalDistanceMeters;
  const scheduledStops = train.scheduledStops;
  const motionNow = train.getMotion(referenceTimeMs);
  const currentDist = ((motionNow.frontDistanceMeters % totalLoop) + totalLoop) % totalLoop;

  // 순환선은 선택 시점 기준 지나온 구간(최대 10km) + 앞으로 갈 구간(종착역까지 또는 반바퀴)을 하나의 연속 선형으로 고정한다.
  const firstStop = scheduledStops[0] && stopLookup.get(normalizeStopName(scheduledStops[0].station));
  const lastStop = scheduledStops.at(-1) && stopLookup.get(normalizeStopName(scheduledStops.at(-1)!.station));
  const passedDelta = firstStop
    ? Math.min(totalLoop * 0.4, ((currentDist - firstStop.distanceMeters) % totalLoop + totalLoop) % totalLoop)
    : Math.min(totalLoop * 0.18, 7000);
  const remainingDelta = lastStop
    ? Math.max(1200, ((lastStop.distanceMeters - currentDist) % totalLoop + totalLoop) % totalLoop)
    : totalLoop * 0.5;

  const anchorStart = ((currentDist - passedDelta) % totalLoop + totalLoop) % totalLoop;
  const totalSpan = Math.min(totalLoop * 0.96, passedDelta + remainingDelta);

  const fullCoordinates: SubwayCoordinate[] = [];
  appendLoopSegment(fullCoordinates, train.sampler, anchorStart, totalSpan);
  if (fullCoordinates.length < 2) return null;

  const stopTemplates = scheduledStops.flatMap(stop => {
    const matched = stopLookup.get(normalizeStopName(stop.station));
    if (!matched) return [];
    return [{
      name: stop.station,
      coordinate: matched.coordinate,
      arrivalMs: stop.arrivalMs,
      departureMs: stop.departureMs,
    }];
  });

  return {
    line: 2,
    origin: train.origin,
    destination: train.destination,
    headsign: `${line2Headsign(train)} · ${train.number}`,
    carCount: LINE_2_MAIN_CAR_COUNT,
    fullCoordinates,
    totalMeters: totalSpan,
    stopTemplates,
    sampleProgress(timeMs: number) {
      const motion = train.getMotion(timeMs);
      const dist = ((motion.frontDistanceMeters % totalLoop) + totalLoop) % totalLoop;
      const along = ((dist - anchorStart) % totalLoop + totalLoop) % totalLoop;
      const progress = Math.max(0, Math.min(1, along / totalSpan));
      const coordinate = train.sampler.sample(dist).coordinate;
      const trackPos = train.sampler.trackPositionAt?.(dist) ?? "unknown";
      return {
        progress,
        coordinate,
        positionLabel: trackPositionLabel[trackPos],
        dwelling: motion.speedMetersPerSecond < 0.2,
      };
    },
  };
}

export function buildStaticActiveTrainPath(train: InspectableTrain, referenceTimeMs: number): StaticActiveTrainPath | null {
  return Array.isArray(train)
    ? buildStaticTimetablePath(train, referenceTimeMs)
    : buildStaticLine2Path(train, referenceTimeMs);
}

export function resolveActiveTrainStops(
  staticPath: StaticActiveTrainPath,
  train: InspectableTrain,
  timeMs: number,
): ActiveTrainStop[] {
  const effectiveTime = Array.isArray(train)
    ? timeMs
    : (train.serviceClock ? train.serviceClock.toSchedule(timeMs) : timeMs);
  const stops: ActiveTrainStop[] = [];
  let nextAssigned = false;
  for (let i = 0; i < staticPath.stopTemplates.length; i++) {
    const stop = staticPath.stopTemplates[i];
    const isTerminal = i === staticPath.stopTemplates.length - 1;
    const stopTime = stop.departureMs ?? stop.arrivalMs ?? Infinity;
    let status: ActiveTrainStop["status"];
    if (isTerminal) {
      status = "destination";
    } else if (stopTime <= effectiveTime) {
      status = "passed";
    } else if (!nextAssigned) {
      status = "next";
      nextAssigned = true;
    } else {
      status = "upcoming";
    }
    stops.push({ ...stop, status });
  }
  return stops;
}

export function buildActiveTrainRoute(train: InspectableTrain, timeMs: number): ActiveTrainRouteSnapshot | null {
  const staticPath = buildStaticActiveTrainPath(train, timeMs);
  if (!staticPath) return null;
  const live = staticPath.sampleProgress(timeMs);
  if (!live) return null;

  const stops = resolveActiveTrainStops(staticPath, train, timeMs);
  const splitIndex = Math.max(
    1,
    Math.min(staticPath.fullCoordinates.length - 1, Math.round(live.progress * (staticPath.fullCoordinates.length - 1))),
  );
  const passedCoordinates = [...staticPath.fullCoordinates.slice(0, splitIndex), live.coordinate];
  const remainingCoordinates = [live.coordinate, ...staticPath.fullCoordinates.slice(splitIndex)];

  const nextStop = stops.find(s => s.status === "next") ?? stops.find(s => s.status === "destination");
  const remainingStopCount = stops.filter(s => s.status !== "passed").length;
  const sectionLabel = Array.isArray(train) && train[0] === 1
    ? (() => {
        const pose = sampleSubwayTrip(train, getSubwayServiceSecond(timeMs), true);
        return pose ? getLine1SectionLabel(getLine1TrackSection(pose.path, pose.frontDistanceMeters)) : undefined;
      })()
    : undefined;

  return {
    line: staticPath.line,
    origin: staticPath.origin,
    destination: staticPath.destination,
    headsign: staticPath.headsign,
    carCount: staticPath.carCount,
    serviceLabel: staticPath.serviceLabel,
    sectionLabel,
    positionLabel: live.positionLabel,
    currentCoordinate: live.coordinate,
    passedCoordinates,
    remainingCoordinates,
    stops,
    nextStop,
    remainingStopCount,
    progressRatio: live.progress,
    dwelling: live.dwelling,
  };
}

export function trainLineNumber(train: InspectableTrain): SubwayLineNumber {
  return Array.isArray(train) ? train[0] : 2;
}

export function formatMinutesUntil(targetMs: number | null | undefined, nowMs: number): string | null {
  if (targetMs == null) return null;
  const diffSeconds = Math.max(0, Math.round((targetMs - nowMs) / 1000));
  if (diffSeconds < 45) return "곧 도착";
  return `약 ${Math.max(1, Math.round(diffSeconds / 60))}분`;
}

export function regionalTrainMetrics(zoom: number, viewportWidth: number, singleLine: boolean) {
  const t = Math.max(0, Math.min(1, (zoom - 9) / 3.8));
  const compact = viewportWidth <= 520;
  const length = (compact ? 4.4 : 5.0) + t * 5.0;
  const thickness = (compact ? 2.0 : 2.2) + t * 1.1;
  const primaryOpacity = 0.78 + t * 0.18;
  // 화면 좌표 격자 대신 열차 고유 순서 기반 줌 페이드를 써서 팬·줌 중 깜빡임(팝핑)을 없앤다.
  const fadeStart = compact ? 10.6 : 10.1;
  const fadeSpan = compact ? 1.5 : 1.3;
  const secondaryOpacity = singleLine
    ? primaryOpacity
    : primaryOpacity * Math.max(0, Math.min(1, (zoom - fadeStart) / fadeSpan));
  const stride = compact ? 3 : 2;
  return { length, thickness, primaryOpacity, secondaryOpacity, stride };
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildProgressGradient(progress: number, passedColor: string, activeColor: string) {
  // MapLibre line-gradient 정지점은 strictly ascending(0 < p0 < p1 < 1)이어야 한다.
  const clamped = Math.max(0.002, Math.min(0.998, progress));
  const before = Math.max(0.001, clamped - 0.0008);
  const after = Math.min(0.999, clamped + 0.0008);
  return [
    "interpolate",
    ["linear"],
    ["line-progress"],
    0, passedColor,
    before, passedColor,
    after, activeColor,
    1, activeColor,
  ] as const;
}

export function fitActiveTrainBounds(map: MapLibreMap, staticPath: StaticActiveTrainPath, currentProgress: number) {
  const splitIndex = Math.max(
    0,
    Math.min(staticPath.fullCoordinates.length - 2, Math.floor(currentProgress * (staticPath.fullCoordinates.length - 1))),
  );
  const coords = staticPath.fullCoordinates.slice(splitIndex);
  if (coords.length < 2) return;
  const bounds = new LngLatBounds();
  for (const coord of coords) bounds.extend(coord);
  const mobile = map.getContainer().clientWidth <= 640;
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (map.getCenterElevation()) map.jumpTo({ elevation: 0 });
  map.fitBounds(bounds, {
    padding: mobile ? { top: 76, right: 28, bottom: 185, left: 28 } : { top: 84, right: 72, bottom: 170, left: 72 },
    maxZoom: 15.2,
    pitch: 0,
    bearing: 0,
    duration: reduced ? 0 : 520,
  });
}
