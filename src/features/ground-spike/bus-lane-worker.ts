import { unpackLaneTile, type LaneSource, type LaneTile, type PackedLaneTile } from "./bus-lane-codec";

// 버스 차로 자료 조각을 받아 푸는 워커. 조각 하나에 점이 수만 개라 화면을 멈추지 않게 여기서 푼다.

export interface BusLaneRequest {
  x: number; y: number; base: string;
  /** 화면이 쓰는 버스 노선 모양의 신원. 자료가 다른 모양으로 만들어졌으면 쓰지 않는다. */
  source: LaneSource;
  originX: number; originY: number; meter: number;
}
/** 그 칸을 지나는 노선이 없어 만들지 않은 조각이면 lanes가 null이다. */
export interface BusLaneResult { x: number; y: number; lanes: LaneTile | null; error?: string }

interface Listed { source?: LaneSource; tiles: string[] }
let listed: Promise<Set<string>> | undefined;

async function list(base: string, source: LaneSource) {
  let index: Listed;
  try {
    const response = await fetch(`${base}index.json`);
    if (!response.ok) return new Set<string>();
    index = await response.json() as Listed;
  } catch {
    // 버스 차로 자료를 두지 않은 곳에서는 404가, 없는 주소를 앱 첫 화면으로 돌려보내는 서버에서는 HTML이 온다. 어느 쪽이든 조각이 없는 것으로 본다.
    return new Set<string>();
  }
  const made = index.source;
  if (!Array.isArray(index.tiles) || !made || made.network !== source.network || made.shapes !== source.shapes || made.vertices !== source.vertices) {
    // 노선 번호와 거리가 어긋난 자료로 버스를 옮기면 엉뚱한 길로 간다. 받은 자리 그대로 둔다.
    console.warn("버스 차로 자료가 지금 버스 노선 모양과 짝이 맞지 않아 쓰지 않습니다. scripts/generate-bus-lanes.mjs를 다시 돌려야 합니다.");
    return new Set<string>();
  }
  return new Set(index.tiles);
}

async function load({ x, y, base, source, originX, originY, meter }: BusLaneRequest) {
  listed ??= list(base, source);
  if (!(await listed).has(`${x}-${y}`)) return null;
  const response = await fetch(`${base}${x}-${y}.json.gz`);
  if (!response.ok) throw new Error(`버스 차로 자료 조각 ${x}-${y}을 읽을 수 없습니다.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  // 서버가 이미 풀어 보낸 경우에는 gzip 머리(1f 8b)가 없다.
  const text = bytes[0] === 31 && bytes[1] === 139
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
    : new TextDecoder().decode(bytes);
  return unpackLaneTile(x, y, JSON.parse(text) as PackedLaneTile, originX, originY, meter);
}

self.onmessage = (event: MessageEvent<BusLaneRequest>) => {
  const { x, y } = event.data;
  load(event.data).then((lanes): BusLaneResult => ({ x, y, lanes }), (error: unknown): BusLaneResult => ({ x, y, lanes: null, error: String(error) }))
    .then(result => {
      const { lanes } = result;
      self.postMessage(result, { transfer: lanes ? [lanes.patterns.buffer, lanes.starts.buffer, lanes.stamps.buffer, lanes.points.buffer, lanes.pass.buffer] : [] });
    });
};
