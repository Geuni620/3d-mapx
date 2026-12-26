import { decodeTile, type PackedTile, type TileElement } from "./ground-tile-codec";
import { decompressTileText, fetchTileBytes, parseTileDirectory, type TileDirectory } from "./ground-tile-pack";

// 바닥 자료 조각(public/ground-tiles)을 받아 푼다. 워커마다 최근에 쓴 조각 몇 개를 들고 있는다.

const KEPT = 6;
const EMPTY_DIRECTORY: TileDirectory = { mode: "loose", tiles: new Set() };
const tiles = new Map<string, Promise<TileElement[] | null>>();
let index: Promise<TileDirectory> | undefined;

/** 14단계 조각 (x, y)의 요소들. 길이 하나도 없어 만들지 않은 조각이면 null이다. */
export function loadGroundTile(base: string, x: number, y: number) {
  const name = `${x}-${y}`, cached = tiles.get(name);
  if (cached) { tiles.delete(name); tiles.set(name, cached); return cached; }
  // 자료를 함께 올리지 않은 배포에서는 목록이 없다(없는 주소에 화면 HTML을 돌려주는 서버도 있다). 칸마다 오류를 내지 않고 바닥 없이 둔다.
  index ??= fetch(`${base}index.json`)
    .then(async response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const directory = parseTileDirectory(await response.json() as { tiles?: unknown; pack?: unknown });
      if (!directory) throw new Error("바닥 자료 목록 형식이 올바르지 않습니다.");
      return directory;
    })
    .catch(() => { console.warn("바닥 자료(ground-tiles)를 읽을 수 없어 바닥을 그리지 않습니다."); return EMPTY_DIRECTORY; });
  const loading = index.then(async directory => {
    const bytes = await fetchTileBytes(base, directory, x, y, "바닥 자료 조각");
    if (!bytes) return null;
    return decodeTile(x, y, JSON.parse(await decompressTileText(bytes)) as PackedTile);
  });
  tiles.set(name, loading);
  // 실패한 조각은 다음 요청에서 다시 받는다.
  loading.catch(() => tiles.delete(name));
  if (tiles.size > KEPT) tiles.delete(tiles.keys().next().value!);
  return loading;
}
