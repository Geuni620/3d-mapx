import { getDoorCycle } from "../line-2-door-cycle";
import type { PlatformSide } from "../line-2-platform-side";
import type { ScheduledStop } from "../line-2-timetable";
import type { SubwayLineNumber } from "../subway-constants";
import { getSubwayCarElevation } from "../subway-elevation";
import {
  resolveSubwayPlatformSide,
  resolveSubwayPlatformSideAtCoordinate,
  type PlatformLayout,
} from "../subway-platform-side";
import type { SubwayRouteSampler } from "../subway-route-sampler";
import { getSubwayServiceSecond, sampleSubwayTrip, type TimetableTrip } from "../subway-timetable";
import type { TrackPosition } from "../track-position";
import type { InspectableTrain } from "./xray-state";

export type MotionPhase = "accelerating" | "cruising" | "braking" | "dwelling";
export type DoorPhase = "closed" | "opening" | "open" | "closing";

export interface ElevationSample {
  offsetMeters: number;
  altitudeMeters: number;
  trackPosition: TrackPosition;
}

export interface ProfileStopMarker {
  station: string;
  offsetMeters: number;
  altitudeMeters: number;
  role: "past" | "current" | "next" | "future";
}

export interface TrainTelemetry {
  speedKmh: number;
  motion: MotionPhase;
  altitudeMeters: number;
  gradePercent: number;
  trackPosition: TrackPosition;
  doorPhase: DoorPhase;
  doorOpenRatio: number;
  doorLight: number;
  doorSide: PlatformSide | null;
  platformLayout: PlatformLayout | null;
  nextDoorSide: PlatformSide | null;
  nextPlatformLayout: PlatformLayout | null;
  departureCountdownSeconds: number | null;
  delaySeconds: number | null;
  inferredNumber?: string;
  elevationRangeMeters: number;
  elevationProfile: ElevationSample[];
  profileStops: ProfileStopMarker[];
}

export const ELEVATION_PROFILE_SPAN_METERS = 1_200;
const PROFILE_STEPS = 48;
const ACCEL_THRESHOLD_MPS2 = 0.08;

function classifyDoorPhase(open: number, light: number, closing: boolean): DoorPhase {
  if (closing && (open > 0.01 || light > 0)) return "closing";
  if (open >= 0.98) return "open";
  if (open > 0.01 || light > 0) return "opening";
  return "closed";
}

function resolveMotionForTrip(trip: TimetableTrip, seconds: number, dwelling: boolean, speed: number): MotionPhase {
  if (dwelling || speed <= 0.05) return "dwelling";
  const dt = 0.5;
  const ahead = sampleSubwayTrip(trip, seconds + dt);
  const behind = sampleSubwayTrip(trip, seconds - dt);
  const accel = ahead && behind
    ? (ahead.speedMetersPerSecond - behind.speedMetersPerSecond) / (2 * dt)
    : ahead
      ? (ahead.speedMetersPerSecond - speed) / dt
      : behind
        ? (speed - behind.speedMetersPerSecond) / dt
        : 0;
  if (accel > ACCEL_THRESHOLD_MPS2) return "accelerating";
  if (accel < -ACCEL_THRESHOLD_MPS2) return "braking";
  return "cruising";
}

function sampleElevationProfile(
  sampler: SubwayRouteSampler,
  frontDistanceMeters: number,
  closed: boolean,
  spanMeters = ELEVATION_PROFILE_SPAN_METERS,
): ElevationSample[] {
  const length = sampler.totalDistanceMeters;
  const samples: ElevationSample[] = [];
  for (let i = 0; i <= PROFILE_STEPS; i++) {
    const offsetMeters = -spanMeters + (2 * spanMeters * i) / PROFILE_STEPS;
    const raw = frontDistanceMeters + offsetMeters;
    const distance = closed
      ? ((raw % length) + length) % length
      : Math.max(0, Math.min(length, raw));
    samples.push({
      offsetMeters,
      altitudeMeters: sampler.elevationAt?.(distance) ?? 0,
      trackPosition: sampler.trackPositionAt?.(distance) ?? "unknown",
    });
  }
  return samples;
}

function buildProfileStops(
  sampler: SubwayRouteSampler,
  frontDistanceMeters: number,
  closed: boolean,
  stops: readonly ScheduledStop[],
  scheduledTime: number,
  stopCoordinates: (stationName: string) => [number, number] | null,
  spanMeters = ELEVATION_PROFILE_SPAN_METERS,
): ProfileStopMarker[] {
  const upcomingIndex = stops.findIndex(stop => (stop.departureMs ?? stop.arrivalMs!) >= scheduledTime);
  const activeIndex = upcomingIndex < 0 ? stops.length - 1 : upcomingIndex;
  const dwelling = Boolean(
    stops[activeIndex] && (stops[activeIndex].arrivalMs ?? stops[activeIndex].departureMs!) <= scheduledTime,
  );
  const length = sampler.totalDistanceMeters;
  const markers: ProfileStopMarker[] = [];
  const start = Math.max(0, activeIndex - 2);
  const end = Math.min(stops.length - 1, activeIndex + 2);
  for (let i = start; i <= end; i++) {
    const stop = stops[i];
    const coord = stopCoordinates(stop.station);
    if (!coord) continue;
    const projected = sampler.project(coord);
    if (projected.offsetMeters > 260) continue;
    let delta = projected.distanceMeters - frontDistanceMeters;
    if (closed && length > 0) {
      delta -= Math.round(delta / length) * length;
    }
    if (Math.abs(delta) > spanMeters) continue;
    const role: ProfileStopMarker["role"] =
      i === activeIndex ? (dwelling ? "current" : "next") : i < activeIndex ? "past" : "future";
    markers.push({
      station: stop.station,
      offsetMeters: delta,
      altitudeMeters: sampler.elevationAt?.(projected.distanceMeters) ?? 0,
      role,
    });
  }
  return markers.sort((a, b) => a.offsetMeters - b.offsetMeters);
}

export function formatDelayBadge(delaySeconds: number | null): {
  label: string;
  tone: "schedule" | "ontime" | "late" | "early";
} {
  if (delaySeconds === null) return { label: "시간표 기준", tone: "schedule" };
  if (Math.abs(delaySeconds) < 45) return { label: "정시", tone: "ontime" };
  const minutes = Math.max(1, Math.round(Math.abs(delaySeconds) / 60));
  return delaySeconds > 0
    ? { label: `+${minutes}분 지연`, tone: "late" }
    : { label: `-${minutes}분 조기`, tone: "early" };
}

export function getTrainTelemetry(
  train: InspectableTrain,
  time: number,
  line: SubwayLineNumber,
  stops: readonly ScheduledStop[],
  stopCoordinates: (stationName: string) => [number, number] | null,
): TrainTelemetry | null {
  if (!Array.isArray(train)) {
    if (time < train.departureMs || time > train.arrivalMs) return null;
    const scheduledTime = train.serviceClock?.toSchedule(time) ?? time;
    const motion = train.getMotion(time);
    const event = train.getStopEvent(time);
    const dwelling = Boolean(event && time < event.departureMs && (event.arrivalMs === null || time >= event.arrivalMs));
    const currentSide = event
      ? resolveSubwayPlatformSide(2, event.station, train.direction)
      : { side: null, layout: null, source: null };
    const cycle = getDoorCycle(time, currentSide.side ? event : null);
    const nextIndex = stops.findIndex(stop => (stop.departureMs ?? stop.arrivalMs!) > scheduledTime);
    const nextStop = nextIndex >= 0 ? stops[nextIndex] : undefined;
    const nextResolved = nextStop
      ? resolveSubwayPlatformSide(2, nextStop.station, train.direction)
      : { side: null, layout: null, source: null };
    const elevation = getSubwayCarElevation(train.sampler, motion.frontDistanceMeters);
    const trackPosition = train.sampler.trackPositionAt?.(motion.frontDistanceMeters) ?? "unknown";
    return {
      speedKmh: Math.round(motion.speedMetersPerSecond * 3.6),
      motion: motion.motion,
      altitudeMeters: elevation.altitude,
      gradePercent: Math.round(Math.tan(elevation.pitch) * 1000) / 10,
      trackPosition,
      doorPhase: classifyDoorPhase(cycle.open, cycle.light, cycle.closing),
      doorOpenRatio: cycle.open,
      doorLight: cycle.light,
      doorSide: dwelling ? currentSide.side : null,
      platformLayout: dwelling ? currentSide.layout : null,
      nextDoorSide: nextResolved.side,
      nextPlatformLayout: nextResolved.layout,
      departureCountdownSeconds: dwelling && event ? Math.max(0, Math.ceil((event.departureMs - time) / 1000)) : null,
      delaySeconds: train.realtimeDelaySeconds?.(time) ?? null,
      inferredNumber: train.inferredNumber?.(time),
      elevationRangeMeters: ELEVATION_PROFILE_SPAN_METERS,
      elevationProfile: sampleElevationProfile(train.sampler, motion.frontDistanceMeters, true),
      profileStops: buildProfileStops(
        train.sampler,
        motion.frontDistanceMeters,
        true,
        stops,
        scheduledTime,
        stopCoordinates,
      ),
    };
  }

  const seconds = getSubwayServiceSecond(time);
  const sample = sampleSubwayTrip(train, seconds);
  if (!sample) return null;
  const cycle = getDoorCycle(
    sample.dwellElapsedSeconds * 1000,
    sample.dwelling ? { arrivalMs: 0, departureMs: sample.dwellSeconds * 1000 } : null,
  );
  const currentResolved = sample.dwelling
    ? resolveSubwayPlatformSideAtCoordinate(line, sample.front)
    : { side: null, layout: null, source: null };
  const nextIndex = stops.findIndex(stop => (stop.departureMs ?? stop.arrivalMs!) > time);
  const nextStop = nextIndex >= 0 ? stops[nextIndex] : undefined;
  const nextResolved = nextStop
    ? resolveSubwayPlatformSide(line, nextStop.station)
    : { side: null, layout: null, source: null };
  const elevation = getSubwayCarElevation(sample.sampler, sample.frontDistanceMeters);
  const trackPosition = sample.sampler.trackPositionAt?.(sample.frontDistanceMeters) ?? "unknown";
  return {
    speedKmh: Math.round(sample.speedMetersPerSecond * 3.6),
    motion: resolveMotionForTrip(train, seconds, sample.dwelling, sample.speedMetersPerSecond),
    altitudeMeters: elevation.altitude,
    gradePercent: Math.round(Math.tan(elevation.pitch) * 1000) / 10,
    trackPosition,
    doorPhase: classifyDoorPhase(cycle.open, cycle.light, cycle.closing),
    doorOpenRatio: cycle.open,
    doorLight: cycle.light,
    doorSide: sample.dwelling ? currentResolved.side : null,
    platformLayout: sample.dwelling ? currentResolved.layout : null,
    nextDoorSide: nextResolved.side,
    nextPlatformLayout: nextResolved.layout,
    departureCountdownSeconds: sample.dwelling
      ? Math.max(0, Math.ceil(sample.dwellSeconds - sample.dwellElapsedSeconds))
      : null,
    delaySeconds: null,
    elevationRangeMeters: ELEVATION_PROFILE_SPAN_METERS,
    elevationProfile: sampleElevationProfile(sample.sampler, sample.frontDistanceMeters, false),
    profileStops: buildProfileStops(
      sample.sampler,
      sample.frontDistanceMeters,
      false,
      stops,
      time,
      stopCoordinates,
    ),
  };
}
