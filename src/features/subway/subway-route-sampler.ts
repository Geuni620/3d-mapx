import type { SubwayCoordinate } from "./osm-subway-network";
import type { TrackPosition, TrackRange } from "./track-position";

import { calculateCoordinateDistanceMeters, type RailCurve } from "./rail-curves";
export { calculateCoordinateDistanceMeters } from "./rail-curves";

const EARTH_RADIUS_METERS = 6_371_008.8;
const DEGREES_TO_RADIANS = Math.PI / 180;

interface RouteSegment {
  position: TrackPosition;
  start: SubwayCoordinate;
  end: SubwayCoordinate;
  startDistanceMeters: number;
  lengthMeters: number;
  headingRadians: number;
}

export interface SubwayRoutePose {
  coordinate: SubwayCoordinate;
  headingRadians: number;
}

export interface SubwayRouteProjection extends SubwayRoutePose {
  distanceMeters: number;
  offsetMeters: number;
}

export interface SubwayRouteSampler {
  totalDistanceMeters: number;
  sample: (distanceMeters: number) => SubwayRoutePose;
  project: (coordinate: Readonly<SubwayCoordinate>) => SubwayRouteProjection;
  elevationAt?: (distanceMeters: number) => number;
  trackPositionAt?: (distanceMeters: number) => TrackPosition;
}

// 차량의 앞뒤 대차 지점을 이어 polyline 모서리에서도 연속적인 진행 방향을 구한다.
export function sampleSubwayRouteChordPose(
  sampler: SubwayRouteSampler,
  centerDistanceMeters: number,
  bogieOffsetMeters: number,
): SubwayRoutePose {
  const centerPose = sampler.sample(centerDistanceMeters);
  const rearPose = sampler.sample(centerDistanceMeters - bogieOffsetMeters);
  const frontPose = sampler.sample(centerDistanceMeters + bogieOffsetMeters);

  if (coordinatesEqual(rearPose.coordinate, frontPose.coordinate)) {
    return centerPose;
  }

  return {
    coordinate: centerPose.coordinate,
    headingRadians: calculateHeadingRadians(
      rearPose.coordinate,
      frontPose.coordinate,
    ),
  };
}

export function createSubwayRouteSampler(
  path: ReadonlyArray<readonly [number, number]>,
  { closed = true, trackRanges, curve, terminalExtensionMeters = 0 }:
    { closed?: boolean; trackRanges?: TrackRange[]; curve?: RailCurve; terminalExtensionMeters?: number } = {},
): SubwayRouteSampler | undefined {
  if (path.length < 2) {
    return undefined;
  }

  const coordinates = curve?.points.slice() ?? path.map(
    ([longitude, latitude]): SubwayCoordinate => [longitude, latitude],
  );
  const firstCoordinate = coordinates[0];
  const lastCoordinate = coordinates.at(-1);

  if (closed && !coordinatesEqual(firstCoordinate, lastCoordinate)) {
    coordinates.push([...firstCoordinate]);
  }

  const segments: RouteSegment[] = [];
  let totalDistanceMeters = 0;
  const ranges = trackRanges?.at(-1)?.[0] === path.length - 1 ? trackRanges : undefined;
  let rangeIndex = 0;
  let sourceIndex = 0;

  coordinates.slice(0, -1).forEach((start, index) => {
    if(curve) while(sourceIndex+1<curve.sourceIndices.length && curve.sourceIndices[sourceIndex+1]<=index) sourceIndex++;
    if(ranges) while(rangeIndex<ranges.length-1 && ranges[rangeIndex][0]<=(curve?sourceIndex:index)) rangeIndex++;
    const end = coordinates[index + 1];
    const lengthMeters = curve && index+1<curve.measures.length ? curve.measures[index+1]-curve.measures[index] : calculateCoordinateDistanceMeters(start,end);

    if (lengthMeters === 0) {
      return;
    }

    segments.push({
      position: ranges?.[rangeIndex]?.[1] ?? "unknown",
      start,
      end,
      startDistanceMeters: totalDistanceMeters,
      lengthMeters,
      headingRadians: calculateHeadingRadians(start, end),
    });
    totalDistanceMeters += lengthMeters;
  });

  if (segments.length === 0 || totalDistanceMeters === 0) {
    return undefined;
  }

  const along = (distance: number) => closed
    ? wrapDistance(distance, totalDistanceMeters)
    : clamp(distance, -terminalExtensionMeters, totalDistanceMeters + terminalExtensionMeters);
  function segmentAt(distance: number) {
    let low = 0, high = segments.length - 1;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (distance < segments[mid + 1].startDistanceMeters) high = mid;
      else low = mid + 1;
    }
    return segments[low];
  }

  return {
    totalDistanceMeters,
    trackPositionAt: distance => segmentAt(along(distance)).position,
    sample(distanceMeters) {
      const sampleDistanceMeters = along(distanceMeters);
      const segment = segmentAt(sampleDistanceMeters);
      const segmentProgress =
        (sampleDistanceMeters - segment.startDistanceMeters) /
        segment.lengthMeters;

      return {
        coordinate: interpolateCoordinate(
          segment.start,
          segment.end,
          segmentProgress,
        ),
        headingRadians: segment.headingRadians,
      };
    },
    project(coordinate) {
      return segments.reduce<SubwayRouteProjection>(
        (closestProjection, segment) => {
          const projection = projectCoordinateToSegment(coordinate, segment);

          return projection.offsetMeters < closestProjection.offsetMeters
            ? projection
            : closestProjection;
        },
        {
          coordinate: segments[0].start,
          distanceMeters: 0,
          offsetMeters: Number.POSITIVE_INFINITY,
          headingRadians: segments[0].headingRadians,
        },
      );
    },
  };
}

function projectCoordinateToSegment(
  coordinate: Readonly<SubwayCoordinate>,
  segment: RouteSegment,
): SubwayRouteProjection {
  const latitudeRadians = coordinate[1] * DEGREES_TO_RADIANS;
  const longitudeMetersPerDegree =
    (Math.PI * EARTH_RADIUS_METERS * Math.cos(latitudeRadians)) / 180;
  const latitudeMetersPerDegree = (Math.PI * EARTH_RADIUS_METERS) / 180;
  const startX =
    (segment.start[0] - coordinate[0]) * longitudeMetersPerDegree;
  const startY =
    (segment.start[1] - coordinate[1]) * latitudeMetersPerDegree;
  const endX = (segment.end[0] - coordinate[0]) * longitudeMetersPerDegree;
  const endY = (segment.end[1] - coordinate[1]) * latitudeMetersPerDegree;
  const segmentX = endX - startX;
  const segmentY = endY - startY;
  const segmentLengthSquared = segmentX * segmentX + segmentY * segmentY;
  const ratio =
    segmentLengthSquared === 0
      ? 0
      : clamp(
          -(startX * segmentX + startY * segmentY) / segmentLengthSquared,
          0,
          1,
        );
  const projectedX = startX + segmentX * ratio;
  const projectedY = startY + segmentY * ratio;

  return {
    coordinate: interpolateCoordinate(segment.start, segment.end, ratio),
    distanceMeters:
      segment.startDistanceMeters + segment.lengthMeters * ratio,
    offsetMeters: Math.hypot(projectedX, projectedY),
    headingRadians: segment.headingRadians,
  };
}

function calculateHeadingRadians(
  start: SubwayCoordinate,
  end: SubwayCoordinate,
): number {
  const latitudeRadians =
    ((start[1] + end[1]) / 2) * DEGREES_TO_RADIANS;
  const eastMeters =
    (end[0] - start[0]) *
    Math.cos(latitudeRadians) *
    EARTH_RADIUS_METERS *
    DEGREES_TO_RADIANS;
  const northMeters =
    (end[1] - start[1]) * EARTH_RADIUS_METERS * DEGREES_TO_RADIANS;

  return Math.atan2(eastMeters, northMeters);
}

function interpolateCoordinate(
  start: SubwayCoordinate,
  end: SubwayCoordinate,
  progress: number,
): SubwayCoordinate {
  return [
    start[0] + (end[0] - start[0]) * progress,
    start[1] + (end[1] - start[1]) * progress,
  ];
}

function wrapDistance(distanceMeters: number, totalDistanceMeters: number) {
  return (
    ((distanceMeters % totalDistanceMeters) + totalDistanceMeters) %
    totalDistanceMeters
  );
}

function coordinatesEqual(
  first: SubwayCoordinate,
  second: SubwayCoordinate | undefined,
) {
  return first[0] === second?.[0] && first[1] === second[1];
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}
