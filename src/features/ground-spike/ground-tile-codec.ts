import type { OsmElement } from "./ground-field";

// 바닥 자료 조각(public/ground-tiles/<x>-<y>.json.gz)의 형식. 만드는 스크립트와 읽는 워커가 같은 코드를 쓴다.
// 조각은 웹 메르카토르 14단계 타일 한 칸이다. 좌표는 조각의 북서 모서리에서 잰 정수(한 변 = TILE_UNITS)로 줄이고 앞 점과의 차이만 적는다.
// 길은 조각 경계에서 자르지 않고 통째로 싣는다. 잘라 두면 차선의 진행 거리와 폭이 조각마다 달라진다.

export const TILE_ZOOM = 14;
/** 조각 한 변을 나눈 칸 수. 서울 위도에서 한 칸이 약 1.5cm다. */
export const TILE_UNITS = 131072;
/** 조각 경계 밖 이 거리(m) 안에 걸친 것까지 싣는다. 굽는 쪽의 여유(48m)에 가장 넓은 길의 반폭과 거리 상한을 더한 값이다. */
export const TILE_MARGIN = 96;

const SCALE = 2 ** TILE_ZOOM;

/** 경위도를 0~1의 웹 메르카토르 좌표로 옮긴다. */
export function mercatorOf(lon: number, lat: number): [number, number] {
  const sin = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
}

export function lonLatOf(x: number, y: number): [number, number] {
  return [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI];
}

/** 메르카토르 좌표 1이 그 위도에서 몇 미터인지. */
export function mercatorMeters(lat: number) {
  return 40075016.686 * Math.cos(lat * Math.PI / 180);
}

type Packed =
  | { t?: Record<string, string>; g: number[]; n?: number[]; r?: [number, number, number, number] }
  | { t?: Record<string, string>; p: [number, number]; i: number }
  | { t?: Record<string, string>; m: [string, number[]][] };

export interface PackedTile { v: 1; e: Packed[] }

/** 조각 안에서 쓰는 요소. box는 조각 좌표로 잰 둘레(서, 북, 동, 남)다. */
export type TileElement = OsmElement & { box: [number, number, number, number] };

export function encodeTile(x: number, y: number, elements: OsmElement[]): PackedTile {
  const local = new Map<number, number>();
  const index = (id: number) => {
    let at = local.get(id);
    if (at === undefined) { at = local.size; local.set(id, at); }
    return at;
  };
  const line = (geometry: { lon: number; lat: number }[]) => {
    const out: number[] = [];
    let pu = 0, pv = 0;
    for (const { lon, lat } of geometry) {
      const [mx, my] = mercatorOf(lon, lat), u = Math.round((mx * SCALE - x) * TILE_UNITS), v = Math.round((my * SCALE - y) * TILE_UNITS);
      out.push(u - pu, v - pv); pu = u; pv = v;
    }
    return out;
  };
  const packed: Packed[] = [];
  for (const element of elements) {
    const t = element.tags && Object.keys(element.tags).length ? element.tags : undefined;
    if (element.type === "node") {
      const [u, v] = line([{ lon: element.lon!, lat: element.lat! }]);
      packed.push({ t, p: [u, v], i: index(element.id) });
    } else if (element.type === "relation") {
      packed.push({ t, m: (element.members ?? []).filter(member => member.geometry).map(member => [member.role, line(member.geometry!)]) });
    } else if (element.geometry) {
      const item: Packed = { t, g: line(element.geometry) };
      // 노드 번호는 길이 만나는 자리와 횡단보도 노드를 찾는 데만 쓴다. 그런 길에만 조각 안 번호로 바꿔 싣는다.
      if (element.nodes) item.n = element.nodes.map(index);
      if (element.road) item.r = [element.road.lanes, element.road.flip ? 1 : 0, Math.round(element.road.v0 * 100), element.road.chain];
      packed.push(item);
    }
  }
  return { v: 1, e: packed };
}

export function decodeTile(x: number, y: number, tile: PackedTile): TileElement[] {
  let serial = 0;
  const points = (coded: number[], box: TileElement["box"]) => {
    const out: { lon: number; lat: number }[] = [];
    let u = 0, v = 0;
    for (let i = 0; i + 1 < coded.length; i += 2) {
      u += coded[i]; v += coded[i + 1];
      if (u < box[0]) box[0] = u;
      if (v < box[1]) box[1] = v;
      if (u > box[2]) box[2] = u;
      if (v > box[3]) box[3] = v;
      const [lon, lat] = lonLatOf((x + u / TILE_UNITS) / SCALE, (y + v / TILE_UNITS) / SCALE);
      out.push({ lon, lat });
    }
    return out;
  };
  return tile.e.map((item, id): TileElement => {
    const box: TileElement["box"] = [Infinity, Infinity, -Infinity, -Infinity], tags = item.t ?? {};
    if ("p" in item) {
      const [{ lon, lat }] = points(item.p, box);
      return { type: "node", id: item.i, lon, lat, tags, box };
    }
    if ("m" in item) {
      return { type: "relation", id, tags, members: item.m.map(([role, coded]) => ({ role, geometry: points(coded, box) })), box };
    }
    const geometry = points(item.g, box), last = item.g.length / 2 - 1;
    let closed = last > 0;
    // 번호가 없는 길은 닫힌 고리인지만 알면 된다. 차이의 합이 0이면 처음과 끝이 같은 점이다.
    if (closed && !item.n) {
      let du = 0, dv = 0;
      for (let i = 2; i < item.g.length; i += 2) { du += item.g[i]; dv += item.g[i + 1]; }
      closed = du === 0 && dv === 0;
    }
    // 조각 안 번호와 겹치지 않게 음수로 매긴다.
    const nodes = item.n ?? geometry.map((_, k) => (closed && k === last ? -(serial + 1) : -(serial + 1 + k)));
    if (!item.n) serial += geometry.length;
    const road = item.r ? { lanes: item.r[0], flip: item.r[1] === 1, v0: item.r[2] / 100, chain: item.r[3] } : undefined;
    return { type: "way", id, tags, geometry, nodes, road, box };
  });
}
