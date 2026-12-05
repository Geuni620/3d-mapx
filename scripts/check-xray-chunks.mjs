// 실제 프로덕션 번들의 모듈 소유권을 검사한다. 출력은 메모리에만 둔다.
import assert from "node:assert/strict";
import { build } from "vite";

await build({
  logLevel: "error",
  build: { write: false, copyPublicDir: false, reportCompressedSize: false },
  plugins: [{
    name: "check-xray-chunks",
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).filter(output => output.type === "chunk");
      const entry = chunks.find(chunk => chunk.isEntry && chunk.facadeModuleId?.endsWith("/index.html"));
      assert.ok(entry, "지도 진입점 누락");
      const initial = new Set();
      function visit(chunk) {
        if (initial.has(chunk)) return;
        initial.add(chunk);
        for (const file of chunk.imports) if (bundle[file]?.type === "chunk") visit(bundle[file]);
      }
      visit(entry);
      const feature = chunks.filter(chunk => Object.keys(chunk.modules).some(id => id.includes("/subway/xray/")));
      assert.ok(feature.some(chunk => chunk.isDynamicEntry), "엑스레이 동적 진입점 누락");
      const tube = feature.find(chunk => Object.keys(chunk.modules).some(id => id.endsWith("/tunnel-tube-layer.ts")));
      assert.ok(tube?.isDynamicEntry, "엑스레이 활성 시 로드할 터널 청크 누락");
      for (const chunk of feature) assert.ok(!initial.has(chunk), "초기 청크에 엑스레이 구현이 포함됨: " + chunk.fileName);
      const styles = new Set([...initial].flatMap(chunk => [...chunk.viteMetadata.importedCss]));
      for (const chunk of feature) {
        for (const file of chunk.viteMetadata.importedCss) assert.ok(!styles.has(file), "초기 엑스레이 CSS: " + file);
      }
      console.log("기본 진입점의 엑스레이 모듈과 CSS 0개");
    },
  }],
});
