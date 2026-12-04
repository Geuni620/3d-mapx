import { useContext, useEffect } from "react";
import { CinematicSources } from "../cinematic/model-sources";
import { useMap } from "react-map-gl/maplibre";
import { attachLine2Viaduct } from "./line-2-viaduct-renderer";

export default function Line2ViaductLayer() {
  const { current: ref } = useMap();
  const sources = useContext(CinematicSources);
  useEffect(() => {
    const map = ref?.getMap();
    if (map) return attachLine2Viaduct(map, sources);
  }, [ref, sources]);
  return null;
}
