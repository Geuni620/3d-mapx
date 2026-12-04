import { useEffect } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../../app/seoul-daylight";
import { attachTunnelTubeLayer } from "./tunnel-tube-layer";

export default function TunnelTubePreview({ theme }: { theme: MapTheme }) {
  const { current: ref } = useMap();
  useEffect(() => {
    const map = ref?.getMap();
    if (!map || new URLSearchParams(location.search).get("sample") !== "2001") return;
    // 평일 05:31의 2001열차를 지상에서 보는 개발용 고정 구도다.
    const frameSample = () => map.jumpTo({
      center: [127.07074, 37.51055], elevation: -12.45, zoom: 19.4, pitch: 59, bearing: 27,
    });
    const frame = requestAnimationFrame(frameSample);
    map.once("load", frameSample);
    return () => { cancelAnimationFrame(frame); map.off("load", frameSample); };
  }, [ref]);
  useEffect(() => {
    const map = ref?.getMap();
    if (map) return attachTunnelTubeLayer(map, { id: "subway-tunnel-tubes", theme, opacity: 0.85 });
  }, [ref, theme]);
  return <small className="station-map-key" style={{ bottom: "auto", top: 60, pointerEvents: "none" }}>
    터널 단면 · 앱 추정
  </small>;
}
