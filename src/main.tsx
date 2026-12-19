import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { SeoulSubwayExplorer } from "./features/subway/seoul-subway-explorer";
import "./index.css";
import "maplibre-gl/dist/maplibre-gl.css";

const SantaAssetStudio = lazy(() =>
  import("./features/christmas/santa-studio/santa-asset-studio").then(m => ({ default: m.SantaAssetStudio })),
);

export function App() {
  const isSantaStudio =
    typeof location !== "undefined" && new URLSearchParams(location.search).get("santa-studio") === "1";
  if (isSantaStudio) {
    return (
      <Suspense fallback={null}>
        <SantaAssetStudio />
      </Suspense>
    );
  }
  return <SeoulSubwayExplorer />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
