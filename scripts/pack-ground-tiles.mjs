// 바닥·버스 차로 낱개 조각(.json.gz)을 10단계 .pack 파일로 묶는다.
// 사용법: node scripts/pack-ground-tiles.mjs [원본 폴더] <출력 폴더>
// Vercel 배포 파일 수를 줄이고 각 파일이 CDN 캐시 한도(10MB) 안에 들도록 16×16 조각을 하나로 합친다.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { PACK_DIR, PACK_SHIFT } from "../src/features/ground-spike/ground-tile-pack.ts";

const ROOT = new URL("../", import.meta.url);
const srcArg = process.argv[2];
const outArg = process.argv[3];
if (!outArg) {
  console.error("사용법: node scripts/pack-ground-tiles.mjs [원본 폴더] <출력 폴더>");
  process.exit(1);
}

const SRC = srcArg ? new URL(srcArg.replace(/\/?$/, "/"), `file://${process.cwd()}/`) : new URL("public/ground-tiles/", ROOT);
const OUT = new URL(outArg.replace(/\/?$/, "/"), `file://${process.cwd()}/`);
const MAX_SHARD_BYTES = 10 * 1024 * 1024;
const SPAN = 2 ** PACK_SHIFT;

function packDirectory(label, srcDir, outDir) {
  const index = JSON.parse(readFileSync(new URL("index.json", srcDir), "utf8"));
  if (!Array.isArray(index.tiles)) throw new Error(`${label}: index.json에 tiles 배열이 없습니다.`);

  const groups = new Map();
  for (const name of index.tiles) {
    const match = /^(\d+)-(\d+)$/.exec(name);
    if (!match) throw new Error(`${label}: 잘못된 조각 이름 ${name}`);
    const x = Number(match[1]);
    const y = Number(match[2]);
    const px = x >> PACK_SHIFT;
    const py = y >> PACK_SHIFT;
    const key = `${px}-${py}`;
    const list = groups.get(key);
    const entry = { name, dx: x - px * SPAN, dy: y - py * SPAN };
    if (list) list.push(entry);
    else groups.set(key, [entry]);
  }

  const packsDir = new URL(`${PACK_DIR}/`, outDir);
  mkdirSync(packsDir, { recursive: true });

  const shards = {};
  let totalBytes = 0;
  let maxBytes = 0;
  let tileCount = 0;
  for (const shardKey of [...groups.keys()].sort()) {
    const entries = groups.get(shardKey).sort((a, b) => a.dx - b.dx || a.dy - b.dy);
    const chunks = [];
    const manifest = [];
    let shardBytes = 0;
    for (const entry of entries) {
      const data = readFileSync(new URL(`${entry.name}.json.gz`, srcDir));
      chunks.push(data);
      manifest.push(entry.dx, entry.dy, data.byteLength);
      shardBytes += data.byteLength;
      tileCount++;
    }
    if (shardBytes > MAX_SHARD_BYTES) {
      throw new Error(`${label}: ${shardKey}.pack 크기(${(shardBytes / 1048576).toFixed(2)} MB)가 10 MB 한도를 넘었습니다.`);
    }
    writeFileSync(new URL(`${shardKey}.pack`, packsDir), Buffer.concat(chunks));
    shards[shardKey] = manifest;
    totalBytes += shardBytes;
    if (shardBytes > maxBytes) maxBytes = shardBytes;
  }

  const { tiles: _ignored, ...metadata } = index;
  void _ignored;
  writeFileSync(
    new URL("index.json", outDir),
    JSON.stringify({ ...metadata, pack: { shift: PACK_SHIFT, dir: PACK_DIR, shards } }),
  );
  console.log(
    `${label}: ${tileCount}조각 → ${Object.keys(shards).length}팩, 최대 ${(maxBytes / 1048576).toFixed(2)} MB, 합계 ${(totalBytes / 1048576).toFixed(2)} MB`,
  );
}

rmSync(OUT, { recursive: true, force: true });
packDirectory("ground-tiles", SRC, OUT);
packDirectory("bus-lanes", new URL("bus-lanes/", SRC), new URL("bus-lanes/", OUT));
