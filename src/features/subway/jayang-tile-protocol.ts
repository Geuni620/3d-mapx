import { addProtocol, type RequestTransformFunction } from "maplibre-gl";
import shellIndex from "./data/elevated-station-shells.json";
import fragments from "./data/native-station-fragments.json";
import { buildingTileBounds, STATION_SHELL_PROPERTY, ungilsanCanopy, type BuildingFootprint } from "./station-building-footprints";
import { stationSites } from "./station-sites";

const scheme = "mapx-jayang";
const tileUrl = /^https:\/\/tiles\.openfreemap\.org\/planet\/[^/]+\/14\/(\d+)\/(\d+)\.pbf(?:\?[^#]*)?$/;
const byTile = new Map<string, BuildingFootprint[]>();

function add(x: number, y: number, target: BuildingFootprint) {
  const key = x + "/" + y;
  const group = byTile.get(key);
  if (group) group.push(target);
  else byTile.set(key, [target]);
}

function indexFootprint(target: BuildingFootprint) {
  const [west, north, east, south] = buildingTileBounds(target.bounds);
  for (let x = Math.floor(west); x <= Math.floor(east); x++) {
    for (let y = Math.floor(north); y <= Math.floor(south); y++) add(x, y, target);
  }
}

for (const site of stationSites) {
  if (["building", "elevated", "viaduct"].includes(site.kind)) {
    indexFootprint({ bounds: site.bounds, occupancy: site.occupancy, tag: site.key + "_exterior" });
  }
}
const shells = new Set(shellIndex.map(shell => shell.osm));
indexFootprint(ungilsanCanopy);
for (const shell of shellIndex) {
  indexFootprint({ ...shell, shell: shell.osm, tag: STATION_SHELL_PROPERTY });
}
for (const fragment of fragments) {
  if (shells.has(fragment.shell)) add(fragment.x, fragment.y, { ...fragment, tag: STATION_SHELL_PROPERTY });
}

export function buildingTileTargets(url: string) {
  const coord = tileUrl.exec(url);
  if (!coord) return;
  const footprints = byTile.get(coord[1] + "/" + coord[2]);
  if (footprints) return { x: Number(coord[1]), y: Number(coord[2]), footprints };
}

let registered = false;
export const transformJayangTile: RequestTransformFunction = (url, type) => {
  if (type !== "Tile" || !buildingTileTargets(url)) return { url };
  if (!registered) {
    addProtocol(scheme, async (request, controller) => {
      const original = request.url.slice(scheme.length + 3);
      const target = buildingTileTargets(original);
      if (!target) throw new Error("역사 건물 타일 주소를 확인하세요.");
      const response = await fetch(original, {
        signal: controller.signal, headers: request.headers, credentials: request.credentials,
      });
      if (!response.ok) throw new Error(`지도 타일 응답 ${response.status}`);
      let data = await response.arrayBuffer();
      try {
        const { splitBuildings } = await import("./jayang-building-tile");
        data = splitBuildings(data, target.x, target.y, target.footprints);
      } catch {
        // 새 배포본의 형식이 달라져도 원래 지도를 열 수 있어야 한다.
      }
      return { data, cacheControl: response.headers.get("Cache-Control") ?? undefined,
        expires: response.headers.get("Expires") ?? undefined };
    });
    registered = true;
  }
  return { url: `${scheme}://${url}` };
};
