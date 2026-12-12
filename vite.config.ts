/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createSubwayPositionHandler } from "./server/subway-position.ts";
import { LINE_2_POSITION_PATH } from "./shared/subway-position.ts";

export default defineConfig(({ mode }) => ({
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
      name: "subway-position",
      configureServer(server) {
        const { SEOUL_SUBWAY_API_KEY } = loadEnv(mode, server.config.envDir, "SEOUL_SUBWAY_API_KEY");
        const handle = createSubwayPositionHandler({ apiKey: SEOUL_SUBWAY_API_KEY });
        server.middlewares.use(async (request, response, next) => {
          const url = new URL(request.url ?? "/", "http://localhost");
          if (url.pathname !== LINE_2_POSITION_PATH) return next();
          const result = await handle(url, request.method ?? "GET");
          response.writeHead(result.status, Object.fromEntries(result.headers));
          response.end(await result.text());
        });
      },
    },
  ],
}));
