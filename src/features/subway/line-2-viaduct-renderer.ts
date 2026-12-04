import type { CustomLayerInterface, Map as MapLibreMap } from "maplibre-gl";
import { Camera, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Scene, WebGLRenderer } from "three";
import type { ModelSources } from "../cinematic/model-sources";
import { visibleViaductSpans, type ViaductSpan } from "./line-2-viaduct";
import { createViaductGeometry, viaductOrigin } from "./line-2-viaduct-mesh";
import { STATION_DETAIL_ZOOM } from "./station-map-geometry";
import { SUBWAY_TRAIN_LAYER_ID } from "./subway-layer-ids";

const id = "line-2-eastern-viaduct";

export function attachLine2Viaduct(map: MapLibreMap, sources?: ModelSources) {
  const meshes = new Map<ViaductSpan, Mesh>();
  const scene = new Scene(), camera = new Camera(), matrix = new Matrix4();
  let renderer: WebGLRenderer | undefined;
  let material: MeshBasicMaterial | MeshStandardMaterial | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const layer: CustomLayerInterface = {
    id, type: "custom", renderingMode: "3d",
    onAdd(loadedMap, gl) {
      matrix.fromArray(loadedMap.transform.getMatrixForModel(viaductOrigin, 0));
      if (sources) {
        sources.set(scene, matrix);
        material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.94 });
        return;
      }
      renderer = new WebGLRenderer({ canvas: loadedMap.getCanvas(), context: gl as WebGL2RenderingContext });
      renderer.autoClear = false;
      material = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
    },
    render(gl, args) {
      if (!renderer || !meshes.size || map.getZoom() < STATION_DETAIL_ZOOM) return;
      camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix).multiply(matrix);
      renderer.resetState();
      try {
        renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        renderer.render(scene, camera);
      } finally {
        renderer.resetState();
      }
    },
    onRemove() {
      sources?.delete(scene);
      for (const mesh of meshes.values()) mesh.geometry.dispose();
      meshes.clear(); scene.clear();
      material?.dispose(); renderer?.dispose();
      material = undefined; renderer = undefined;
    },
  };
  function update() {
    clearTimeout(timer); timer = undefined;
    if (!map.getLayer("background")) return;
    const b = map.getBounds();
    // 고각에서 지표 경계 너머의 고가 상판도 시야에 들어온다.
    const pad = .0009;
    const spans = visibleViaductSpans([
      b.getWest() - pad, b.getSouth() - pad, b.getEast() + pad, b.getNorth() + pad,
    ], map.getZoom());
    if (!spans.length) {
      if (map.getLayer(id)) map.removeLayer(id);
      return;
    }
    if (!map.getLayer(id)) map.addLayer(layer, map.getLayer(SUBWAY_TRAIN_LAYER_ID) ? SUBWAY_TRAIN_LAYER_ID : undefined);
    let changed = false;
    for (const [span, mesh] of meshes) if (!spans.includes(span)) {
      scene.remove(mesh); mesh.geometry.dispose(); meshes.delete(span); changed = true;
    }
    for (const span of spans) if (!meshes.has(span)) {
      const mesh = new Mesh(createViaductGeometry(span), material);
      if (sources) mesh.geometry.computeVertexNormals();
      meshes.set(span, mesh); scene.add(mesh); changed = true;
    }
    if (changed) map.triggerRepaint();
  }
  const queue = () => { timer ??= setTimeout(update, 140); };
  map.on("move", queue); map.on("moveend", update); map.on("style.load", update);
  update();
  return () => {
    clearTimeout(timer);
    map.off("move", queue); map.off("moveend", update); map.off("style.load", update);
    if (map.getLayer(id)) map.removeLayer(id);
  };
}
