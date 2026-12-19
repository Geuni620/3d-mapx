import { useEffect, useRef } from "react";
import { useMap } from "react-map-gl/maplibre";
import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as LibreMap,
} from "maplibre-gl";
import { AmbientLight, Camera, DirectionalLight, Matrix4, Scene, type WebGLRenderer } from "three";
import { acquireMapRenderer, renderWithMapRenderer } from "../../app/shared-map-renderer";
import { SUBWAY_STATION_LABEL_LAYER_ID } from "../subway/subway-layer-ids";
import {
  CHRISTMAS_FIREWORKS_SITES,
  createChristmasFireworksModel,
  type ChristmasFireworksModel,
} from "./christmas-fireworks-model";
import {
  CHRISTMAS_TREE_PLACEMENTS,
  createChristmasTreeModel,
  type ChristmasTreeModel,
  type ChristmasTreePlacement,
} from "./christmas-tree-model";
import {
  createSantaSleighModel,
  SANTA_SLEIGH_ROUTES,
  type SantaSleighModel,
} from "./santa-sleigh-model";

const CHRISTMAS_TREE_LAYER_ID = "christmas-tree-landmarks";

function createChristmasTreeCustomLayer(
  placements: readonly ChristmasTreePlacement[],
  getSnowProgress: () => number,
): CustomLayerInterface {
  let map: LibreMap | undefined;
  let renderer: WebGLRenderer | undefined;
  let releaseRenderer: (() => void) | undefined;
  let trees: { placement: ChristmasTreePlacement; model: ChristmasTreeModel; merc: MercatorCoordinate }[] = [];
  let sleighs: SantaSleighModel[] = [];
  let fireworks: ChristmasFireworksModel[] = [];
  const scene = new Scene();
  const camera = new Camera();
  const localToMercator = new Matrix4();
  const flipY = new Matrix4().makeScale(1, -1, 1);
  let anchor: MercatorCoordinate | undefined;
  let repaintRaf = 0;
  let reducedMotion = false;

  function dispose() {
    if (repaintRaf) cancelAnimationFrame(repaintRaf);
    repaintRaf = 0;
    for (const item of trees) {
      scene.remove(item.model.group);
      item.model.dispose();
    }
    trees = [];
    for (const sleigh of sleighs) {
      scene.remove(sleigh.group);
      sleigh.dispose();
    }
    sleighs = [];
    for (const fw of fireworks) {
      scene.remove(fw.group);
      fw.dispose();
    }
    fireworks = [];
    releaseRenderer?.();
    releaseRenderer = undefined;
    renderer = undefined;
    scene.clear();
    map = undefined;
  }

  return {
    id: CHRISTMAS_TREE_LAYER_ID,
    type: "custom",
    renderingMode: "3d",
    onAdd(nextMap, gl) {
      map = nextMap;
      reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const acquired = acquireMapRenderer(nextMap, gl);
      renderer = acquired.renderer;
      releaseRenderer = acquired.release;

      const ambient = new AmbientLight(0xffe6c4, 1.35);
      const sun = new DirectionalLight(0xfff1d6, 1.45);
      sun.position.set(1.2, -1.6, 2.4);
      const warmFill = new DirectionalLight(0xffb85c, 0.85);
      warmFill.position.set(-1.5, 1.1, 1.2);
      scene.add(ambient, sun, warmFill);

      anchor = MercatorCoordinate.fromLngLat(
        { lng: placements[0].longitude, lat: placements[0].latitude },
        0,
      );
      localToMercator
        .makeTranslation(anchor.x, anchor.y, anchor.z)
        .multiply(flipY);

      trees = placements.map(placement => {
        const model = createChristmasTreeModel(
          placement.heightMeters,
          placement.glowRadiusMeters,
          placement.withRink ?? true,
        );
        const merc = MercatorCoordinate.fromLngLat(
          { lng: placement.longitude, lat: placement.latitude },
          0,
        );
        const meterScale = merc.meterInMercatorCoordinateUnits();
        model.group.position.set(merc.x - anchor!.x, anchor!.y - merc.y, merc.z - anchor!.z);
        model.group.scale.setScalar(meterScale);
        scene.add(model.group);
        return { placement, model, merc };
      });

      sleighs = SANTA_SLEIGH_ROUTES.map(route => {
        const sleigh = createSantaSleighModel(route);
        const merc = MercatorCoordinate.fromLngLat({ lng: route.centerLng, lat: route.centerLat }, 0);
        const meterScale = merc.meterInMercatorCoordinateUnits();
        sleigh.group.position.set(merc.x - anchor!.x, anchor!.y - merc.y, merc.z - anchor!.z);
        sleigh.group.scale.setScalar(meterScale);
        scene.add(sleigh.group);
        return sleigh;
      });

      fireworks = CHRISTMAS_FIREWORKS_SITES.map(site => {
        const fw = createChristmasFireworksModel(site);
        const merc = MercatorCoordinate.fromLngLat({ lng: site.longitude, lat: site.latitude }, 0);
        const meterScale = merc.meterInMercatorCoordinateUnits();
        fw.group.position.set(merc.x - anchor!.x, anchor!.y - merc.y, merc.z - anchor!.z);
        fw.group.scale.setScalar(meterScale);
        scene.add(fw.group);
        return fw;
      });
    },
    render(gl, input: CustomRenderMethodInput) {
      if (!renderer || !map || !anchor) return;
      const timeSec = performance.now() / 1000;
      const snowProgress = getSnowProgress();
      camera.projectionMatrix.fromArray(input.defaultProjectionData.mainMatrix).multiply(localToMercator);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      for (const item of trees) {
        item.model.update(camera, timeSec, snowProgress);
      }
      for (const sleigh of sleighs) {
        sleigh.update(camera, timeSec);
      }
      for (const fw of fireworks) {
        fw.update(camera, timeSec);
      }
      renderWithMapRenderer(renderer, gl, () => {
        renderer!.render(scene, camera);
      });
      if (!repaintRaf && !document.hidden && !reducedMotion && !map.isMoving()) {
        repaintRaf = requestAnimationFrame(() => {
          repaintRaf = 0;
          if (!document.hidden && !map?.isMoving()) map?.triggerRepaint();
        });
      }
    },
    onRemove() {
      dispose();
    },
  };
}

/** 서울광장·잠실 광장 등 2호선 인근 주요 광장에 주변을 황금빛으로 밝히는 3D 크리스마스 트리를 올린다. */
export function ChristmasTreeLayer({ snowProgress }: { snowProgress: number }) {
  const { current: mapRef } = useMap();
  const snowRef = useRef(snowProgress);
  snowRef.current = snowProgress;

  useEffect(() => {
    mapRef?.getMap().triggerRepaint();
  }, [snowProgress, mapRef]);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;

    const attach = () => {
      if (map.getLayer(CHRISTMAS_TREE_LAYER_ID) || !map.getLayer(SUBWAY_STATION_LABEL_LAYER_ID)) return;
      map.addLayer(
        createChristmasTreeCustomLayer(CHRISTMAS_TREE_PLACEMENTS, () => snowRef.current),
        SUBWAY_STATION_LABEL_LAYER_ID,
      );
    };

    map.on("styledata", attach);
    map.on("render", attach);
    attach();

    return () => {
      map.off("styledata", attach);
      map.off("render", attach);
      if (map.getLayer(CHRISTMAS_TREE_LAYER_ID)) map.removeLayer(CHRISTMAS_TREE_LAYER_ID);
    };
  }, [mapRef]);

  return null;
}
