import { stationById, type CapitalStation } from "../subway/capital-network";
import { SEOUL_SUBWAY_OSM_NETWORK } from "../subway/osm-subway-network";
import { facilityStationIds, type visibleFacilities } from "../subway/station-facilities";
import type { StationSolids } from "../subway/station-map-geometry";
import { stationMapLevel } from "../subway/station-map-level";
import type { StationPlacement } from "../subway/station-map-placements";
import { registeredPlatforms } from "../subway/station-public-metrics";
import { trackRanges, type TrackPosition } from "../subway/track-position";
import tunnelStops from "./data/tunnel-stops.json";
import type { GroundEntrance, GroundState } from "./ground-state";

// 바닥을 깐 화면에서 역사 입체를 고르는 규칙. 지표에 실제로 있는 것(출입구, 캐노피, 역사 건물)만 남긴다.

type Solid = StationSolids["features"][number];
type Facilities = ReturnType<typeof visibleFacilities>;

const tunnelled: Record<string, unknown> = tunnelStops.stations;
const buried = new Map<string, boolean>();

/** 역에서 이 거리(m) 안에 선로 꼭짓점이 있어야 그 구간의 구조를 역의 것으로 본다. */
const TRACK_REACH = 40;

/** 1~9호선 역이 터널 선로 위에 있는지. 선로 구조 자료(track-positions.json)에서 역에 가장 가까운 꼭짓점으로 들어오는 구간을 본다. */
function onTunnelTrack(id: string) {
  const station = stationById.get(id), route = station && SEOUL_SUBWAY_OSM_NETWORK.routes.find(candidate => String(candidate.lineNumber) === station.line);
  if (!station || !route) return false;
  const east = 111320 * Math.cos(station.latitude * Math.PI / 180);
  let nearest = TRACK_REACH, position: TrackPosition = "unknown";
  for (const [index, path] of route.pathSegments.entries()) {
    const ranges = trackRanges.network[route.lineNumber]?.[index];
    if (ranges?.at(-1)?.[0] !== path.length - 1) continue;
    for (const [vertex, [longitude, latitude]] of path.entries()) {
      const distance = Math.hypot((longitude - station.longitude) * east, (latitude - station.latitude) * 110950);
      if (distance >= nearest) continue;
      nearest = distance;
      position = ranges.find(([end]) => end >= Math.max(1, vertex))?.[1] ?? "unknown";
    }
  }
  return position === "underground";
}

/**
 * 승강장이 땅속에 있는 역인지. 실측 깊이, 등록된 승강장 층, 터널 선로 위의 정차 위치(data/tunnel-stops.json)나 터널 구간(1~9호선) 순으로 본다.
 * 어느 근거도 없으면 지하로 보지 않아 기존 절개 모형이 그대로 남는다.
 */
export function buriedStation(id: string) {
  const cached = buried.get(id);
  if (cached !== undefined) return cached;
  const level = stationMapLevel(id), floors = registeredPlatforms.stations[id]?.levels;
  const below = !level.elevated && (level.actual !== undefined ? level.actual < 0
    : floors?.length ? floors.every(floor => floor < 0) : id in tunnelled || onTunnelTrack(id));
  buried.set(id, below);
  return below;
}

/** 화면 안의 지하 역. 바닥이 깔리면 지표에 펼친 절개 모형과 승강장, 내부 모형을 내린다. */
export function sunkStations(stations: CapitalStation[]) {
  return new Set(stations.filter(station => buriedStation(station.id)).map(station => station.id));
}

/** 지하 역의 입체 가운데 지표에 실제로 있는 것. facility는 출입구에 딸린 입체에만 붙는다. */
export function surfaceSolid(feature: Solid) {
  const { part, facility } = feature.properties;
  return Boolean(facility) || part.startsWith("building:") || part.startsWith("station-roof:") || part.startsWith("station-wall:");
}

/**
 * 다시 놓인 출입구의 입체를 그 자리로 옮긴다. from은 원래 출입구 점, bearing은 입체를 만든 역의 방위각이다.
 * 상자는 역 방위각을 따르던 계단 변이 seat.bearing을 향하도록 돌리고, 실측 캐노피 외곽은 이미 실제 방향이라 돌리지 않고 옮기기만 한다.
 */
export function reseatSolid(feature: Solid, from: [number, number], seat: GroundEntrance, bearing: number): Solid {
  // 상자는 반 바퀴 돌려도 같은 모양이라 가까운 쪽으로만 돌린다.
  const delta = feature.properties.part.startsWith("canopy:") ? 0 : (((seat.bearing - bearing) % 180) + 270) % 180 - 90;
  const turn = delta * Math.PI / 180, sin = Math.sin(turn), cos = Math.cos(turn), east = 111320 * Math.cos(from[1] * Math.PI / 180);
  const coordinates = feature.geometry.coordinates.map(ring => ring.map(([lng, lat]) => {
    const e = (lng - from[0]) * east, n = (lat - from[1]) * 111320;
    return [seat.point[0] + (e * cos + n * sin) / east, seat.point[1] + (n * cos - e * sin) / 111320];
  }));
  return { ...feature, geometry: { ...feature.geometry, coordinates } };
}

/** 지하 역의 배치 모형은 지표에 놓이는 것만 남기고, 출입구에 묶인 모형은 다시 놓인 출입구를 따라 옮긴다. */
export function surfacePlacements(items: StationPlacement[], sunk: boolean, ground: GroundState) {
  let changed = false;
  const kept: StationPlacement[] = [];
  for (const item of items) {
    if (sunk && !item.exitId && !item.buildingWay && !item.fixed) { changed = true; continue; }
    const seat = item.exitId ? ground.entrances.get(item.exitId) : undefined;
    if (seat) { kept.push({ ...item, anchor: seat.point }); changed = true; } else kept.push(item);
  }
  return changed ? kept : items;
}

/** 지하 역의 승강장 면은 절개 모형과 함께 내리고, 출입구 점은 다시 놓인 자리로 옮긴다. */
export function surfaceFacilities(facilities: Facilities, sunk: ReadonlySet<string>, ground: GroundState): Facilities {
  let changed = false;
  const features: Facilities["features"] = [];
  for (const feature of facilities.features) {
    const seat = feature.geometry.type === "Point" ? ground.entrances.get(feature.properties.osm) : undefined;
    if (feature.properties.kind === "platform" && facilityStationIds(feature).every(id => sunk.has(id))) changed = true;
    else if (seat) { features.push({ ...feature, geometry: { type: "Point", coordinates: seat.point } }); changed = true; }
    else features.push(feature);
  }
  return changed ? { ...facilities, features } : facilities;
}
