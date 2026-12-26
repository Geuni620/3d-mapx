// 버스 노선 모양을 바닥 자료의 차도에 맞춰, 버스가 달릴 차로를 따라가는 선을 조각으로 만든다.
// 사용법: node scripts/generate-bus-lanes.mjs [--bbox=서,남,동,북] [바닥 자료 폴더]
// 바닥 자료 조각(scripts/generate-ground-tiles.mjs의 출력)과 버스 노선 모양(src/features/travel-time/data/bus-shapes.json.gz)을 읽어
// <바닥 자료 폴더>/bus-lanes/<x>-<y>.json.gz와 index.json을 쓴다. 바닥 자료를 다시 만들면 이 스크립트도 다시 돌린다.
// --bbox를 주면 그 범위에 걸친 조각만 만든다(확인용).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { LANE_OVERLAP, LANE_TILE_ZOOM, packStretch } from "../src/features/ground-spike/bus-lane-codec.ts";
import { buildRoadIndex, matchPath, onCarriageway } from "../src/features/ground-spike/bus-lane-match.ts";
import { busLaneOf } from "../src/features/ground-spike/ground-roads.ts";
import { TILE_UNITS, TILE_ZOOM, mercatorMeters, mercatorOf } from "../src/features/ground-spike/ground-tile-codec.ts";

const ROOT = new URL("../", import.meta.url);
const args = process.argv.slice(2), bboxArg = args.find(arg => arg.startsWith("--bbox=")), dirArg = args.find(arg => !arg.startsWith("--"));
const TILES = dirArg ? new URL(dirArg.replace(/\/?$/, "/"), `file://${process.cwd()}/`) : new URL("public/ground-tiles/", ROOT);
const OUT = new URL("bus-lanes/", TILES);
const SHAPES = new URL("src/features/travel-time/data/bus-shapes.json.gz", ROOT);
const BBOX = bboxArg ? bboxArg.slice(7).split(",").map(Number) : null;
if (TILE_ZOOM !== LANE_TILE_ZOOM) throw new Error("바닥 자료와 버스 차로 자료의 조각 단계가 다릅니다.");

const SCALE = 2 ** TILE_ZOOM;
/** 평면 좌표의 원점과 축척. 버스 레이어의 좌표(bus-motion.ts의 motionOrigin)와 같은 자리에서 잰다. */
const [ORIGIN_X, ORIGIN_Y] = mercatorOf(127, 37.5), FRAME = mercatorMeters(37.5);
/** 길 위의 실제 1m가 평면에서 몇 m인지. 메르카토르는 위도가 높을수록 늘어난다. */
const stretchAt = my => FRAME / mercatorMeters(Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180 / Math.PI);
/** 큰길에 주는 덤(m). 노선 모양이 큰길과 옆 골목 사이에 있으면 큰길을 고른다. */
const MAJOR_BONUS = 6;
/** 가운데 버스 차로에 주는 덤(m). 노선 모양은 대개 길 한가운데를 지나므로, 가운데 버스 차로가 있는 곳에서는 그 차로를 고른다. */
const MEDIAN_BONUS = 10;
/** 버스 옆면이 차도 가장자리를 넘는지 볼 때 쓰는 버스 반폭(m). */
const BUS_HALF_WIDTH = 1.25;
const EARTH_RADIUS = 6_371_008.8, RADIANS = Math.PI / 180;
/** 범위 밖으로 나간 길의 점도 번호가 겹치지 않게 더하는 여유(조각 좌표 단위, 약 60km). */
const NODE_PAD = 4194304;
/** 전후를 견줄 때 선을 따라 찍는 간격(m). */
const CHECK_STEP = 5;

const started = Date.now(), lap = label => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s ${label}`);
const gunzipJson = url => JSON.parse(gunzipSync(readFileSync(url)).toString("utf8"));

// 버스 레이어(prepareBusPaths)가 노선 위 거리를 재는 방식과 같아야 한다.
function haversine(lon0, lat0, lon1, lat1) {
  const dLat = (lat1 - lat0) * RADIANS, dLon = (lon1 - lon0) * RADIANS;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat0 * RADIANS) * Math.cos(lat1 * RADIANS) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(Math.min(1, h)));
}

// ---- 도로 ----
function loadRoads() {
  const listed = JSON.parse(readFileSync(new URL("index.json", TILES), "utf8"));
  let names = listed.tiles;
  if (BBOX) {
    // 범위 둘레의 길까지 읽어야 범위 안의 노선이 제대로 맞는다.
    const [x0, y1] = mercatorOf(BBOX[0], BBOX[1]), [x1, y0] = mercatorOf(BBOX[2], BBOX[3]);
    names = names.filter(name => {
      const [x, y] = name.split("-").map(Number);
      return x >= Math.floor(x0 * SCALE) - 1 && x <= Math.floor(x1 * SCALE) + 1 && y >= Math.floor(y0 * SCALE) - 1 && y <= Math.floor(y1 * SCALE) + 1;
    });
  }
  const tiles = names.map(name => name.split("-").map(Number));
  const west = Math.min(...tiles.map(tile => tile[0])) * TILE_UNITS, north = Math.min(...tiles.map(tile => tile[1])) * TILE_UNITS;
  const seen = new Set(), ways = [];
  for (const [x, y] of tiles) {
    for (const item of gunzipJson(new URL(`${x}-${y}.json.gz`, TILES)).e) {
      if (!item.g || !item.t?.highway) continue;
      const count = item.g.length / 2, line = [], nodes = [];
      let u = 0, v = 0;
      for (let i = 0; i < count; i++) {
        u += item.g[i * 2]; v += item.g[i * 2 + 1];
        const gx = x * TILE_UNITS + u, gy = y * TILE_UNITS + v;
        // 조각마다 같은 격자로 좌표를 줄였으므로 같은 점은 어느 조각에서나 같은 정수다. 길이 만나는 점을 이 값으로 알아본다.
        nodes.push((gx - west + NODE_PAD) * 33554432 + (gy - north + NODE_PAD));
        line.push([(gx / TILE_UNITS / SCALE - ORIGIN_X) * FRAME, (gy / TILE_UNITS / SCALE - ORIGIN_Y) * FRAME]);
      }
      // 길은 걸친 조각마다 통째로 실려 있다.
      const key = `${nodes[0]}:${nodes[count - 1]}:${count}:${item.t.highway}`;
      if (seen.has(key)) continue;
      const placed = item.r ? { lanes: item.r[0], flip: item.r[1] === 1, v0: item.r[2] / 100, chain: item.r[3] } : undefined;
      const lane = busLaneOf(item.t, line, placed);
      if (!lane) continue;
      seen.add(key);
      const stretch = stretchAt((y + v / TILE_UNITS) / SCALE);
      ways.push({
        points: Float64Array.from(lane.line.flat()), nodes,
        forward: lane.forward * stretch, backward: lane.backward * stretch, forwardInner: lane.forwardInner * stretch, backwardInner: lane.backwardInner * stretch,
        half: lane.half * stretch, fillet: lane.fillet * stretch, bonus: lane.median ? MEDIAN_BONUS : lane.major ? MAJOR_BONUS : 0, median: lane.median,
        forwardPass: lane.forwardPass, backwardPass: lane.backwardPass, forwardInnerPass: lane.forwardInnerPass, backwardInnerPass: lane.backwardInnerPass,
      });
    }
  }
  return ways;
}

// ---- 노선 ----
function tileOf(x, y) {
  return Math.floor((x / FRAME + ORIGIN_X) * SCALE) * 65536 + Math.floor((y / FRAME + ORIGIN_Y) * SCALE);
}

const ways = loadRoads(); lap(`길 ${ways.length}개`);
const index = buildRoadIndex(ways); lap(`선분 ${index.ax.length}개, 격자 ${index.columns}×${index.rows}`);
const shapesBytes = readFileSync(SHAPES), shapes = JSON.parse(gunzipSync(shapesBytes).toString("utf8"));
const wanted = BBOX && (() => {
  const [x0, y1] = mercatorOf(BBOX[0], BBOX[1]), [x1, y0] = mercatorOf(BBOX[2], BBOX[3]);
  return { x0: Math.floor(x0 * SCALE), x1: Math.floor(x1 * SCALE), y0: Math.floor(y0 * SCALE), y1: Math.floor(y1 * SCALE) };
})();

const tiles = new Map();
let shapeVertices = 0;
for (const shape of shapes.shapes) shapeVertices += shape[1].length / 2;
const totals = { patterns: 0, meters: 0, samples: 0, matched: 0, switches: 0, checked: 0, onBefore: 0, onAfter: 0, vertices: 0, fast: 0, sharp: 0, passable: 0 };
for (const [pattern, deltas, anchors] of shapes.shapes) {
  const count = deltas.length / 2;
  if (count < 2) continue;
  const points = new Float64Array(count * 2), along = new Float64Array(count);
  let lon = 0, lat = 0, previousLon = 0, previousLat = 0, inside = !wanted;
  for (let i = 0; i < count; i++) {
    lon += deltas[i * 2]; lat += deltas[i * 2 + 1];
    const [mx, my] = mercatorOf(lon / 1e5, lat / 1e5);
    points[i * 2] = (mx - ORIGIN_X) * FRAME; points[i * 2 + 1] = (my - ORIGIN_Y) * FRAME;
    if (i) along[i] = along[i - 1] + haversine(previousLon / 1e5, previousLat / 1e5, lon / 1e5, lat / 1e5);
    previousLon = lon; previousLat = lat;
    if (wanted && !inside) { const tx = Math.floor(mx * SCALE), ty = Math.floor(my * SCALE); inside = tx >= wanted.x0 && tx <= wanted.x1 && ty >= wanted.y0 && ty <= wanted.y1; }
  }
  if (!inside) continue;
  // 버스 레이어는 첫 정류장을 0으로 놓고 거리를 잰다.
  const origin = along[anchors[0]] || 0;
  if (origin) for (let i = 0; i < count; i++) along[i] -= origin;
  const path = matchPath(index, points, along, tileOf), size = path.stamps.length;
  totals.patterns++; totals.samples += path.samples; totals.matched += path.matched; totals.switches += path.switches;
  const counted = i => {
    if (!wanted) return true;
    const tile = tileOf(path.raw[i * 2], path.raw[i * 2 + 1]), x = Math.floor(tile / 65536), y = tile % 65536;
    return x >= wanted.x0 && x <= wanted.x1 && y >= wanted.y0 && y <= wanted.y1;
  };

  // 선을 따라 고르게 찍어 전후를 견준다. 차도 안이었는지, 한 구간에서 지나치게 빨리 가거나 날카롭게 꺾이는지.
  for (let i = 1; i < size; i++) {
    if (!counted(i)) continue;
    totals.vertices++;
    const dx = path.points[i * 2] - path.points[i * 2 - 2], dy = path.points[i * 2 + 1] - path.points[i * 2 - 1], drawn = Math.hypot(dx, dy), gone = path.stamps[i] - path.stamps[i - 1];
    totals.meters += gone;
    if (path.pass[i - 1]) totals.passable += gone;
    for (let k = 0, steps = Math.max(1, Math.round(gone / CHECK_STEP)); k < steps; k++) {
      const t = (k + 0.5) / steps;
      totals.checked++;
      totals.onBefore += Number(onCarriageway(index, path.raw[i * 2 - 2] + (path.raw[i * 2] - path.raw[i * 2 - 2]) * t, path.raw[i * 2 - 1] + (path.raw[i * 2 + 1] - path.raw[i * 2 - 1]) * t, BUS_HALF_WIDTH));
      totals.onAfter += Number(onCarriageway(index, path.points[i * 2 - 2] + dx * t, path.points[i * 2 - 1] + dy * t, BUS_HALF_WIDTH));
    }
    if (gone > 0.5 && drawn / gone > 1.6) totals.fast++;
    if (i > 1 && drawn > 0.5) {
      const ex = path.points[i * 2 - 2] - path.points[i * 2 - 4], ey = path.points[i * 2 - 1] - path.points[i * 2 - 3], before = Math.hypot(ex, ey);
      if (before > 0.5 && (dx * ex + dy * ey) / (drawn * before) < 0.5) totals.sharp++;
    }
  }

  // 받은 모양의 자리가 속한 조각마다 토막을 나눠 싣는다. 앞뒤로 조금 겹쳐 싣는다.
  for (let from = 0; from < size;) {
    const tile = tileOf(path.raw[from * 2], path.raw[from * 2 + 1]);
    let to = from;
    while (to + 1 < size && tileOf(path.raw[to * 2 + 2], path.raw[to * 2 + 3]) === tile) to++;
    let a = from, b = to;
    while (a > 0 && path.stamps[from] - path.stamps[a] < LANE_OVERLAP) a--;
    while (b < size - 1 && path.stamps[b] - path.stamps[to] < LANE_OVERLAP) b++;
    const x = Math.floor(tile / 65536), y = tile % 65536;
    if ((!wanted || (x >= wanted.x0 && x <= wanted.x1 && y >= wanted.y0 && y <= wanted.y1)) && b > a) {
      const mercator = new Float64Array((b - a + 1) * 2);
      for (let i = a; i <= b; i++) { mercator[(i - a) * 2] = path.points[i * 2] / FRAME + ORIGIN_X; mercator[(i - a) * 2 + 1] = path.points[i * 2 + 1] / FRAME + ORIGIN_Y; }
      const name = `${x}-${y}`, list = tiles.get(name) ?? tiles.set(name, []).get(name);
      list.push(packStretch(x, y, pattern, path.stamps.subarray(a, b + 1), mercator, path.pass.subarray(a, b + 1)));
    }
    from = to + 1;
  }
}
lap(`노선 ${totals.patterns}개`);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
let bytes = 0, largest = 0;
const names = [...tiles.keys()].sort((p, q) => { const [px, py] = p.split("-").map(Number), [qx, qy] = q.split("-").map(Number); return px - qx || py - qy; });
for (const name of names) {
  // 압축 결과가 시각에 좌우되지 않게 한다(gzip 머리의 mtime은 Node가 0으로 둔다).
  const packed = gzipSync(JSON.stringify({ v: 2, p: tiles.get(name) }), { level: 9 });
  writeFileSync(new URL(`${name}.json.gz`, OUT), packed);
  bytes += packed.length; largest = Math.max(largest, packed.length);
}
const share = (part, whole) => +(100 * part / Math.max(1, whole)).toFixed(1);
const report = {
  patterns: totals.patterns, kilometers: Math.round(totals.meters / 1000), vertices: totals.vertices,
  // 범위를 좁힌 때는 범위 밖의 길을 읽지 않아 노선 전체로 센 값이 뜻이 없다.
  matchedShare: BBOX ? null : share(totals.matched, totals.samples), switchesPer100km: BBOX ? null : +(totals.switches / (totals.meters / 100000)).toFixed(1),
  onCarriagewayBefore: share(totals.onBefore, totals.checked), onCarriagewayAfter: share(totals.onAfter, totals.checked),
  fastPer100km: +(totals.fast / (totals.meters / 100000)).toFixed(2), sharpPer100km: +(totals.sharp / (totals.meters / 100000)).toFixed(2),
  // 앞지르기를 시작해도 되는(옆 차로가 넉넉히 이어진) 구간의 비율.
  passableShare: share(totals.passable, totals.meters),
};
writeFileSync(new URL("index.json", OUT), JSON.stringify({
  // 버스망이 바뀌면 노선 번호와 거리가 달라진다. 읽는 쪽(bus-lane-worker.ts)이 같은 노선 모양으로 만든 자료인지 source로 견준다.
  source: { network: shapes.networkSha256, shapes: shapes.shapes.length, vertices: shapeVertices },
  shapesSha256: createHash("sha256").update(shapesBytes).digest("hex"),
  zoom: LANE_TILE_ZOOM, bbox: BBOX, report, tiles: names,
}) + "\n");
console.log(JSON.stringify(report));
console.log(JSON.stringify({ tiles: names.length, megabytes: +(bytes / 1048576).toFixed(1), largestKilobytes: Math.round(largest / 1024) }));
lap("끝");
