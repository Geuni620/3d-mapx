import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../../app/seoul-daylight";
import { stationById, type CapitalStation } from "../capital-network";
import type { SubwayLineNumber } from "../subway-constants";
import { overviewStation, overviewStations, undergroundNetworkBounds } from "./overview-station";
import { xraySurface } from "./xray-surface";
import "./xray.css";

const Tubes = lazy(() => import("./tunnel-tubes"));

function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function spotLabel(station: CapitalStation): string {
  const base = station.name.split("(")[0];
  return base === "동대문역사문화공원" ? "동대문" : base;
}

export default function XrayOverview({
  theme,
  focusedLine,
  initialStationId,
  close,
}: {
  theme: MapTheme;
  focusedLine?: SubwayLineNumber;
  initialStationId?: string;
  close: () => void;
}) {
  const { current } = useMap();
  const map = current?.getMap();
  const [activeSpotId, setActiveSpotId] = useState<string | "network" | null>(() => initialStationId ?? null);
  const finish = useRef(close);
  finish.current = close;
  const initialStationRef = useRef(initialStationId);

  useEffect(() => {
    if (!map) return;
    const surface = xraySurface(map, theme, false);
    surface.set(true);
    return () => surface.dispose();
  }, [map, theme]);

  useEffect(() => {
    if (!map) return;
    const duration = prefersReducedMotion() ? 0 : 650;
    const initialId = initialStationRef.current;
    if (initialId) {
      const station = stationById.get(initialId) ?? overviewStations[0];
      const view = overviewStation(station);
      map.easeTo({ center: view.center, zoom: 16.8, pitch: 58, bearing: 25, duration });
    } else if (map.getPitch() < 35) {
      map.easeTo({ pitch: 50, duration });
    }

    const clearSpot = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) setActiveSpotId(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish.current();
    };
    map.on("dragstart", clearSpot);
    map.on("zoomstart", clearSpot);
    map.on("rotatestart", clearSpot);
    window.addEventListener("keydown", escape);
    return () => {
      map.off("dragstart", clearSpot);
      map.off("zoomstart", clearSpot);
      map.off("rotatestart", clearSpot);
      window.removeEventListener("keydown", escape);
    };
  }, [map]);

  function focusNetwork() {
    if (!map) return;
    setActiveSpotId("network");
    map.fitBounds(undergroundNetworkBounds(), {
      padding: { top: 76, bottom: 92, left: 48, right: 48 },
      pitch: 48,
      bearing: 0,
      duration: prefersReducedMotion() ? 0 : 750,
    });
  }

  function focusSpot(stationId: string) {
    const station = stationById.get(stationId);
    if (!map || !station) return;
    setActiveSpotId(stationId);
    const view = overviewStation(station);
    map.easeTo({
      center: view.center,
      zoom: 16.8,
      pitch: 58,
      bearing: 25,
      duration: prefersReducedMotion() ? 0 : 750,
    });
  }

  return (
    <>
      <Suspense fallback={null}><Tubes theme={theme} line={focusedLine} /></Suspense>
      <div className="xray-dock" role="region" aria-label="지하 X-ray 탐색">
        <span className="xray-dock-badge"><i aria-hidden="true" />지하 X-ray</span>
        <span className="xray-dock-divider" aria-hidden="true" />
        <button
          type="button"
          className="xray-dock-btn"
          aria-pressed={activeSpotId === "network"}
          onClick={focusNetwork}
        >
          전체
        </button>
        <div className="xray-dock-spots" role="group" aria-label="주요 지하 환승역">
          {overviewStations.map(spot => (
            <button
              key={spot.id}
              type="button"
              className="xray-dock-btn"
              title={spot.name.split("(")[0]}
              aria-pressed={activeSpotId === spot.id}
              onClick={() => focusSpot(spot.id)}
            >
              {spotLabel(spot)}
            </button>
          ))}
        </div>
        <button type="button" className="xray-dock-close" aria-label="지하 X-ray 끄기" onClick={close}>×</button>
      </div>
    </>
  );
}
