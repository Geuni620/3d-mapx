/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createSubwayPositionHandler } from "./server/subway-position.ts";
import { LINE_2_POSITION_PATH } from "./shared/subway-position.ts";
import { normalizeGaMeasurementId } from "./src/app/analytics.ts";

export default defineConfig(({ command, mode }) => ({
  test: {
    // 실제 계산망을 만들고 패널을 그리는 테스트는 함께 돌 때 기본 5초를 넘긴다.
    testTimeout: 60_000,
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // 첫 화면에서 함께 쓰는 두 노선망을 묶어 초기 요청 수를 유지한다.
          groups: [{
            name: "map-rail-network",
            test: /\/features\/(?:subway\/osm-subway-network|travel-time\/regional-lines)\.ts$/,
          }],
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "google-analytics",
      transformIndexHtml() {
        // 개발 서버·테스트·측정 ID 미설정 빌드에는 추적 스크립트를 넣지 않는다.
        if (command !== "build") return;
        const env = loadEnv(mode, process.cwd(), "VITE_");
        const measurementId = normalizeGaMeasurementId(env.VITE_GA_MEASUREMENT_ID);
        if (!measurementId) return;
        return [
          {
            tag: "script",
            attrs: {
              async: true,
              src: `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`,
            },
            injectTo: "head",
          },
          {
            tag: "script",
            children: [
              "window.dataLayer = window.dataLayer || [];",
              "function gtag(){dataLayer.push(arguments);}",
              "gtag('js', new Date());",
              `gtag('config', ${JSON.stringify(measurementId)});`,
            ].join(""),
            injectTo: "head",
          },
        ];
      },
    },
    {
      name: "subway-position",
      configureServer(server) {
        const { SEOUL_SUBWAY_API_KEY } = loadEnv(mode, server.config.envDir, "SEOUL_SUBWAY_API_KEY");
        const handle = createSubwayPositionHandler({ apiKey: SEOUL_SUBWAY_API_KEY });
        server.middlewares.use((request, response, next) => {
          const url = new URL(request.url ?? "/", "http://localhost");
          if (url.pathname !== LINE_2_POSITION_PATH) return next();
          // 비동기 실패가 처리되지 않은 채 사라지지 않도록 next로 넘긴다.
          handle(url, request.method ?? "GET")
            .then(async result => {
              response.writeHead(result.status, Object.fromEntries(result.headers));
              response.end(await result.text());
            })
            .catch(next);
        });
      },
    },
  ],
}));
