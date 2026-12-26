// 바닥·버스 차로 타일 팩 형식과 HTTP Range 로더.
// Vercel 배포 파일 수를 줄이고 CDN 캐시 한도(10MB) 안에 두려고 14단계 조각 16×16개(PACK_SHIFT=4)를
// 10단계 .pack 파일 하나로 묶어 둔다. 스크립트(scripts/pack-ground-tiles.mjs)와 워커가 같은 상수를 쓴다.

export const PACK_SHIFT = 4;
export const PACK_DIR = "packs";

export interface PackedIndex {
  shift: number;
  dir: string;
  /** "px-py" -> [dx, dy, byteLength, ...] 순서의 평탄 배열. offset은 앞에서부터 누적한다. */
  shards: Record<string, number[]>;
}

interface TileSlice {
  path: string;
  start: number;
  end: number;
}

export type TileDirectory =
  | { mode: "loose"; tiles: Set<string> }
  | { mode: "packed"; slices: Map<string, TileSlice> };

const SHARD_KEY = /^(\d+)-(\d+)$/;

function isPackedIndex(value: unknown): value is PackedIndex {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.shift !== "number" || !Number.isInteger(candidate.shift) || candidate.shift < 0) return false;
  if (typeof candidate.dir !== "string" || candidate.dir.length === 0) return false;
  if (!candidate.shards || typeof candidate.shards !== "object" || Array.isArray(candidate.shards)) return false;
  return true;
}

/** index.json에서 팩 목록 또는 기존 낱개 목록을 읽어 조회 구조를 만든다. 형식이 맞지 않으면 null이다. */
export function parseTileDirectory(index: { tiles?: unknown; pack?: unknown }): TileDirectory | null {
  if (index.pack !== undefined && index.pack !== null) {
    if (!isPackedIndex(index.pack)) return null;
    const { shift, dir, shards } = index.pack;
    const span = 2 ** shift;
    const slices = new Map<string, TileSlice>();
    for (const [shardKey, entries] of Object.entries(shards)) {
      const match = SHARD_KEY.exec(shardKey);
      if (!match || !Array.isArray(entries) || entries.length % 3 !== 0) return null;
      const px = Number(match[1]);
      const py = Number(match[2]);
      const path = `${dir}/${shardKey}.pack`;
      let offset = 0;
      for (let i = 0; i < entries.length; i += 3) {
        const dx = entries[i];
        const dy = entries[i + 1];
        const length = entries[i + 2];
        if (
          !Number.isInteger(dx) || dx < 0 || dx >= span ||
          !Number.isInteger(dy) || dy < 0 || dy >= span ||
          !Number.isInteger(length) || length <= 0
        ) return null;
        slices.set(`${px * span + dx}-${py * span + dy}`, { path, start: offset, end: offset + length - 1 });
        offset += length;
      }
    }
    return { mode: "packed", slices };
  }
  if (Array.isArray(index.tiles) && index.tiles.every((name): name is string => typeof name === "string")) {
    return { mode: "loose", tiles: new Set(index.tiles) };
  }
  return null;
}

/** 디렉터리에서 (x, y) 조각의 원본 바이트를 읽는다. 목록에 없는 조각이면 null이다. */
export async function fetchTileBytes(
  base: string,
  directory: TileDirectory,
  x: number,
  y: number,
  label: string,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const name = `${x}-${y}`;
  if (directory.mode === "loose") {
    if (!directory.tiles.has(name)) return null;
    const response = await fetch(`${base}${name}.json.gz`);
    if (!response.ok) throw new Error(`${label} ${name}을 읽을 수 없습니다.`);
    return new Uint8Array(await response.arrayBuffer());
  }
  const slice = directory.slices.get(name);
  if (!slice) return null;
  const expected = slice.end - slice.start + 1;
  const response = await fetch(`${base}${slice.path}`, {
    headers: { Range: `bytes=${slice.start}-${slice.end}` },
  });
  if (!response.ok) throw new Error(`${label} ${name}을 읽을 수 없습니다.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (response.status === 206) {
    if (bytes.byteLength !== expected) throw new Error(`${label} ${name}의 길이가 맞지 않습니다.`);
    return bytes;
  }
  // Range를 무시하고 200 전체 응답을 돌려주는 프록시·개발 서버에서는 필요한 구간만 잘라 쓴다.
  if (response.status === 200 && bytes.byteLength >= slice.end + 1) {
    return bytes.slice(slice.start, slice.end + 1);
  }
  throw new Error(`${label} ${name}의 응답 형식(${response.status})이 올바르지 않습니다.`);
}

/** gzip 머리(1f 8b)가 있으면 풀고, 서버가 이미 풀어 보냈으면 UTF-8로 바로 읽는다. */
export async function decompressTileText(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (bytes[0] !== 31 || bytes[1] !== 139) return new TextDecoder().decode(bytes);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
