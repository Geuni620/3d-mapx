import stationElevations from "./data/subway-station-elevations.json";
import platformProfiles from "./data/elevated-platform-profiles.json";
import { bridgeLength, geographic, northPortal, pointOnBridge } from "../dangsan/bridge-alignment";
import { railHeightAt } from "../dangsan/bridge-location";
import { SEOUL_SUBWAY_OSM_NETWORK, type SeoulSubwayOsmStation, type SubwayCoordinate } from "./osm-subway-network";
import { schematicPlatformSize } from "./station-platform-span";
import type { SubwayLineNumber } from "./subway-constants";
import {
  createSubwayRouteSampler, type SubwayRouteProjection, type SubwayRouteSampler,
} from "./subway-route-sampler";
import { SUBWAY_TRAIN_BOGIE_OFFSET_METERS, SUBWAY_TRAIN_CAR_LENGTH_METERS } from "./subway-train-dimensions";
import type { TrackRange } from "./track-position";
import { trackRanges as positionRanges } from "./track-position";
import sections from "./data/line-1-sections.json";
import { createRailCurve,type RailCurve } from "./rail-curves";

export type ElevatedSubwayCoordinate = [longitude: number, latitude: number, altitude: number];

const measuredAltitudes: Readonly<Record<string, number | undefined>> = stationElevations.stations;
type PlatformProfile = { rail: number; ends?: number[][]; area?: number | null };
const platforms: Readonly<Record<string, PlatformProfile | undefined>> = platformProfiles;
export const MIN_SUBWAY_RAIL_ALTITUDE = Math.min(0, ...Object.values(stationElevations.stations));
const MAX_STATION_OFFSET_METERS = 110;
const MAX_PLATFORM_OFFSET_METERS = 40;
// 방향별 접속 상판은 승강장 끝에서 30m까지 뻗는다. 그 끝에서도 한 칸의 대차가 수평을 유지한다.
const PLATFORM_APPROACH_METERS = 30;
const GRADE_TRANSITION_METERS = 200;
const surfaceAltitude = 0;
const curves=new WeakMap<SubwayCoordinate[],RailCurve>();
const anchorsByLine=new Map<SubwayLineNumber,Set<string>>();

function routeCurve(line:SubwayLineNumber,path:SubwayCoordinate[]) {
  const saved=curves.get(path);
  if(saved) return saved;
  let locked=anchorsByLine.get(line);
  if(!locked) {
    locked=new Set<string>();
    const base=SEOUL_SUBWAY_OSM_NETWORK.routes.find(r=>r.lineNumber===line);
    for(const [i,segment] of (base?.pathSegments??[]).entries()){
      if(!segment.length) continue;
      locked.add(segment[0].join(","));locked.add(segment[segment.length-1].join(","));
      for(const [end] of positionRanges.network[line][i]??[]) if(segment[end]) locked.add(segment[end].join(","));
      if(line===1) for(const [end] of sections.paths[i]??[]) {
        const point=segment[Number(end)];if(point) locked.add(point.join(","));
      }
    }
    for(const route of SEOUL_SUBWAY_OSM_NETWORK.serviceRoutes) if(route.lineNumber===line) {
      for(const stop of route.stops) locked.add(stop.coordinate.join(","));
    }
    anchorsByLine.set(line,locked);
  }
  const curve=createRailCurve(path,locked);curves.set(path,curve);return curve;
}

interface ElevationAnchor {
  distance: number;
  altitude: number;
  offset: number;
  platform?: { before: number; after: number; rail: number };
}

// 역 고도 사이에서도 당산철교는 지면 위를 달린다. 교량의 높이와 경사는 근사값이다.
const bridgeAnchors = [0, 290, bridgeLength - 300, bridgeLength, northPortal].map(along => {
  const { east, south } = pointOnBridge(along);
  return { coordinate: geographic(east, south), altitude: railHeightAt(along) };
});

export function getSubwayStationAltitude(stationId: string | number) {
  return platforms[stationId]?.rail ?? measuredAltitudes[stationId];
}

export function getSubwayCarElevation(sampler: SubwayRouteSampler, distance: number) {
  const heightAt = sampler.elevationAt;
  if (!heightAt) return { altitude: surfaceAltitude, pitch: 0 };
  const offset = SUBWAY_TRAIN_BOGIE_OFFSET_METERS;
  return {
    altitude: heightAt(distance),
    pitch: Math.atan2(heightAt(distance + offset) - heightAt(distance - offset), 2 * offset),
  };
}

function platformSpan(
  station: SeoulSubwayOsmStation, sampler: SubwayRouteSampler, projection: SubwayRouteProjection,
  path: SubwayCoordinate[], closed: boolean,
) {
  const profile = platforms[station.id];
  const center = projection.distanceMeters;
  if (!profile || sampler.trackPositionAt?.(center) === "underground") return;
  const partial = projection.offsetMeters > MAX_PLATFORM_OFFSET_METERS;
  if (partial && (closed || !profile.ends || (center > .01 && center < sampler.totalDistanceMeters - .01))) return;
  let before = 0, after = 0;
  if ("area" in profile) {
    const { length } = schematicPlatformSize({ line: String(station.lineNumber), name: station.name }, profile.area);
    before = after = length / 2;
  }
  if (profile.ends) {
    const ends = profile.ends.map(([lng, lat]): SubwayCoordinate => [lng, lat]);
    const axis = createSubwayRouteSampler(ends, { closed: false })!;
    // 불암산·도봉산의 일부 시간표 경로는 역점에서 150m 이상 떨어진 반대편 승강장 끝에서 잘린다.
    if (partial && axis.project(projection.coordinate).offsetMeters > MAX_PLATFORM_OFFSET_METERS) return;
    // OSM 노선에 승강장 외곽 자체가 닫힌 경로로 포함된 경우에는 양쪽 긴 변 모두 같은 높이다.
    if (closed && path.every(p => axis.project(p).offsetMeters <= PLATFORM_APPROACH_METERS)) {
      return { before: sampler.totalDistanceMeters / 2, after: sampler.totalDistanceMeters / 2, rail: profile.rail };
    }
    if (Math.abs(Math.cos(sampler.sample(center).headingRadians - axis.sample(0).headingRadians)) < .7) return;
    // 정차점이 승강장 한쪽 끝일 수도 있어 양 끝을 방향별 운행 선로에 각각 투영한다.
    const offsets = ends.map(p => {
      const delta = sampler.project(p).distanceMeters - center;
      return closed ? delta - Math.round(delta / sampler.totalDistanceMeters) * sampler.totalDistanceMeters : delta;
    });
    before = Math.max(before, -Math.min(...offsets));
    after = Math.max(after, ...offsets);
  }
  const pad = PLATFORM_APPROACH_METERS + SUBWAY_TRAIN_CAR_LENGTH_METERS / 2;
  return { before: before + pad, after: after + pad, rail: profile.rail };
}

function orderedAnchors(anchors: ElevationAnchor[], length: number, closed: boolean) {
  return anchors.map(anchor => {
    const d = anchor.distance;
    if (closed && (d < 0 || d >= length)) return { ...anchor, distance: ((d % length) + length) % length };
    return anchor;
  }).sort((a, b) => a.distance - b.distance || a.offset - b.offset)
    .filter((anchor, i, sorted) => i === 0 || anchor.distance !== sorted[i - 1].distance);
}

function interpolator(controls: ElevationAnchor[], length: number, closed: boolean) {
  const first = controls[0], last = controls.at(-1);
  const points = closed && first && last ? [
    { ...last, distance: last.distance - length }, ...controls, { ...first, distance: first.distance + length },
  ] : controls;
  return (distance: number) => {
    if (!first || !last) return surfaceAltitude;
    const along = closed ? ((distance % length) + length) % length : distance;
    if (!closed && along <= first.distance) return first.altitude;
    if (!closed && along >= last.distance) return last.altitude;
    let low = 0, high = points.length - 1;
    while (high - low > 1) {
      const at = (low + high) >>> 1;
      if (points[at].distance <= along) low = at;
      else high = at;
    }
    const a = points[low], b = points[high];
    return a.altitude + (b.altitude - a.altitude) * (along - a.distance) / (b.distance - a.distance);
  };
}

function levelPlatforms(anchors: ElevationAnchor[], length: number, closed: boolean, baselineAt: (d: number) => number) {
  return anchors.flatMap((anchor, index) => {
    const platform = anchor.platform;
    if (!platform) return [anchor];
    const points: ElevationAnchor[] = [{ ...anchor, altitude: platform.rail }];
    if (closed && anchors.length === 1 && platform.before + platform.after >= length) return points;
    for (const side of [-1, 1]) {
      const adjacent = anchors[index + side];
      const wrapped = side < 0 ? anchors.at(-1)! : anchors[0];
      const gap = adjacent ? side * (adjacent.distance - anchor.distance)
        : closed ? length + side * (wrapped.distance - anchor.distance) : Infinity;
      const limit = closed ? Infinity : side < 0 ? anchor.distance : length - anchor.distance;
      // 당산처럼 플랫폼 바로 옆에 철교 고정점이 있으면 그 전에 높이를 넘겨준다.
      const flat = Math.min(side < 0 ? platform.before : platform.after, gap * .45);
      const join = Math.min(flat + GRADE_TRANSITION_METERS, gap / 2);
      const add = (reach: number, blend: number) => {
        const distance = anchor.distance + side * reach;
        const altitude = platform.rail + (baselineAt(distance) - platform.rail) * blend;
        points.push({ distance, offset: anchor.offset, altitude });
      };
      add(Math.min(flat, limit), 0);
      if (limit <= flat || join <= flat) continue;
      // 원래 종단선으로 서서히 복귀한다. 동일 보간점을 지도와 열차가 함께 사용한다.
      for (const fraction of [.25, .5, .75, 1]) {
        const reach = Math.min(flat + (join - flat) * fraction, limit);
        const t = (reach - flat) / (join - flat);
        add(reach, t * t * (3 - 2 * t));
        if (reach === limit) break;
      }
    }
    return points;
  });
}

export function createElevatedSubwayRoute(
  line: SubwayLineNumber,
  path: SubwayCoordinate[],
  closed: boolean,
  trackRanges?: TrackRange[],
  terminalExtensionMeters = 0,
) {
  const sampler = createSubwayRouteSampler(path, { closed, trackRanges, curve: routeCurve(line, path), terminalExtensionMeters });
  if (!sampler) return undefined;
  const projectedStations = SEOUL_SUBWAY_OSM_NETWORK.stations.filter(station => station.lineNumber === line).flatMap(station => {
    const projected = sampler.project([station.longitude, station.latitude]);
    const { distanceMeters: distance, offsetMeters: offset } = projected;
    const platform = platformSpan(station, sampler, projected, path, closed);
    const near = offset <= MAX_STATION_OFFSET_METERS;
    if (!near && !platform) return [];
    const surveyedRail = measuredAltitudes[station.id];
    // 실측 고가역 사이의 구배도 같은 지반 기준을 쓴다. 층수 추정치는 역 밖의 관측점이 아니다.
    const altitude = surveyedRail === undefined ? undefined : platform?.rail ?? surveyedRail;
    return [{ distance, offset, altitude, platform }];
  });
  const measured = projectedStations.flatMap(station => station.altitude === undefined ? [] : [{ ...station, altitude: station.altitude }]);
  const anchors: ElevationAnchor[] = [...measured];
  if (measured.length && !closed) {
    const first = Math.min(...measured.map(station => station.distance));
    const last = Math.max(...measured.map(station => station.distance));
    const near = projectedStations.filter(station => station.offset <= MAX_STATION_OFFSET_METERS);
    const before = near.filter(station => station.distance < first).sort((a, b) => b.distance - a.distance)[0];
    const after = near.filter(station => station.distance > last).sort((a, b) => a.distance - b.distance)[0];
    // 관측이 없는 연장 구간은 가장 가까운 미측정 역에서 중립 높이로 이어준다.
    for (const end of [before, after]) {
      if (end) anchors.push({ ...end, altitude: surfaceAltitude });
    }
  }
  if (line === 2) {
    for (const { coordinate, altitude } of bridgeAnchors) {
      const { distanceMeters, offsetMeters } = sampler.project(coordinate);
      if (offsetMeters <= 24) anchors.push({ distance: distanceMeters, altitude, offset: offsetMeters });
    }
  }

  const length = sampler.totalDistanceMeters;
  const base = orderedAnchors(anchors, length, closed);
  const baselineAt = interpolator(base, length, closed);
  if (!projectedStations.some(s => s.platform)) return { ...sampler, elevationAt: baselineAt, controls: base };
  const modeled = projectedStations.flatMap(s => s.platform && s.altitude === undefined ? [{ ...s, altitude: s.platform.rail }] : []);
  const centers = orderedAnchors([...base, ...modeled], length, closed);
  const controls = orderedAnchors(levelPlatforms(centers, length, closed, baselineAt), length, closed);
  return { ...sampler, elevationAt: interpolator(controls, length, closed), controls };
}

export function createElevatedSubwayPath(line: SubwayLineNumber, path: SubwayCoordinate[]) {
  const first = path[0];
  const last = path.at(-1);
  const closed = first?.[0] === last?.[0] && first?.[1] === last?.[1];
  const route = createElevatedSubwayRoute(line, path, closed);
  const vertices: ElevatedSubwayCoordinate[] = [];
  const sourceIndices: number[] = [];
  let controlIndex = 0;
  const curve=routeCurve(line,path);
  for (let i = 0; i < curve.points.length; i++) {
    const distance=curve.measures[i];
    // 보정점이 늘어도 운영 구간 경계는 원래 OSM 꼭짓점을 가리켜야 한다.
    if (route) while (controlIndex < route.controls.length && route.controls[controlIndex].distance < distance) {
      const control = route.controls[controlIndex++];
      vertices.push([...route.sample(control.distance).coordinate, control.altitude]);
    }
    if (route?.controls[controlIndex]?.distance === distance) controlIndex++;
    sourceIndices.push(vertices.length);
    vertices.push([...curve.points[i], route?.elevationAt(distance) ?? surfaceAltitude]);
  }
  return { vertices, sourceIndices:curve.sourceIndices.map(i=>sourceIndices[i]) };
}
