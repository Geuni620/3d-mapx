import { useEffect } from "react";
import { useMap } from "react-map-gl/maplibre";
import { attachLine2Viaduct } from "./line-2-viaduct-renderer";

export default function Line2ViaductLayer() {
  const { current: ref } = useMap();
  useEffect(() => {
    const map = ref?.getMap();
    if (map) return attachLine2Viaduct(map);
  }, [ref]);
  return null;
}
