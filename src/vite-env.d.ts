/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GA_MEASUREMENT_ID?: string;
  readonly VITE_GROUND_TILES_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
