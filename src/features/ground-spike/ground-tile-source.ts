import { decodeTile, type PackedTile, type TileElement } from "./ground-tile-codec";

// 바닥 자료 조각(public/ground-tiles)을 받아 푼다. 워커마다 최근에 쓴 조각 몇 개를 들고 있는다.

const KEPT = 6;
const tiles = new Map<string, Promise<TileElement[] | null>>();
let index: Promise<Set<string>> | undefined;

async function unzip(response: Response) {
  const bytes = new Uint8Array(await response.arrayBuffer());
  // 서버가 이미 풀어 보낸 경우에는 gzip 머리(1f 8b)가 없다.
  if (bytes[0] !== 31 || bytes[1] !== 139) return new TextDecoder().decode(bytes);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

/** 14단계 조각 (x, y)의 요소들. 길이 하나도 없어 만들지 않은 조각이면 null이다. */
export function loadGroundTile(base: string, x: number, y: number) {
  const name = `${x}-${y}`, cached = tiles.get(name);
  if (cached) { tiles.delete(name); tiles.set(name, cached); return cached; }
  // 자료를 함께 올리지 않은 배포에서는 목록이 없다(없는 주소에 화면 HTML을 돌려주는 서버도 있다). 칸마다 오류를 내지 않고 바닥 없이 둔다.
  index ??= fetch(`${base}index.json`).then(response => response.json()).then((listed: { tiles: string[] }) => new Set(listed.tiles))
    .catch(() => { console.warn("바닥 자료(ground-tiles)를 읽을 수 없어 바닥을 그리지 않습니다."); return new Set<string>(); });
  const loading = index.then(async names => {
    if (!names.has(name)) return null;
    const response = await fetch(`${base}${name}.json.gz`);
    if (!response.ok) throw new Error(`바닥 자료 조각 ${name}을 읽을 수 없습니다.`);
    return decodeTile(x, y, JSON.parse(await unzip(response)) as PackedTile);
  });
  tiles.set(name, loading);
  // 실패한 조각은 다음 요청에서 다시 받는다.
  loading.catch(() => tiles.delete(name));
  if (tiles.size > KEPT) tiles.delete(tiles.keys().next().value!);
  return loading;
}
