// 수도권 바닥(차도·보도·횡단보도)용 OSM 자료 조각을 만든다. 사용법: node scripts/generate-ground-tiles.mjs korea.osm.pbf [출력 폴더]
// 입력은 Geofabrik 대한민국 추출본(https://download.geofabrik.de/asia/south-korea.html, ODbL)이다.
// PBF는 Node 기본 모듈만으로 읽는다. 추출본이 노드 → 길 → 관계 순으로 정렬돼 있다고 보고 두 번 훑는다.
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync, inflateSync } from "node:zlib";
import { MAJOR, MINOR, WALK, chain, defaultLanes, draftOf, grounded, halveSharedTotals, majorWay, medianLanes } from "../src/features/ground-spike/ground-roads.ts";
import { TILE_MARGIN, TILE_ZOOM, encodeTile, mercatorMeters, mercatorOf } from "../src/features/ground-spike/ground-tile-codec.ts";

const ROOT = new URL("../", import.meta.url);
const SOURCE = process.argv[2];
const OUT = process.argv[3] ? new URL(process.argv[3].replace(/\/?$/, "/"), `file://${process.cwd()}/`) : new URL("public/ground-tiles/", ROOT);
// 길찾기용 도로 조각(generate-street-network.py)과 같은 범위. 1e-7도 정수로 견준다.
const WEST = 126.1e7, EAST = 128e7, SOUTH = 36.7e7, NORTH = 38.3e7;
/** 범위 밖으로 조금 나간 길도 끝까지 읽도록 노드는 이만큼(약 5km) 더 넓게 둔다. */
const NODE_PAD = 0.05e7;
/** 출입구 둘레 이 거리(m) 안의 건물 바닥을 싣는다. 출입구를 보도로 옮길 때 건물을 피하는 데 쓴다. */
const BUILDING_REACH = 80;
/** 차로 수를 둘레 길과 견줘 정할 때 한 묶음으로 보는 칸(도). 가운데 칸의 길을 둘레 여덟 칸과 함께 본다. */
const BUCKET = 0.02;

if (!SOURCE) { console.error("사용법: node scripts/generate-ground-tiles.mjs korea.osm.pbf [출력 폴더]"); process.exit(1); }

// ---- PBF 읽기 ----
let B = Buffer.alloc(0), P = 0;
function varint() {
  let b = B[P++];
  if (b < 128) return b;
  let result = b & 127, scale = 128;
  do { b = B[P++]; result += (b & 127) * scale; scale *= 128; } while (b > 127);
  return result;
}
function signed() {
  const n = varint();
  return n % 2 ? -(n + 1) / 2 : n / 2;
}
/** 메시지 한 겹을 훑는다. 길이형 필드는 (번호, 시작, 끝), 정수형은 (번호, 값)을 넘긴다. */
function scan(start, end, bytes, number) {
  P = start;
  while (P < end) {
    const key = varint(), field = Math.floor(key / 8), wire = key % 8;
    if (wire === 2) { const length = varint(), at = P; bytes?.(field, at, at + length); P = at + length; }
    else if (wire === 0) { const value = varint(); number?.(field, value); }
    else if (wire === 1) P += 8;
    else if (wire === 5) P += 4;
    else throw new Error(`알 수 없는 필드 형식 ${wire}`);
  }
}

function* blobs(path) {
  const file = openSync(path, "r"), size = fstatSync(file).size, head = Buffer.alloc(4);
  for (let offset = 0; offset < size;) {
    readSync(file, head, 0, 4, offset); offset += 4;
    const header = Buffer.alloc(head.readUInt32BE(0));
    readSync(file, header, 0, header.length, offset); offset += header.length;
    let type = "", length = 0;
    B = header;
    scan(0, header.length, (field, from, to) => { if (field === 1) type = header.toString("latin1", from, to); }, (field, value) => { if (field === 3) length = value; });
    const blob = Buffer.alloc(length);
    readSync(file, blob, 0, length, offset); offset += length;
    let raw, packed;
    B = blob;
    scan(0, length, (field, from, to) => { if (field === 1) raw = blob.subarray(from, to); else if (field === 3) packed = blob.subarray(from, to); });
    if (!raw && !packed) throw new Error("zlib이 아닌 압축은 읽지 못합니다.");
    yield { type, data: raw ?? inflateSync(packed) };
  }
  closeSync(file);
}

/** 자료 블록 하나를 풀어 문자열표와 묶음들의 자리를 돌려준다. */
function openBlock(data) {
  const texts = [], groups = [];
  let granularity = 100, latOffset = 0, lonOffset = 0;
  B = data;
  scan(0, data.length, (field, from, to) => {
    if (field === 2) groups.push([from, to]);
    else if (field === 1) { const keep = P; scan(from, to, (_, a, b) => texts.push([a, b])); P = keep; }
  }, (field, value) => { if (field === 17) granularity = value; else if (field === 19) latOffset = value; else if (field === 20) lonOffset = value; });
  const cache = Array.from({ length: texts.length });
  const text = index => cache[index] ??= data.toString("utf8", texts[index][0], texts[index][1]);
  return { groups, text, unit: granularity / 100, latOffset: latOffset / 100, lonOffset: lonOffset / 100 };
}

/** 읽는 자리가 아직 end 앞인지. 읽는 자리(P)는 varint()가 옮긴다. */
const unread = end => P < end;

function packedInts(from, to, read) {
  const out = [];
  P = from;
  while (unread(to)) out.push(read());
  return out;
}

// ---- 1차: 관계에서 필요한 길 번호를 모은다 ----
const plazaRelations = [], buildingRelations = [], memberWays = new Map();
let timestamp = 0;
function readRelations() {
  for (const { type, data } of blobs(SOURCE)) {
    if (type === "OSMHeader") {
      B = data;
      scan(0, data.length, undefined, (field, value) => { if (field === 32) timestamp = value; });
      continue;
    }
    const block = openBlock(data);
    for (const [from, to] of block.groups) {
      // 묶음의 첫 필드가 관계(4번)일 때만 푼다.
      if (data[from] !== 0x22) continue;
      const relations = [];
      B = data;
      scan(from, to, (field, a, b) => { if (field === 4) relations.push([a, b]); });
      for (const [a, b] of relations) {
        let keys = [], values = [], roles = [], members = [], types = [];
        scan(a, b, (field, s, e) => {
          const keep = P;
          if (field === 2) keys = packedInts(s, e, varint);
          else if (field === 3) values = packedInts(s, e, varint);
          else if (field === 8) roles = packedInts(s, e, varint);
          else if (field === 9) members = packedInts(s, e, signed);
          else if (field === 10) types = packedInts(s, e, varint);
          P = keep;
        });
        const tags = {};
        for (let i = 0; i < keys.length; i++) tags[block.text(keys[i])] = block.text(values[i]);
        if (tags.type !== "multipolygon") continue;
        const plaza = tags.highway === "pedestrian" && grounded(tags), building = Boolean(tags.building) && tags.building !== "no";
        if (!plaza && !building) continue;
        const ways = [];
        let id = 0;
        for (let i = 0; i < members.length; i++) {
          id += members[i];
          if (types[i] !== 1) continue;
          const role = block.text(roles[i]);
          if (building && role === "inner") continue;
          ways.push({ id, role });
          memberWays.set(id, null);
        }
        (plaza ? plazaRelations : buildingRelations).push({ tags, ways });
      }
    }
  }
}

// ---- 2차: 노드와 길 ----
let capacity = 1 << 24, nodeCount = 0;
let nodeIds = new Float64Array(capacity), nodeLats = new Int32Array(capacity), nodeLons = new Int32Array(capacity);
function addNode(id, lat, lon) {
  if (nodeCount === capacity) {
    capacity *= 2;
    const ids = new Float64Array(capacity), lats = new Int32Array(capacity), lons = new Int32Array(capacity);
    ids.set(nodeIds); lats.set(nodeLats); lons.set(nodeLons);
    nodeIds = ids; nodeLats = lats; nodeLons = lons;
  }
  nodeIds[nodeCount] = id; nodeLats[nodeCount] = lat; nodeLons[nodeCount] = lon; nodeCount++;
}
function nodeAt(id) {
  let low = 0, high = nodeCount - 1;
  while (low <= high) {
    const middle = (low + high) >> 1, value = nodeIds[middle];
    if (value === id) return middle;
    if (value < id) low = middle + 1; else high = middle - 1;
  }
  return -1;
}

/** 출입구 점을 칸에 담아 둔다. 건물이 출입구 가까이에 있는지 빨리 본다. */
const ENTRANCE_CELL = 0.002e7, entranceCells = new Map();
function loadEntrances() {
  let count = 0;
  for (const name of ["station-facilities.json", "regional-facilities.json"]) {
    const { features } = JSON.parse(readFileSync(new URL(`src/features/subway/data/${name}`, ROOT), "utf8"));
    for (const feature of features) {
      if (feature.properties.kind !== "entrance" || feature.geometry.type !== "Point") continue;
      const lon = Math.round(feature.geometry.coordinates[0] * 1e7), lat = Math.round(feature.geometry.coordinates[1] * 1e7);
      const key = `${Math.floor(lon / ENTRANCE_CELL)},${Math.floor(lat / ENTRANCE_CELL)}`, list = entranceCells.get(key);
      if (list) list.push(lon, lat); else entranceCells.set(key, [lon, lat]);
      count++;
    }
  }
  return count;
}
/** 고리(1e-7도 정수 쌍의 나열)가 어느 출입구에서든 BUILDING_REACH 안에 있는지. */
function nearEntrance(coords) {
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (let i = 0; i < coords.length; i += 2) {
    west = Math.min(west, coords[i]); east = Math.max(east, coords[i]); south = Math.min(south, coords[i + 1]); north = Math.max(north, coords[i + 1]);
  }
  const metersLat = 0.011132, metersLon = metersLat * Math.cos((south + north) / 2e7 * Math.PI / 180);
  const padLon = BUILDING_REACH / metersLon, padLat = BUILDING_REACH / metersLat;
  for (let cx = Math.floor((west - padLon) / ENTRANCE_CELL); cx <= Math.floor((east + padLon) / ENTRANCE_CELL); cx++) {
    for (let cy = Math.floor((south - padLat) / ENTRANCE_CELL); cy <= Math.floor((north + padLat) / ENTRANCE_CELL); cy++) {
      const list = entranceCells.get(`${cx},${cy}`);
      if (!list) continue;
      for (let k = 0; k < list.length; k += 2) {
        const px = list[k] * metersLon, py = list[k + 1] * metersLat;
        let inside = false;
        for (let i = 2; i < coords.length; i += 2) {
          const ax = coords[i - 2] * metersLon, ay = coords[i - 1] * metersLat, bx = coords[i] * metersLon, by = coords[i + 1] * metersLat;
          const ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey || 1)));
          if (Math.hypot(px - ax - ex * t, py - ay - ey * t) < BUILDING_REACH) return true;
          if ((ay <= py) !== (by <= py) && ax + (py - ay) / (by - ay) * (bx - ax) > px) inside = !inside;
        }
        if (inside) return true;
      }
    }
  }
  return false;
}

const KEEP = ["highway", "lanes", "lanes:backward", "bus:lanes", "crossing", "crossing:markings", "name"];
/** 굽는 쪽이 읽는 표기만 남긴다. 값이 뜻을 갖는 경우에만 싣는 것도 있다. */
function slim(tags) {
  const out = {};
  for (const key of KEEP) if (tags[key] !== undefined) out[key] = tags[key];
  if (tags.oneway === "yes" || tags.oneway === "-1") out.oneway = tags.oneway;
  if (tags.junction === "roundabout") out.junction = "roundabout";
  if (tags.service === "parking_aisle" || tags.service === "driveway") out.service = tags.service;
  if (tags.footway === "crossing") out.footway = "crossing";
  if (tags.area === "yes") out.area = "yes";
  return out;
}

/** 실린 요소. coords는 1e-7도 정수 쌍(경도, 위도)의 나열이다. */
const elements = [];
const counts = { nodes: 0, crossingNodes: 0, majors: 0, minors: 0, walks: 0, crossings: 0, cycleways: 0, platforms: 0, viaducts: 0, buildings: 0, plazas: 0, brokenWays: 0 };

function readNodesAndWays() {
  for (const { type, data } of blobs(SOURCE)) {
    if (type !== "OSMData") continue;
    const block = openBlock(data), { unit, latOffset, lonOffset } = block;
    for (const [from, to] of block.groups) {
      const first = data[from];
      B = data;
      if (first === 0x12) {
        // 촘촘한 노드 묶음: 번호·위도·경도가 앞 값과의 차이로 나란히 들어 있다.
        let ids, lats, lons, tagged;
        scan(from, to, (_, a, b) => {
          const keep = P;
          scan(a, b, (field, s, e) => { if (field === 1) ids = [s, e]; else if (field === 8) lats = [s, e]; else if (field === 9) lons = [s, e]; else if (field === 10) tagged = [s, e]; });
          P = keep;
        });
        let pi = ids[0], pa = lats[0], po = lons[0], pt = tagged ? tagged[0] : 0;
        const tagEnd = tagged ? tagged[1] : 0;
        let id = 0, lat = 0, lon = 0;
        while (pi < ids[1]) {
          P = pi; id += signed(); pi = P;
          P = pa; lat += signed(); pa = P;
          P = po; lon += signed(); po = P;
          const lat7 = Math.round(latOffset + lat * unit), lon7 = Math.round(lonOffset + lon * unit);
          const inside = lon7 >= WEST - NODE_PAD && lon7 <= EAST + NODE_PAD && lat7 >= SOUTH - NODE_PAD && lat7 <= NORTH + NODE_PAD;
          if (inside) addNode(id, lat7, lon7);
          if (pt < tagEnd) {
            P = pt;
            let tags;
            for (let key = varint(); key !== 0; key = varint()) {
              const value = varint();
              if (inside) (tags ??= {})[block.text(key)] = block.text(value);
            }
            pt = P;
            if (tags?.highway === "crossing") {
              elements.push({ kind: "node", id, tags: slim(tags), coords: [lon7, lat7] });
              counts.crossingNodes++;
            }
          }
        }
      } else if (first === 0x1a) {
        const ways = [];
        scan(from, to, (field, a, b) => { if (field === 3) ways.push([a, b]); });
        for (const [a, b] of ways) {
          let id = 0, keys, values, refs;
          B = data;
          scan(a, b, (field, s, e) => { if (field === 2) keys = [s, e]; else if (field === 3) values = [s, e]; else if (field === 8) refs = [s, e]; }, (field, value) => { if (field === 1) id = value; });
          if (!refs) continue;
          const tags = {};
          if (keys) {
            const k = packedInts(keys[0], keys[1], varint), v = packedInts(values[0], values[1], varint);
            for (let i = 0; i < k.length; i++) tags[block.text(k[i])] = block.text(v[i]);
          }
          const member = memberWays.has(id), highway = tags.highway;
          const building = Boolean(tags.building) && tags.building !== "no", viaduct = Boolean(tags.railway && tags.bridge);
          let role = "";
          if (highway && grounded(tags)) {
            const base = highway.replace("_link", "");
            if (MAJOR.has(base)) role = "major";
            else if (MINOR.has(highway)) role = "minor";
            else if (highway === "cycleway") role = tags.cycleway === "crossing" ? "" : "cycleway";
            else if (highway === "platform") role = "platform";
            else if (WALK.has(highway)) role = tags.footway === "crossing" || tags.crossing ? "crossing" : "walk";
          }
          if (!role && viaduct) role = "viaduct";
          if (!role && !building && !member) continue;
          // 범위 안에 있는 노드가 이어진 토막마다 따로 싣는다. 범위 밖으로 나간 부분은 버린다.
          const runs = [];
          let run = { coords: [], nodes: [] }, node = 0;
          P = refs[0];
          while (P < refs[1]) {
            node += signed();
            const keep = P, at = nodeAt(node);
            P = keep;
            if (at < 0) { if (run.nodes.length > 1) runs.push(run); run = { coords: [], nodes: [] }; continue; }
            run.coords.push(nodeLons[at], nodeLats[at]); run.nodes.push(node);
          }
          if (run.nodes.length > 1) runs.push(run);
          if (!runs.length) continue;
          if (runs.length > 1) counts.brokenWays++;
          if (member && runs.length === 1) memberWays.set(id, runs[0].coords);
          for (const { coords, nodes } of runs) {
            const lon = coords[0], lat = coords[1];
            if (lon < WEST || lon > EAST || lat < SOUTH || lat > NORTH) continue;
            if (role) {
              elements.push({ kind: role, id, tags: role === "viaduct" ? { railway: tags.railway, bridge: "yes" } : slim(tags), coords, nodes });
              counts[{ major: "majors", minor: "minors", walk: "walks", crossing: "crossings", cycleway: "cycleways", platform: "platforms", viaduct: "viaducts" }[role]]++;
            } else if (building && nodes[0] === nodes[nodes.length - 1] && nodes.length > 3 && nearEntrance(coords)) {
              elements.push({ kind: "building", id, tags: { building: "yes" }, coords });
              counts.buildings++;
            }
          }
        }
      }
    }
  }
}

/** 여러 길로 나뉜 바깥 고리를 끝점끼리 이어 닫는다. */
function joinRings(parts) {
  const rings = [], open = parts.map(part => [...part]);
  const same = (p, i, q, j) => p[i] === q[j] && p[i + 1] === q[j + 1];
  while (open.length) {
    const ring = open.pop();
    for (let joined = true; joined && !same(ring, 0, ring, ring.length - 2);) {
      joined = false;
      for (let i = 0; i < open.length; i++) {
        const part = open[i];
        if (same(part, 0, ring, ring.length - 2)) ring.push(...part.slice(2));
        else if (same(part, part.length - 2, ring, ring.length - 2)) {
          for (let k = part.length - 4; k >= 0; k -= 2) ring.push(part[k], part[k + 1]);
        } else continue;
        open.splice(i, 1); joined = true;
        break;
      }
    }
    if (ring.length >= 8 && same(ring, 0, ring, ring.length - 2)) rings.push(ring);
  }
  return rings;
}

function addRelations() {
  for (const { ways } of plazaRelations) {
    const members = ways.map(way => ({ role: way.role, coords: memberWays.get(way.id) })).filter(member => member.coords);
    if (!members.length) continue;
    const [lon, lat] = members[0].coords;
    if (lon < WEST || lon > EAST || lat < SOUTH || lat > NORTH) continue;
    elements.push({ kind: "plaza", id: 0, tags: { highway: "pedestrian", type: "multipolygon" }, members });
    counts.plazas++;
  }
  for (const { ways } of buildingRelations) {
    const parts = ways.map(way => memberWays.get(way.id)).filter(Boolean);
    for (const ring of joinRings(parts)) {
      if (!nearEntrance(ring)) continue;
      elements.push({ kind: "building", id: 0, tags: { building: "yes" }, coords: ring });
      counts.buildings++;
    }
  }
}

// ---- 차로 수와 길 잇기를 전체에서 한 번 정한다 ----
const METERS_LAT = 0.011132;
/** 1e-7도 정수 쌍을 기준점 둘레의 미터(동쪽 +x, 남쪽 +z)로 옮긴다. */
function meters(coords, lon0, lat0) {
  const scale = METERS_LAT * Math.cos(lat0 / 1e7 * Math.PI / 180), line = [];
  for (let i = 0; i < coords.length; i += 2) line.push([(coords[i] - lon0) * scale, (lat0 - coords[i + 1]) * METERS_LAT]);
  return line;
}

/** 표기가 없는 길이 차로 수를 빌려 올 거리(m). 이름과 등급, 방향 구성이 같은 길이라도 멀리 가면 폭이 달라진다. */
const BORROW_REACH = 450;
/** 수도권 한가운데 위도에서 1e-7도의 길이(m). 길 사이의 거리를 어림하는 데만 쓴다. */
const FLAT_LON = METERS_LAT * Math.cos(37.5 * Math.PI / 180);

/** 길을 따라 100m보다 성기지 않게 찍은 점과 길이. */
function sampled(coords) {
  const points = [];
  let length = 0, west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (let i = 0; i < coords.length; i += 2) {
    const x = coords[i] * FLAT_LON, y = coords[i + 1] * METERS_LAT;
    if (i) {
      const px = coords[i - 2] * FLAT_LON, py = coords[i - 1] * METERS_LAT, gap = Math.hypot(x - px, y - py), steps = Math.ceil(gap / 100);
      for (let step = 1; step < steps; step++) points.push(px + (x - px) * step / steps, py + (y - py) * step / steps);
      length += gap;
    }
    points.push(x, y);
    west = Math.min(west, x); east = Math.max(east, x); south = Math.min(south, y); north = Math.max(north, y);
  }
  return { points, length, west, east, south, north };
}

function within(p, q, reach) {
  if (p.west - q.east > reach || q.west - p.east > reach || p.south - q.north > reach || q.south - p.north > reach) return false;
  for (let i = 0; i < p.points.length; i += 2) {
    for (let j = 0; j < q.points.length; j += 2) {
      if (Math.hypot(p.points[i] - q.points[j], p.points[i + 1] - q.points[j + 1]) < reach) return true;
    }
  }
  return false;
}

function placeRoads() {
  const majors = elements.filter(element => element.kind === "major");
  const span = BUCKET * 1e7, buckets = new Map();
  for (const way of majors) {
    const middle = (way.coords.length >> 2) << 1;
    way.bucket = [Math.floor(way.coords[middle] / span), Math.floor(way.coords[middle + 1] / span)];
    const key = way.bucket.join(","), list = buckets.get(key);
    if (list) list.push(way); else buckets.set(key, [way]);
  }
  // 양방향 합계를 적은 길을 푼다. 마주 보는 짝 차도를 찾아야 하므로 둘레 칸의 길을 함께 본다.
  let halved = 0;
  for (const key of buckets.keys()) {
    const [bx, by] = key.split(",").map(Number), lon0 = (bx + 0.5) * span, lat0 = (by + 0.5) * span, around = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) around.push(...(buckets.get(`${bx + dx},${by + dy}`) ?? []));
    const drafts = around.map(way => draftOf(way.tags, meters(way.coords, lon0, lat0), [...way.nodes]));
    const before = drafts.map(draft => draft.lanes);
    halveSharedTotals(drafts);
    around.forEach((way, index) => {
      if (way.bucket[0] !== bx || way.bucket[1] !== by) return;
      way.draft = drafts[index]; way.lanes = drafts[index].lanes;
      if (way.lanes < before[index]) halved++;
    });
  }
  // 표기가 없는 길은 가까이 있는 같은 길(이름·등급·방향 구성이 같은 길)의 값을 길이로 가중한 중앙값으로 채운다.
  // 넓은 범위의 값을 한데 모으면 강남역 앞 테헤란로처럼 그 자리만 넓은 길이 평균에 묻힌다.
  const known = new Map();
  for (const way of majors) {
    if (!way.lanes || !way.tags.name) continue;
    const entry = { lanes: way.lanes, shape: sampled(way.coords) }, list = known.get(way.draft.key);
    if (list) list.push(entry); else known.set(way.draft.key, [entry]);
  }
  let inferred = 0;
  const filled = [];
  for (const way of majors) {
    if (way.lanes) continue;
    const shape = sampled(way.coords), near = [];
    for (const entry of known.get(way.draft.key) ?? []) if (within(shape, entry.shape, BORROW_REACH)) near.push({ lanes: entry.lanes, len: entry.shape.length });
    const lanes = medianLanes(near);
    if (lanes) inferred++;
    filled.push([way, lanes || defaultLanes(way.draft)]);
  }
  for (const [way, lanes] of filled) way.lanes = lanes;
  // 길마다 제 첫 점을 기준으로 편 좌표로도 방향과 길이는 그대로다.
  const ways = majors.map(way => {
    const draft = draftOf(way.tags, meters(way.coords, way.coords[0], way.coords[1]), [...way.nodes]);
    draft.lanes = way.lanes;
    return majorWay(draft);
  });
  const chains = chain(ways);
  majors.forEach((way, index) => {
    way.road = { lanes: way.lanes, flip: ways[index].flipped, v0: ways[index].v0, chain: ways[index].road.chain };
    delete way.draft; delete way.bucket;
  });
  return { majors: majors.length, halved, inferred, defaulted: filled.length - inferred, chains };
}

// ---- 조각으로 나눠 적는다 ----
function writeTiles() {
  const scale = 2 ** TILE_ZOOM, tiles = new Map();
  const put = (key, element) => { const list = tiles.get(key); if (list) list.push(element); else tiles.set(key, [element]); };
  const touch = (coords, into) => {
    for (let i = 0; i < coords.length; i += 2) {
      const [ax, ay] = mercatorOf(coords[i] / 1e7, coords[i + 1] / 1e7);
      const [bx, by] = i + 2 < coords.length ? mercatorOf(coords[i + 2] / 1e7, coords[i + 3] / 1e7) : [ax, ay];
      const pad = TILE_MARGIN / mercatorMeters(coords[i + 1] / 1e7);
      for (let x = Math.floor((Math.min(ax, bx) - pad) * scale); x <= Math.floor((Math.max(ax, bx) + pad) * scale); x++) {
        for (let y = Math.floor((Math.min(ay, by) - pad) * scale); y <= Math.floor((Math.max(ay, by) + pad) * scale); y++) into.add(`${x}-${y}`);
      }
    }
  };
  const geometry = coords => { const out = []; for (let i = 0; i < coords.length; i += 2) out.push({ lon: coords[i] / 1e7, lat: coords[i + 1] / 1e7 }); return out; };
  for (const element of elements) {
    const touched = new Set();
    let osm;
    if (element.kind === "node") {
      touch(element.coords, touched);
      osm = { type: "node", id: element.id, lon: element.coords[0] / 1e7, lat: element.coords[1] / 1e7, tags: element.tags };
    } else if (element.kind === "plaza") {
      for (const member of element.members) touch(member.coords, touched);
      osm = { type: "relation", id: 0, tags: element.tags, members: element.members.map(member => ({ role: member.role, geometry: geometry(member.coords) })) };
    } else {
      touch(element.coords, touched);
      // 이름은 차로 수를 정하는 데만 썼다.
      const { name: _, ...tags } = element.tags;
      if (element.kind === "major") delete tags.lanes;
      // 길이 만나는 자리를 찾는 차도와 횡단보도 길에만 노드 번호를 남긴다.
      const indexed = element.kind === "major" || element.kind === "minor" || element.kind === "crossing";
      osm = { type: "way", id: 0, tags, geometry: geometry(element.coords), nodes: indexed ? element.nodes : undefined, road: element.road };
    }
    for (const key of touched) put(key, osm);
  }
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  let bytes = 0, largest = 0;
  const names = [...tiles.keys()].sort((p, q) => { const [px, py] = p.split("-").map(Number), [qx, qy] = q.split("-").map(Number); return px - qx || py - qy; });
  for (const name of names) {
    const [x, y] = name.split("-").map(Number);
    // 압축 결과가 시각에 좌우되지 않게 한다(gzip 머리의 mtime은 Node가 0으로 둔다).
    const packed = gzipSync(JSON.stringify(encodeTile(x, y, tiles.get(name))), { level: 9 });
    writeFileSync(new URL(`${name}.json.gz`, OUT), packed);
    bytes += packed.length; largest = Math.max(largest, packed.length);
  }
  writeFileSync(new URL("index.json", OUT), JSON.stringify({
    source: "https://download.geofabrik.de/asia/south-korea.html", license: "ODbL",
    timestamp: timestamp ? new Date(timestamp * 1000).toISOString() : null,
    zoom: TILE_ZOOM, margin: TILE_MARGIN, tiles: names,
  }) + "\n");
  return { tiles: names.length, megabytes: +(bytes / 1048576).toFixed(1), largestKilobytes: Math.round(largest / 1024) };
}

const started = Date.now(), lap = label => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s ${label}`);
const entrances = loadEntrances();
readRelations(); lap(`관계 ${plazaRelations.length + buildingRelations.length}개, 출입구 ${entrances}곳`);
readNodesAndWays(); counts.nodes = nodeCount; lap(`노드 ${nodeCount}개`);
addRelations();
console.log(JSON.stringify(counts));
console.log(JSON.stringify(placeRoads())); lap("차로 수와 길 잇기");
console.log(JSON.stringify(writeTiles())); lap("조각 쓰기");
