import type { CapitalStation } from "./capital-network";
import { stationFacilities, STRUCTURES } from "./station-facilities";
import { canopyByEntrance } from "./station-canopies";
import { publicMetrics, registeredPlatforms } from "./station-public-metrics";
import { siteForStation } from "./station-sites";

/** 현재 호선에 연결된 공개 도형만 모은다. 출구들을 둘러싼 사각형은 건물 외곽이 아니다. */
export function stationArea(station: CapitalStation) {
  const facilities = stationFacilities(station.id);
  const site = siteForStation.get(station.id);
  const canopies = facilities.flatMap(f => {
    const canopy = canopyByEntrance.get(f.properties.osm);
    return canopy?.properties.stations.includes(station.id) ? [canopy] : [];
  });
  const polygons = facilities.filter(f => f.geometry.type === "Polygon");
  const bounds: [number,number,number,number] = [Infinity,Infinity,-Infinity,-Infinity];
  function include(point: number[]) {
    bounds[0] = Math.min(bounds[0],point[0]);
    bounds[1] = Math.min(bounds[1],point[1]);
    bounds[2] = Math.max(bounds[2],point[0]);
    bounds[3] = Math.max(bounds[3],point[1]);
  }
  for (const {geometry} of [...facilities,...canopies]) {
    if (geometry.type === "Point") include(geometry.coordinates);
    else for (const p of geometry.type === "Polygon" ? geometry.coordinates[0] : geometry.coordinates) include(p);
  }
  if (site) {
    include(site.bounds.slice(0,2));
    include(site.bounds.slice(2));
  }
  if (!Number.isFinite(bounds[0])) include([station.longitude,station.latitude]);
  const center: [number,number] = [(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2];
  const east = 111320 * Math.cos(center[1] * Math.PI/180);
  const local = ([lng,lat]: number[]): [number,number] => [(lng-center[0])*east,(lat-center[1])*111320];
  const depth = STRUCTURES[station.id]?.depth;
  const levels = registeredPlatforms.stations[station.id]?.levels;
  const level = levels?.length === 1 ? levels[0] : undefined;
  const elevation = depth != null ? -depth : level == null ? undefined : 3.5 * (level > 0 ? level-1 : level);
  const physical=Boolean(site || polygons.some(f=>f.properties.kind==="platform" || f.properties.height || f.properties.levels)
    || canopies.some(f=>f.properties.height));
  const metrics=publicMetrics.stations[station.id];
  const layout=STRUCTURES[station.id]?.layout;
  // 공표된 면적을 역의 지리적 외곽으로 전용하지 않는다. 별도 단면에서만 두 공간의 규모를 비교한다.
  const section=!physical && metrics?.hallArea && metrics.platformArea && depth!=null && depth>0 && (layout==="섬식" || layout==="상대식")
    ? {hall:metrics.hallArea,platform:metrics.platformArea,depth,layout} : undefined;
  return {station,facilities,polygons,canopies,site,bounds,center,local,elevation,depth,level,
    physical,section,hasShape: Boolean(polygons.length || canopies.length || site)};
}

export type StationArea = ReturnType<typeof stationArea>;
