import raw from "./data/station-facilities.json?raw";
import regionalRaw from "./data/regional-facilities.json?raw";
import structures from "./data/station-structures.json";
import { PolygonLayer, PathLayer, SolidPolygonLayer } from "@deck.gl/layers";
import { FillStyleExtension, type FillStyleExtensionProps } from "@deck.gl/extensions";
import type { MapTheme } from "../../app/seoul-daylight";
import { getSubwayStationAltitude } from "./subway-elevation";
import { trackLayerProps } from "./subway-paths";
import { floorColors, photosForStation } from "./station-photographs";
import edgeIndices from "./data/photo-platform-edges-2026.json";
import registeredEdgeIndices from "./data/registered-platform-edges.json";
import { floorSprites, platformFloor } from "./station-surfaces";
import { stationMapLevel } from "./station-map-level";
import { platformDisplayRings } from "./elevated-platform-tracks";

type FacilityProps = {
  kind: "platform" | "building" | "entrance";
  stations: number[];
  regional?: string[];
  interchange?: {group:number; stations:string[]};
  basis: "stop-area" | "route" | "nearby" | "reviewed" | "interchange";
  ref: string;
  osm: string;
  height?: number;
  levels?: number;
  facadeColor?: string;
};
type Facility = GeoJSON.Feature<GeoJSON.Point | GeoJSON.LineString | GeoJSON.Polygon, FacilityProps>;
const photoEdges: Record<string, number[] | undefined> = edgeIndices;
const registerEdges: Record<string, number[] | undefined> = registeredEdgeIndices;
const railSideEdges = {...registerEdges,...photoEdges};
export const platformScreenEdges = (osm: string) => railSideEdges[osm] ?? [];
const photographedBuildings = new Set(["way/210309806", "way/946455007"]);
const base: GeoJSON.FeatureCollection<Facility["geometry"], FacilityProps> & { asOf: string } = JSON.parse(raw);
const extra: { shared: Record<string,string[] | undefined>; interchange:Record<string,FacilityProps["interchange"]>; features: Facility[] } = JSON.parse(regionalRaw);
export const FACILITIES = { ...base, features: [...base.features,...extra.features].map(f => {
  const regional = extra.shared[f.properties.osm];
  const interchange = extra.interchange?.[f.properties.osm];
  return regional || interchange ? { ...f, properties:{...f.properties, ...(regional ? {regional} : {}), interchange} } : f;
}) };
export const STRUCTURES: Record<string, { floor: string; layout: string; depth: number | null; railDepth: number | null } | undefined> = structures;
const byStation = new Map<string, Facility[]>();
const emptyFacilities: Facility[] = [];
for (const feature of FACILITIES.features) {
  for (const key of new Set([...facilityStationIds(feature),...feature.properties.interchange?.stations ?? []])) {
    const list = byStation.get(key) ?? [];
    list.push(feature);
    byStation.set(key, list);
  }
}

export function stationFacilities(id: string | number) {
  return byStation.get(String(id)) ?? emptyFacilities;
}

export function hasPhotoEdges(id: string) {
  return stationFacilities(id).some(f => photoEdges[f.properties.osm]);
}
export function hasRegisteredEdges(id: string) {
  return stationFacilities(id).some(f=>registerEdges[f.properties.osm]);
}
export function facilityStationIds(f: Facility) {
  return [...f.properties.stations.map(id=>`osm-node-${id}`), ...f.properties.regional ?? []];
}
export function photographedFloorFeatures(id: string) {
  const own = new Set(photosForStation(id).map(p=>p.page));
  return stationFacilities(id).filter(f=>{
    if (f.properties.kind!=="platform" || f.geometry.type!=="Polygon" || f.properties.basis==="nearby") return false;
    const page=platformFloor(facilityStationIds(f));
    return page!==undefined && own.has(page);
  });
}
export function hasPhotographedFloor(id: string) { return photographedFloorFeatures(id).length > 0; }

export function visibleFacilities(stations: { id: string | number }[]) {
  const features = [...new Set(stations.flatMap(s => stationFacilities(s.id)))];
  return { type: "FeatureCollection" as const, features: features.map(f => {
    if (f.properties.kind === "platform" && f.geometry.type === "Polygon") {
      const coordinates = platformDisplayRings(f.properties.osm, f.geometry.coordinates);
      if (coordinates !== f.geometry.coordinates) return { ...f, geometry: { ...f.geometry, coordinates } };
    }
    if (!photographedBuildings.has(f.properties.osm) || f.properties.stations.length !== 1) return f;
    const facade = photosForStation(`osm-node-${f.properties.stations[0]}`).find(p => p.facade)?.facade;
    if (!facade) return f;
    const colors = { "rounded-glass": "#586a71", "elevated-blue": "#587d94", "green-grid": "#77a49a" };
    return { ...f, properties: { ...f.properties, facadeColor: colors[facade] } };
  }) };
}

function platformAltitude(feature: Facility) {
  const { stations, basis } = feature.properties;
  if (stations.length !== 1 || basis === "nearby") return 0;
  const key = `osm-node-${stations[0]}`;
  const fact = STRUCTURES[key];
  if (!fact || fact.depth === null) return 0;
  const rail = getSubwayStationAltitude(key);
  return rail !== undefined && fact.railDepth !== null ? rail + fact.railDepth - fact.depth : -fact.depth;
}

export function platformLayers(features: Facility[], theme: MapTheme, photograph = true, mapCutaway = false) {
  const platforms = features.filter(f => f.properties.kind === "platform");
  const fill: [number, number, number, number] = theme === "dark" ? [50, 223, 202, 165] : [21, 145, 144, 170];
  const edge: [number, number, number, number] = theme === "dark" ? [168, 255, 237, 235] : [5, 87, 84, 235];
  const atHeight = (points: number[][], altitude: number) =>
    points.map(([x, y]): [number, number, number] => [x, y, altitude]);
  const altitudeOf=(f:Facility)=>mapCutaway ? stationMapLevel(facilityStationIds(f)[0]).top+.025 : platformAltitude(f);
  const screens = platforms.flatMap(f => {
    const indices = railSideEdges[f.properties.osm];
    if (!indices || f.geometry.type !== "Polygon") return [];
    const ring = f.geometry.coordinates[0];
    const baseAltitude = altitudeOf(f);
    const knownDepth = STRUCTURES[`osm-node-${f.properties.stations[0]}`]?.depth != null;
    // 높이 자료가 없는 구간에는 선만 둔다. 2.1m 띠는 안전문을 읽기 위한 도식 높이다.
    return indices.map(index => {
      const segment = [ring[index], ring[index+1]];
      const top = atHeight(segment, baseAltitude + (knownDepth ? 2.1 : 0));
      const face = knownDepth ? [...atHeight(segment, baseAltitude), top[1], top[0]] : null;
      return { top, face };
    });
  });
  const floors = photograph ? platforms.flatMap(f => {
    if (f.properties.basis==="nearby" || f.geometry.type!=="Polygon") return [];
    const page = platformFloor(facilityStationIds(f));
    return page ? [{ page,polygon:f.geometry.coordinates.map(ring=>atHeight(ring,altitudeOf(f))) }] : [];
  }) : [];
  return [
    new PolygonLayer({
      ...trackLayerProps, id: "passenger-platform-areas",
      data: platforms.flatMap(f => {
        if (f.geometry.type !== "Polygon") return [];
        const p = f.properties;
        const finish = photograph && p.stations.length === 1 && p.basis !== "nearby"
          ? photosForStation(`osm-node-${p.stations[0]}`).find(photo => photo.platform?.floor)?.platform?.floor : undefined;
        const color = finish ? Number.parseInt(floorColors[finish].slice(1), 16) : undefined;
        const tint: [number, number, number, number] = color === undefined ? fill : [color >> 16, (color >> 8) & 255, color & 255, 232];
        return [{ polygon: f.geometry.coordinates.map(ring => atHeight(ring, altitudeOf(f))), tint }];
      }),
      getPolygon: row => row.polygon, getFillColor: row => row.tint, getLineColor: edge,
      lineWidthUnits: "pixels", getLineWidth: 1, stroked: true, filled: true,
    }),
    new PathLayer({
      ...trackLayerProps, id: "passenger-platform-lines",
      data: platforms.flatMap(f => f.geometry.type === "LineString" ? [atHeight(f.geometry.coordinates, altitudeOf(f))] : []),
      getPath: path => path, getColor: edge, widthUnits: "pixels", getWidth: 2,
    }),
    new PolygonLayer<typeof floors[number], FillStyleExtensionProps<typeof floors[number]>>({
      ...trackLayerProps,id:"passenger-photographed-floors",data:floors,getPolygon:d=>d.polygon,
      filled:true,stroked:false,getFillColor:[255,255,255,255],pickable:false,
      extensions:[...trackLayerProps.extensions,new FillStyleExtension({pattern:true})],
      fillPatternAtlas:"/station-surfaces-2026/platform-floors.webp",fillPatternMapping:floorSprites,
      fillPatternMask:false,getFillPattern:d=>String(d.page),getFillPatternScale:0.018,
    }),
    new SolidPolygonLayer({
      ...trackLayerProps, id: "passenger-screen-glass", _full3d: true,
      data: screens.flatMap(s => s.face ? [s.face] : []), getPolygon: face => face,
      getFillColor: [100, 164, 165, 130], pickable: false,
    }),
    new PathLayer({
      ...trackLayerProps, id: "passenger-screen-rail", data: screens,
      getPath: s => s.top, getColor: theme === "dark" ? [210, 226, 218, 220] : [60, 81, 80, 225],
      getWidth: 0.14, widthUnits: "meters", widthMinPixels: 0.8, pickable: false,
    }),
  ];
}
