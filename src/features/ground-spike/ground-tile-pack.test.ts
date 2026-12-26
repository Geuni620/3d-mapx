import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PACK_DIR,
  PACK_SHIFT,
  decompressTileText,
  fetchTileBytes,
  parseTileDirectory,
} from "./ground-tile-pack";

describe("ground-tile-pack", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("packed index를 누적 offset과 타일 좌표로 푼다", () => {
    const dir = parseTileDirectory({
      pack: {
        shift: PACK_SHIFT,
        dir: PACK_DIR,
        shards: { "873-396": [7, 10, 12, 8, 10, 5] },
      },
    });
    expect(dir?.mode).toBe("packed");
    if (!dir || dir.mode !== "packed") return;
    expect(dir.slices.get("13975-6346")).toEqual({ path: "packs/873-396.pack", start: 0, end: 11 });
    expect(dir.slices.get("13976-6346")).toEqual({ path: "packs/873-396.pack", start: 12, end: 16 });
    expect(dir.slices.has("13975-6347")).toBe(false);
  });

  it("loose index와 호환되고 잘못된 형식은 null을 돌려준다", () => {
    const loose = parseTileDirectory({ tiles: ["13975-6346"] });
    expect(loose).toEqual({ mode: "loose", tiles: new Set(["13975-6346"]) });
    expect(parseTileDirectory({})).toBeNull();
    expect(parseTileDirectory({ pack: { shift: -1, dir: "packs", shards: {} } })).toBeNull();
    expect(parseTileDirectory({ pack: { shift: 4, dir: "packs", shards: { bad: [0, 0, 5] } } })).toBeNull();
    expect(parseTileDirectory({ pack: { shift: 4, dir: "packs", shards: { "1-2": [0, 0] } } })).toBeNull();
  });

  it("packed 모드에서 206 Range 응답을 그대로 반환한다", async () => {
    const dir = parseTileDirectory({
      pack: { shift: 4, dir: "packs", shards: { "873-396": [7, 10, 4] } },
    })!;
    const slice = new Uint8Array([10, 20, 30, 40]);
    const fetchMock = vi.fn().mockResolvedValue(new Response(slice, { status: 206 }));
    vi.stubGlobal("fetch", fetchMock);

    const bytes = await fetchTileBytes("https://example.test/ground-tiles/", dir, 13975, 6346, "바닥 자료 조각");
    expect(Array.from(bytes ?? [])).toEqual([10, 20, 30, 40]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.test/ground-tiles/packs/873-396.pack",
      { headers: { Range: "bytes=0-3" } },
    );
  });

  it("Range를 무시한 200 전체 응답에서는 필요한 구간만 잘라 반환한다", async () => {
    const dir = parseTileDirectory({
      pack: { shift: 4, dir: "packs", shards: { "873-396": [7, 10, 3, 8, 10, 4] } },
    })!;
    const full = new Uint8Array([1, 2, 3, 4, 5, 6, 7]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(full, { status: 200 })));

    const bytes = await fetchTileBytes("https://example.test/ground-tiles/", dir, 13976, 6346, "바닥 자료 조각");
    expect(Array.from(bytes ?? [])).toEqual([4, 5, 6, 7]);
  });

  it("목록에 없는 조각은 fetch 없이 null을 돌려주고 loose 모드는 .json.gz를 받는다", async () => {
    const loose = parseTileDirectory({ tiles: ["13975-6346"] })!;
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([9, 8]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchTileBytes("https://example.test/", loose, 1, 2, "바닥 자료 조각")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    const bytes = await fetchTileBytes("https://example.test/", loose, 13975, 6346, "바닥 자료 조각");
    expect(Array.from(bytes ?? [])).toEqual([9, 8]);
    expect(fetchMock).toHaveBeenCalledWith("https://example.test/13975-6346.json.gz");
  });

  it("평문 UTF-8과 gzip 바이트를 모두 푼다", async () => {
    const plain = new TextEncoder().encode('{"ok":"서울"}');
    expect(await decompressTileText(plain)).toBe('{"ok":"서울"}');
    const zipped = new Uint8Array(gzipSync(Buffer.from('{"ok":"버스"}', "utf8")));
    expect(await decompressTileText(zipped)).toBe('{"ok":"버스"}');
  });
});
