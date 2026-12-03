import { classifyRings, VectorTile } from "@mapbox/vector-tile";
import { fromVectorTileJs, type VectorTileFeatureLike } from "@maplibre/vt-pbf";
import Pbf from "pbf";
import { buildingTileBounds, type BuildingFootprint } from "./station-building-footprints";

type Ring = ReturnType<VectorTileFeatureLike["loadGeometry"]>[number];

function ringArea(ring: Ring) {
  let twiceArea = 0;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i];
    twiceArea += a.x * b.y - a.y * b.x;
  }
  return Math.abs(twiceArea) / 2;
}

function ringBounds(ring: Ring) {
  let west = Infinity, north = Infinity, east = -Infinity, south = -Infinity;
  for (const point of ring) {
    west = Math.min(west, point.x);
    north = Math.min(north, point.y);
    east = Math.max(east, point.x);
    south = Math.max(south, point.y);
  }
  return [west, north, east, south];
}

export function splitBuildings(bytes: ArrayBuffer, tileX: number, tileY: number, footprints: readonly BuildingFootprint[]) {
  const tile = new VectorTile(new Pbf(new Uint8Array(bytes)));
  const layer = tile.layers.building;
  if (!layer) return bytes;
  const targets = footprints.map(target => ({
    ...target,
    box: buildingTileBounds(target.bounds).map((coordinate, i) =>
      (coordinate - (i % 2 ? tileY : tileX)) * layer.extent),
  }));
  const parts: VectorTileFeatureLike[] = [];
  let changed = false;
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    if (feature.type !== 3) { parts.push(feature); continue; }
    const untouched: Ring[] = [];
    const tagged: VectorTileFeatureLike[] = [];
    const attrs = { type: feature.type, extent: feature.extent, properties: feature.properties };
    for (const polygon of classifyRings(feature.loadGeometry())) {
      const bounds = ringBounds(polygon[0]);
      const area = (bounds[2] - bounds[0]) * (bounds[3] - bounds[1]);
      const matches = targets.filter(target => {
        // 원본 역사와 사진 외관의 기존 허용 오차를 각각 적용한다.
        const tolerance = (target.shell ? 2.5 : 1.31) * layer.extent / 4096;
        if (bounds.some((value, j) => Math.abs(value - target.box[j]) > tolerance)) return false;
        const holes = target.shell ? polygon.slice(1).reduce((sum, ring) => sum + ringArea(ring), 0) : 0;
        return area > 0 && Math.abs((ringArea(polygon[0]) - holes) / area - target.occupancy) < .04;
      });
      if (!matches.length) {
        untouched.push(...polygon);
        continue;
      }
      const properties = { ...feature.properties };
      for (const target of matches) properties[target.tag] = true;
      tagged.push({ ...attrs, id: undefined, properties, loadGeometry: () => polygon });
    }
    if (!tagged.length) { parts.push(feature); continue; }
    changed = true;
    // 타일의 ID는 서로 먼 역과 일반 건물까지 합친 MultiPolygon 전체를 가리킬 수 있다.
    if (untouched.length) parts.push({ ...attrs, id: feature.id, loadGeometry: () => untouched });
    else if (tagged.length === 1) tagged[0].id = feature.id;
    parts.push(...tagged);
  }
  if (!changed) return bytes;
  return new Uint8Array(fromVectorTileJs({ layers: { ...tile.layers, building: {
    name: layer.name, version: layer.version, extent: layer.extent, length: parts.length, feature: i => parts[i],
  } } })).buffer;
}

export function splitBuilding(bytes: ArrayBuffer, tileX: number, tileY: number, bounds: readonly number[], occupancy: number, tag: string) {
  return splitBuildings(bytes, tileX, tileY, [{ bounds, occupancy, tag }]);
}

export function splitJayangBuilding(bytes: ArrayBuffer) {
  return splitBuilding(bytes, 13974, 6346, [127.0662686, 37.5308052, 127.0671917, 37.5323014], .33, "jayang_exterior");
}
