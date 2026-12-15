import { MercatorCoordinate } from "maplibre-gl";
import { capitalStations, type CapitalStation } from "../capital-network";
import { getSubwayServiceMidnight, type ScheduledTrain } from "../line-2-timetable";
import { getActiveSubwayTrips, getSubwayServiceSecond, getSubwayTripJourney, sampleSubwayTrip } from "../subway-timetable";
import { getTripRouteStops } from "../train-route-stops";
import { line2Headsign } from "../line-2-presentation";
import { SUBWAY_TRAIN_CAR_LENGTH_METERS } from "../subway-train-dimensions";
import { LINE_2_MAIN_CAR_COUNT } from "../subway-train-model";
import { SUBWAY_LINES } from "../subway-constants";
import { getSubwayTrainFraming } from "../subway-train-camera";
import { calculateCoordinateDistanceMeters } from "../subway-route-sampler";
import { stationDepth } from "./station-depth";
import type { InspectableTrain } from "./xray-state";

export function trainPose(train: InspectableTrain, time: number) {
  if (Array.isArray(train)) return sampleSubwayTrip(train, getSubwayServiceSecond(time));
  if (time < train.departureMs || time > train.arrivalMs) return;
  return { sampler: train.sampler, carCount: LINE_2_MAIN_CAR_COUNT, frontDistanceMeters: train.getMotion(time).frontDistanceMeters };
}

export function trainFrame(train: InspectableTrain, time: number, width = 1024, close = false) {
  const pose = trainPose(train, time);
  if (!pose) return;
  const { sampler, frontDistanceMeters, carCount } = pose;
  const view = getSubwayTrainFraming(width, carCount, pose);
  const length = carCount * SUBWAY_TRAIN_CAR_LENGTH_METERS;
  let body: [number,number,number][] | undefined;
  if (close) {
    const center = MercatorCoordinate.fromLngLat(view.center,view.elevation);
    const meter = center.meterInMercatorCoordinateUnits();
    body = [];
    for (let i = 0; i <= carCount * 2; i++) {
      const d = frontDistanceMeters + SUBWAY_TRAIN_CAR_LENGTH_METERS * (1-i)/2;
      const point = MercatorCoordinate.fromLngLat(sampler.sample(d).coordinate,sampler.elevationAt?.(d) ?? 0);
      body.push([(point.x-center.x)/meter,(center.y-point.y)/meter,(point.z-center.z)/meter]);
    }
  }
  const lead = sampler.sample(frontDistanceMeters);
  const lookAheadDistance = frontDistanceMeters + 48;
  const ahead = sampler.sample(lookAheadDistance);
  const cab = {
    center: ahead.coordinate,
    elevation: sampler.elevationAt?.(lookAheadDistance) ?? sampler.elevationAt?.(frontDistanceMeters) ?? 0,
    bearing: lead.headingRadians * 180 / Math.PI,
  };
  return { length, body, cab, ...view, position: sampler.trackPositionAt?.(frontDistanceMeters) ?? "unknown" };
}

export function trainInfo(train: InspectableTrain, time: number) {
  const line = Array.isArray(train) ? train[0] : 2;
  const title = Array.isArray(train) ? getSubwayTripJourney(train).destination + "행" : line2Headsign(train) + " " + train.number;
  const stops = Array.isArray(train) ? getTripRouteStops(train, getSubwayServiceMidnight(time)) : train.scheduledStops;
  const names = new Map<string, CapitalStation | null>();
  for (const station of capitalStations) {
    if (station.line !== String(line)) continue;
    const key = station.name.split("(")[0].replaceAll(" ", "");
    names.set(key, names.has(key) ? null : station);
  }
  const resolveStation = (name: string) => names.get(name.split("(")[0].replaceAll(" ", ""));
  return {
    line,
    title,
    stops,
    depthAt(name: string) {
      const station = resolveStation(name);
      return station ? stationDepth(station.id) : null;
    },
    coordinateAt(name: string): [number, number] | null {
      const station = resolveStation(name);
      return station ? [station.longitude, station.latitude] : null;
    },
  };
}

export function nearestTrain(station: CapitalStation, time: number, fleet: (time: number) => ScheduledTrain[]) {
  const line = SUBWAY_LINES.find(number => String(number) === station.line);
  if (!line) return null;
  const candidates: InspectableTrain[] = getActiveSubwayTrips(time, [line]);
  if (line === 2) candidates.push(...fleet(time));
  let nearest: InspectableTrain | null = null, best = Infinity;
  for (const candidate of candidates) {
    const frame = trainFrame(candidate, time);
    if (!frame) continue;
    const distance = calculateCoordinateDistanceMeters(frame.center, [station.longitude, station.latitude]);
    if (distance < best) { best = distance; nearest = candidate; }
  }
  return nearest;
}
