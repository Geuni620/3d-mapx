import { useEffect } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../../app/seoul-daylight";
import type { SubwayLineNumber } from "../subway-constants";
import { attachTunnelTubeLayer } from "./tunnel-tube-layer";

export default function TunnelTubes({ theme, line }: { theme: MapTheme; line?: SubwayLineNumber }) {
  const { current } = useMap();
  useEffect(() => {
    const map = current?.getMap();
    if (map) return attachTunnelTubeLayer(map, { id: "subway-tunnel-tubes", theme, opacity: 0.85, highlightedLine: line });
  }, [current, theme, line]);
  return null;
}
