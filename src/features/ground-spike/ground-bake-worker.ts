import { BAKE_MARGIN, CELL_INNER, CELL_TEXELS, MAX_LEVEL, cellFrame } from "./ground-cells";
import { buildingDistance, carveEntranceIslands, kerbsideEntrances, type EntranceSpot } from "./ground-entrances";
import { bakeGroundField } from "./ground-field";
import { TILE_UNITS, TILE_ZOOM, lonLatOf, mercatorOf } from "./ground-tile-codec";
import { loadGroundTile } from "./ground-tile-source";

// 바닥 한 칸을 굽는 워커. 자료 조각을 받아 풀고, 칸 둘레까지 넓혀 구운 뒤 가운데만 잘라 16비트 실수 텍스처로 돌려준다.
// 굽기는 한 칸에 0.5초 안팎이 걸려 화면을 멈추지 않도록 여기서 한다.

export interface EntranceInput {
  id: string; lon: number; lat: number;
  /** 등록된 계단 폭(m). */
  width: number;
  /** OSM에 그려진 캐노피의 바깥 고리. */
  canopy?: [number, number][];
}
export interface BakeRequest {
  id: string; level: number; x: number; y: number;
  /** 자료 조각 폴더의 주소. */
  base: string;
  /** 칸 둘레의 역 출입구. 가장 잘게 굽는 단계에서만 보도와 섬에 맞춰 자리를 정한다. */
  entrances: EntranceInput[];
}
export interface BakeResult {
  id: string;
  /** 차도도 보도도 없는 칸. 텍스처를 만들지 않는다. */
  empty: boolean;
  a?: Uint16Array; b?: Uint16Array; c?: Uint16Array; d?: Uint16Array; e?: Uint16Array;
  /** 큰길이 주로 놓인 방향(라디안). */
  grain: number;
  /** 이 칸 안에서 자리를 다시 정한 출입구. */
  entrances: { id: string; point: [number, number]; bearing: number }[];
  stats: Record<string, number>;
  error?: string;
}

// 32비트 실수를 16비트 실수로 바꾸는 표(지수부 9비트로 찾는다).
const baseTable = new Uint32Array(512), shiftTable = new Uint32Array(512);
for (let i = 0; i < 256; i++) {
  const exponent = i - 127;
  if (exponent < -27) { baseTable[i] = 0; baseTable[i | 256] = 0x8000; shiftTable[i] = shiftTable[i | 256] = 24; }
  else if (exponent < -14) { baseTable[i] = 0x0400 >> (-exponent - 14); baseTable[i | 256] = (0x0400 >> (-exponent - 14)) | 0x8000; shiftTable[i] = shiftTable[i | 256] = -exponent - 1; }
  else if (exponent <= 15) { baseTable[i] = (exponent + 15) << 10; baseTable[i | 256] = ((exponent + 15) << 10) | 0x8000; shiftTable[i] = shiftTable[i | 256] = 13; }
  else { baseTable[i] = 0x7c00; baseTable[i | 256] = 0xfc00; shiftTable[i] = shiftTable[i | 256] = exponent < 128 ? 24 : 13; }
}
const floatView = new Float32Array(1), bitsView = new Uint32Array(floatView.buffer);

/** 넓혀 구운 판에서 칸 텍스처 자리만 잘라 16비트 실수로 옮긴다. */
function crop(source: Float32Array, channels: number, size: number, pad: number) {
  const out = new Uint16Array(CELL_TEXELS * CELL_TEXELS * channels), run = CELL_TEXELS * channels;
  for (let row = 0; row < CELL_TEXELS; row++) {
    let from = ((row + pad) * size + pad) * channels, to = row * run;
    for (let k = 0; k < run; k++) {
      floatView[0] = source[from++];
      const bits = bitsView[0], exponent = (bits >> 23) & 0x1ff;
      out[to++] = baseTable[exponent] + ((bits & 0x007fffff) >> shiftTable[exponent]);
    }
  }
  return out;
}

async function bake(request: BakeRequest): Promise<BakeResult> {
  const { id, level, x, y } = request, shift = level - TILE_ZOOM, tileX = x >> shift, tileY = y >> shift;
  const none: BakeResult = { id, empty: true, grain: 0, entrances: [], stats: {} };
  const elements = await loadGroundTile(request.base, tileX, tileY);
  if (!elements) return none;
  const frame = cellFrame(level, x, y), texel = frame.width / CELL_INNER, pad = Math.ceil(BAKE_MARGIN / texel);
  const size = CELL_TEXELS + 2 * pad, half = size * texel / 2;
  // 조각 좌표로 잰 굽는 범위. 길의 반폭과 거리 상한만큼 더 넓혀 걸친 요소를 고른다.
  const perMeter = TILE_UNITS * 2 ** TILE_ZOOM / frame.unit, reach = (half + 50) * perMeter;
  const centreU = ((x + 0.5) / 2 ** shift - tileX) * TILE_UNITS, centreV = ((y + 0.5) / 2 ** shift - tileY) * TILE_UNITS;
  const selected = elements.filter(({ box }) => box[2] >= centreU - reach && box[0] <= centreU + reach && box[3] >= centreV - reach && box[1] <= centreV + reach);
  if (!selected.some(element => element.tags?.highway)) return none;

  const centreX = frame.x0 + frame.span / 2, centreY = frame.y0 + frame.span / 2;
  const project = (lon: number, lat: number): [number, number] => {
    const [mx, my] = mercatorOf(lon, lat);
    return [(mx - centreX) * frame.unit, (my - centreY) * frame.unit];
  };
  const started = performance.now();
  const field = bakeGroundField(selected, project, { size, texel });
  const entrances: BakeResult["entrances"] = [];
  if (level === MAX_LEVEL && request.entrances.length) {
    const spots: EntranceSpot[] = [];
    for (const entrance of request.entrances) {
      const [px, pz] = project(entrance.lon, entrance.lat);
      if (Math.abs(px) > half - 2 || Math.abs(pz) > half - 2) continue;
      spots.push({ id: entrance.id, x: px, z: pz, width: entrance.width, canopy: entrance.canopy?.map(([lon, lat]) => project(lon, lat)) });
    }
    // 실측 캐노피가 선 출입구와 도로 가운데 승강장으로 나오는 출입구는 바닥을 고쳐 맞추고, 나머지 차도에 걸친 출입구는 건물을 피해 보도로 옮긴다.
    const islands = carveEntranceIslands(field, spots);
    const rings = selected.filter(element => element.tags?.building && element.geometry).map(element => element.geometry!.map(({ lon, lat }) => project(lon, lat)));
    const { moves, crowded } = kerbsideEntrances(field, spots.filter(spot => !islands.settled.has(spot.id)), rings.length ? buildingDistance(rings, half) : undefined);
    // 둘레 여유에 든 출입구는 그 칸이 알린다. 바닥은 양쪽 칸이 똑같이 고친다.
    const inner = frame.width / 2, owned = new Set(spots.filter(spot => spot.x >= -inner && spot.x < inner && spot.z >= -inner && spot.z < inner).map(spot => spot.id));
    for (const pose of [...islands.poses, ...moves]) {
      if (!owned.has(pose.id)) continue;
      entrances.push({ id: pose.id, point: lonLatOf(centreX + pose.x / frame.unit, centreY + pose.z / frame.unit), bearing: pose.bearing });
    }
    Object.assign(field.stats, { entranceIslands: islands.count, kerbExtensions: islands.extended, crowded, buildings: rings.length });
  }
  const result: BakeResult = {
    id, empty: false, grain: field.grain, entrances,
    a: crop(field.a, 4, size, pad), b: crop(field.b, 4, size, pad), c: crop(field.c, 4, size, pad), d: crop(field.d, 4, size, pad), e: crop(field.e, 2, size, pad),
    stats: { ...field.stats, elements: selected.length, size },
  };
  result.stats.bakeMs = Math.round(performance.now() - started);
  return result;
}

self.onmessage = (event: MessageEvent<BakeRequest>) => {
  bake(event.data).catch((error: unknown): BakeResult => ({ id: event.data.id, empty: true, grain: 0, entrances: [], stats: {}, error: String(error) }))
    .then(result => {
      const transfer = [result.a, result.b, result.c, result.d, result.e].flatMap(data => (data ? [data.buffer] : []));
      self.postMessage(result, { transfer });
    });
};
