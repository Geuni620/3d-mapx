import { useContext, useEffect } from "react";
import { useMap } from "react-map-gl/maplibre";
import { Color, DoubleSide, Matrix4, Mesh, MeshStandardMaterial, Scene } from "three";
import type { StationSolids } from "../subway/station-map-geometry";
import { CinematicSources } from "./model-sources";
import { extrudedSurfaces, type Coordinate } from "./extruded-surfaces";

export default function StationSurfaces({ data }: { data: StationSolids }) {
  const sources = useContext(CinematicSources);
  const { current: ref } = useMap();
  useEffect(() => {
    const map = ref?.getMap();
    if (!sources || !map || !data.features.length) return;
    const anchor = data.features[0].geometry.coordinates[0][0] as Coordinate;
    const batch = extrudedSurfaces(anchor), color = new Color();
    for (const { geometry, properties } of data.features) {
      batch.add(geometry.coordinates, properties.base, properties.top, color.set(properties.color));
    }
    const scene = new Scene(), material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.86 });
    const geometries = batch.geometries();
    for (const geometry of geometries) scene.add(new Mesh(geometry, material));
    sources.set(scene, new Matrix4().fromArray(map.transform.getMatrixForModel(anchor, 0)));
    map.triggerRepaint();
    return () => {
      sources.delete(scene);
      for (const geometry of geometries) geometry.dispose();
      material.dispose();
      map.triggerRepaint();
    };
  }, [data, sources, ref]);
  return null;
}
