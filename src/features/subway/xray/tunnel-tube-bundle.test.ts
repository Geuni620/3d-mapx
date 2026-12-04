import { resolve } from "node:path";
import { build } from "vite";
import { expect, it } from "vitest";

it("지도 진입점에서 개발 토글은 동적 청크이고 기본 프로덕션 그래프에는 터널 모듈이 없다", async () => {
  const entry = resolve("src/components/seoul-subway-map.tsx");
  async function chunks(dev: boolean) {
    const result = await build({
      configFile: false, logLevel: "silent", publicDir: false,
      define: { "import.meta.env.DEV": JSON.stringify(dev) },
      build: {
        write: false, minify: false, modulePreload: false,
        rolldownOptions: {
          input: entry, preserveEntrySignatures: "strict",
          // 실제 지도와 터널 모듈은 번들링하고 이 검사와 무관한 지도 데이터·외부 라이브러리만 제외한다.
          external: (id, importer) => Boolean(importer) && !id.includes("/xray/")
            && !id.startsWith("./tunnel-tube-"),
        },
      },
    });
    const [bundle] = Array.isArray(result) ? result : [result];
    if (!("output" in bundle)) throw new Error("단일 빌드 결과가 필요합니다.");
    return bundle.output.filter(file => file.type === "chunk");
  }
  const dev = await chunks(true);
  const deferred = dev.find(chunk => chunk.isDynamicEntry && Object.keys(chunk.modules).some(id => id.endsWith("/tunnel-tube-layer.ts")));
  expect(deferred).toBeDefined();
  expect(dev.find(chunk => chunk.isEntry)?.dynamicImports).toContain(deferred!.fileName);
  const production = await chunks(false);
  expect(production.flatMap(chunk => Object.keys(chunk.modules)).filter(id => id.includes("/xray/"))).toEqual([]);
  expect(production.find(chunk => chunk.isEntry)?.dynamicImports.some(id => id.includes("tunnel"))).toBe(false);
});
