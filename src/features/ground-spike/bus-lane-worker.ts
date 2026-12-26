import { unpackLaneTile, type LaneSource, type LaneTile, type PackedLaneTile } from "./bus-lane-codec";
import { decompressTileText, fetchTileBytes, parseTileDirectory, type TileDirectory } from "./ground-tile-pack";

// 버스 차로 자료 조각을 받아 푸는 워커. 조각 하나에 점이 수만 개라 화면을 멈추지 않게 여기서 푼다.

export interface BusLaneRequest {
  x: number; y: number; base: string;
  /** 화면이 쓰는 버스 노선 모양의 신원. 자료가 다른 모양으로 만들어졌으면 쓰지 않는다. */
  source: LaneSource;
  originX: number; originY: number; meter: number;
}
/** 그 칸을 지나는 노선이 없어 만들지 않은 조각이면 lanes가 null이다. */
export interface BusLaneResult { x: number; y: number; lanes: LaneTile | null; error?: string }

interface Listed { source?: LaneSource; tiles?: unknown; pack?: unknown }
const EMPTY_DIRECTORY: TileDirectory = { mode: "loose", tiles: new Set() };
let listed: Promise<TileDirectory> | undefined;

async function list(base: string, source: LaneSource): Promise<TileDirectory> {
  let index: Listed;
  try {
    const response = await fetch(`${base}index.json`);
    if (!response.ok) return EMPTY_DIRECTORY;
    index = await response.json() as Listed;
  } catch {
    // 버스 차로 자료를 두지 않은 곳에서는 404가, 없는 주소를 앱 첫 화면으로 돌려보내는 서버에서는 HTML이 온다. 어느 쪽이든 조각이 없는 것으로 본다.
    return EMPTY_DIRECTORY;
  }
  const made = index.source;
  const directory = parseTileDirectory(index);
  if (!directory || !made || made.network !== source.network || made.shapes !== source.shapes || made.vertices !== source.vertices) {
    // 노선 번호와 거리가 어긋난 자료로 버스를 옮기면 엉뚱한 길로 간다. 받은 자리 그대로 둔다.
    console.warn("버스 차로 자료가 지금 버스 노선 모양과 짝이 맞지 않아 쓰지 않습니다. scripts/generate-bus-lanes.mjs를 다시 돌려야 합니다.");
    return EMPTY_DIRECTORY;
  }
  return directory;
}

async function load({ x, y, base, source, originX, originY, meter }: BusLaneRequest) {
  listed ??= list(base, source);
  const bytes = await fetchTileBytes(base, await listed, x, y, "버스 차로 자료 조각");
  if (!bytes) return null;
  const text = await decompressTileText(bytes);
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
