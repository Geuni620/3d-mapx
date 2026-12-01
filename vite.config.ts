import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createSubwayPositionHandler } from "./server/subway-position.ts";
import { LINE_2_POSITION_PATH } from "./shared/subway-position.ts";

export default defineConfig(({ mode }) => ({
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
