// GLB 모델의 지오메트리를 meshopt로, 텍스처를 WebP로 압축해 전송 용량을 줄인다.
import { readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import {
  EXTMeshoptCompression,
  EXTTextureWebP,
  KHRMaterialsUnlit,
  KHRMeshQuantization,
} from "@gltf-transform/extensions";
import { dedup, reorder, textureCompress } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const DEFAULT_TARGETS = ["public/rolling-stock", "public/station-models"];
const WEBP_QUALITY = 88;

async function collectGlbFiles(target) {
  const info = await stat(target);
  if (info.isFile()) return target.endsWith(".glb") ? [target] : [];
  const entries = await readdir(target, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(target, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectGlbFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith(".glb")) {
      files.push(fullPath);
    }
  }
  return files;
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function formatSavings(before, after) {
  const saved = before - after;
  const pct = before > 0 ? (saved / before) * 100 : 0;
  return `${pct.toFixed(1)}%`;
}

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);

const io = new NodeIO()
  .registerExtensions([
    EXTMeshoptCompression,
    EXTTextureWebP,
    KHRMaterialsUnlit,
    KHRMeshQuantization,
  ])
  .registerDependencies({
    "meshopt.encoder": MeshoptEncoder,
    "meshopt.decoder": MeshoptDecoder,
  });

const targets = process.argv.slice(2);
const rootTargets = targets.length > 0 ? targets : DEFAULT_TARGETS;
const files = (
  await Promise.all(rootTargets.map((target) => collectGlbFiles(target)))
)
  .flat()
  .sort();

if (files.length === 0) {
  console.log("압축할 GLB 파일이 없습니다.");
  process.exit(0);
}

let totalBefore = 0;
let totalAfter = 0;

for (const file of files) {
  const before = (await stat(file)).size;
  const document = await io.read(file);

  // KHR_mesh_quantization(quantize)은 노드에 scale/translation을 추가해
  // InstancedMesh 배치와 차량 정차 경계(-9.5~9.5)를 깨뜨릴 수 있어 제외한다.
  await document.transform(
    dedup(),
    reorder({ encoder: MeshoptEncoder }),
    textureCompress({
      encoder: sharp,
      targetFormat: "webp",
      quality: WEBP_QUALITY,
    }),
  );

  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });

  await io.write(file, document);

  const after = (await stat(file)).size;
  totalBefore += before;
  totalAfter += after;

  const rel = relative(process.cwd(), file);
  console.log(
    `${rel}: ${formatBytes(before)} -> ${formatBytes(after)} (-${formatSavings(before, after)})`,
  );
}

console.log(
  `\n합계 (${files.length}개): ${formatBytes(totalBefore)} -> ${formatBytes(totalAfter)} ` +
    `(${totalBefore.toLocaleString()} B -> ${totalAfter.toLocaleString()} B, -${formatSavings(totalBefore, totalAfter)})`,
);
