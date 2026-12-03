import { useEffect } from "react";
import { useMap } from "react-map-gl/maplibre";
import { Camera, DirectionalLight, HemisphereLight, MathUtils, Matrix4, Scene, WebGLRenderer } from "three";
import type { CustomLayerInterface, FilterSpecification } from "maplibre-gl";
import { loadStationExterior } from "./jayang-exterior";
import type { StationSite } from "./station-sites";

type MapRef = import("maplibre-gl").Map;
const replacements = new WeakMap<MapRef,{ original: FilterSpecification | null; keys:Set<string> }>();
function replaceFootprint(map: MapRef, site: StationSite, active: boolean) {
  if (!["building","elevated","viaduct"].includes(site.kind) || !map.getLayer("building")) return;
  let state=replacements.get(map);
  if (!state && !active) return;
  if (!state) {
    state={original:map.getFilter("building") ?? null,keys:new Set()};
    replacements.set(map,state);
  }
  if (active) state.keys.add(site.key); else state.keys.delete(site.key);
  const exclusions = [...state.keys].map(key=>["!",["has",key+"_exterior"]]);
  if (state.keys.size) map.setFilter("building",["all",...state.original ? [state.original] : [],...exclusions] as FilterSpecification);
  else { map.setFilter("building",state.original);replacements.delete(map); }
}

export default function StationExteriorLayer({ site,onReady }: { site:StationSite; onReady: (key:string, ready: boolean) => void }) {
  const layerId = site.key+"-station-exterior";
  const { current: mapRef } = useMap();
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;
    let active = true, loading = false, failed = false;
    let model: Awaited<ReturnType<typeof loadStationExterior>> | undefined;
    const scene = new Scene(), camera = new Camera(), frame = new Matrix4();
    const rotation = new Matrix4().makeRotationY(MathUtils.degToRad(90 - site.bearing));
    const sun = new DirectionalLight(0xfff5df, 1.75);
    sun.position.set(-40, 80, 30);
    scene.add(sun, new HemisphereLight(0xf1f6fc, 0xa89e8b, 2.15));
    let renderer: WebGLRenderer | undefined;
    const layer: CustomLayerInterface = {
      id: layerId, type: "custom", renderingMode: "3d",
      onAdd(_map, gl) {
        renderer = new WebGLRenderer({ canvas: map!.getCanvas(), context: gl as WebGL2RenderingContext });
        renderer.autoClear = false;
        replaceFootprint(map!,site,true);
      },
      render(gl, args) {
        if (!model || !renderer || !inView()) return;
        frame.fromArray(map!.transform.getMatrixForModel(site.anchor, 0)).multiply(rotation);
        camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix).multiply(frame);
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        renderer.resetState();
        renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        renderer.render(scene, camera);
        renderer.resetState();
      },
      onRemove() {
        // 지도와 공유하는 WebGL 컨텍스트는 MapLibre가 소유한다.
        renderer?.dispose();
        renderer = undefined;
        replaceFootprint(map!,site,false);
        if (active) onReady(site.key,false);
      },
    };
    function inView() {
      const b = map!.getBounds();
      const [w,s,e,n]=site.bounds;
      return map!.getZoom() >= 16 && b.getWest()<e+.0003 && b.getEast()>w-.0003 && b.getSouth()<n+.0003 && b.getNorth()>s-.0003;
    }
    function sync() {
      if (!active) return;
      if (!inView()) {
        if (map!.getLayer(layerId)) map!.removeLayer(layerId);
        failed = false;
        onReady(site.key,false); return;
      }
      if (!map!.getLayer("building")) return;
      if (model) {
        // 기존 노선은 심도와 관계없이 그리는 오버레이다. 역 내부의 선이 외벽을 뚫고 보이지 않게 외관을 뒤에 그린다.
        if (!map!.getLayer(layerId)) map!.addLayer(layer);
        onReady(site.key,true);
        return;
      }
      if (loading || failed) return;
      loading = true;
      void loadStationExterior(site.file).then(result => {
        if (!active) { result.dispose(); return; }
        model = result;
        scene.add(result.scene);
        sync();
        map!.triggerRepaint();
      }).catch(() => { loading = false; failed = true; });
    }
    sync();
    map.on("moveend", sync); map.on("style.load", sync); map.on("idle", sync);
    return () => {
      active = false;
      map.off("moveend", sync); map.off("style.load", sync); map.off("idle", sync);
      if (map.getLayer(layerId)) map.removeLayer(layerId);
      model?.dispose(); scene.clear();
      onReady(site.key,false);
    };
  }, [mapRef, onReady, site, layerId]);
  return null;
}
