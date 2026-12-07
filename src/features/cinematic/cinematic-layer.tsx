import { useEffect } from "react";
import { useMap } from "react-map-gl/maplibre";
import { MercatorCoordinate, type CustomLayerInterface } from "maplibre-gl";
import {
  ACESFilmicToneMapping, Camera, FogExp2, Group, HemisphereLight, Matrix4, Mesh, Object3D,
  PCFShadowMap, PlaneGeometry, Scene, ShadowMaterial, Vector3, type Material,
} from "three";
import { acquireMapRenderer, renderWithMapRenderer } from "../../app/shared-map-renderer";
import { createContactShadows } from "./contact-shadows";
import { lightingProfiles, sunDirection, type LightingTime } from "./lighting-preset";
import type { ModelSources } from "./model-sources";
import { skyEnvironment } from "./sky-environment";
import { attachNeighborhood } from "./station-neighborhood";
import { groundHaze } from "./ground-haze";
import { stationSun } from "../subway/station-sun";

const id = "cinematic-station-lighting";

function prepareModels(root: Object3D) {
  function prepare(node: Object3D) {
    if (node instanceof Mesh) {
      const materials: Material[] = Array.isArray(node.material) ? node.material : [node.material];
      const solid = materials.some(m => m.depthWrite && (!m.transparent || m.opacity > 0.85));
      node.castShadow = solid;
      node.receiveShadow = true;
      if (solid) node.layers.enable(1);
    }
  }
  root.traverse(prepare);
  // 차량 풀과 비동기 GLB는 등록한 뒤에도 이 장면에 새 루트를 추가한다.
  const added = (e: {child: Object3D}) => e.child.traverse(prepare);
  root.addEventListener("childadded",added);
  return () => root.removeEventListener("childadded",added);
}

export default function CinematicLayer({ time, sources }: { time: LightingTime; sources: ModelSources }) {
  const { current: ref } = useMap();
  useEffect(() => {
    const map = ref?.getMap();
    if (!map) return;
    const profile = lightingProfiles[time];
    let release = () => {};
    const layer: CustomLayerInterface = {
      id, type: "custom", renderingMode: "3d",
      onAdd(instance,gl) {
        const scene = new Scene(), camera = new Camera(), models = new Group();
        const { renderer, release: releaseRenderer } = acquireMapRenderer(instance, gl);
        let env: ReturnType<typeof skyEnvironment>;
        renderer.resetState();
        try {
          env = skyEnvironment(renderer, time);
        } catch (error) {
          releaseRenderer();
          throw error;
        } finally {
          renderer.resetState();
        }
        scene.environment = env.texture; scene.environmentIntensity = time === "night" ? 0.46 : 0.83;
        scene.fog = new FogExp2(profile.horizon,profile.fog);
        const sun = stationSun();
        sun.color.set(profile.sun); sun.intensity = profile.power;
        const direction = new Vector3(...sunDirection(time));
        sun.position.copy(direction).multiplyScalar(560);
        sun.castShadow = true;
        const shadow = sun.shadow;
        shadow.mapSize.set(2048,2048);
        Object.assign(shadow.camera,{left:-280,right:280,top:280,bottom:-280,near:1,far:1050});
        shadow.camera.updateProjectionMatrix();
        shadow.bias = -0.00012; shadow.normalBias = 0.065; shadow.radius = 2;
        const ground = new Mesh(new PlaneGeometry(1320,1320),new ShadowMaterial({color:0x263144,opacity:0.40,depthWrite:false}));
        ground.rotation.x = -Math.PI/2; ground.position.y = 0.035;
        ground.receiveShadow = true; ground.layers.enable(1);
        scene.add(models,sun,sun.target,new HemisphereLight(profile.horizon,profile.ground,profile.fill),ground);
        const haze = groundHaze(profile.horizon,profile.fog);
        scene.add(haze.mesh);
        const contact = createContactShadows();
        const residents = new Map<Scene,()=>void>();
        const frame = new Matrix4(), inverse = new Matrix4(), eye = new Vector3();
        camera.matrixAutoUpdate = false;
        layer.render = (context,input) => {
          if (instance.getZoom()<15.9) return;
          const center = instance.getCenter();
          frame.fromArray(instance.transform.getMatrixForModel(center,0));
          inverse.copy(frame).invert();
          for (const [root,detach] of residents) if (!sources.has(root)) {
            root.removeFromParent(); detach(); residents.delete(root);
          }
          for (const [root,toMercator] of sources) {
            if (!residents.has(root)) {
              residents.set(root,prepareModels(root));
              root.matrixAutoUpdate = false; models.add(root);
            }
            root.matrix.multiplyMatrices(inverse,toMercator); root.matrixWorldNeedsUpdate = true;
          }
          if (!models.children.length) return;
          // MapLibre의 MVP를 그대로 유지하면서 PBR 반사와 포그에 실제 미터 단위 카메라 위치를 제공한다.
          const position = MercatorCoordinate.fromLngLat(instance.transform.getCameraLngLat(), instance.transform.getCameraAltitude());
          eye.set(position.x,position.y,position.z).applyMatrix4(inverse);
          camera.position.copy(eye);
          camera.rotation.set((instance.getPitch()-90)*Math.PI/180,-instance.getBearing()*Math.PI/180,0,"YXZ");
          camera.updateMatrix(); camera.updateMatrixWorld();
          camera.projectionMatrix.fromArray(input.defaultProjectionData.mainMatrix).multiply(frame).multiply(camera.matrixWorld);
          // 지도는 3D용 깊이 범위를 줄인다. 그 범위를 투영행렬에 옮겨 섀도맵과 AO 깊이 텍스처는 표준 [0,1]을 쓰게 한다.
          const [nearDepth, farDepth] = context.getParameter(context.DEPTH_RANGE) as Float32Array;
          const projection = camera.projectionMatrix.elements;
          for (const row of [2,6,10,14]) {
            projection[row] = (farDepth-nearDepth)*projection[row] + (farDepth+nearDepth-1)*projection[row+1];
          }
          camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
          haze.uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
          haze.uniforms.cameraWorld.value.copy(camera.matrixWorld);
          const w = context.drawingBufferWidth, h = context.drawingBufferHeight;
          renderWithMapRenderer(
            renderer,
            context,
            () => {
              context.depthRange(0, 1);
              try {
                renderer.render(scene, camera);
                contact.draw(renderer, scene, camera, w, h);
              } finally {
                context.depthRange(nearDepth, farDepth);
              }
            },
            {
              toneMapping: ACESFilmicToneMapping,
              toneMappingExposure: profile.exposure,
              shadowMapEnabled: true,
              shadowMapType: PCFShadowMap,
            },
          );
        };
        release = () => {
          for (const [root,detach] of residents) { root.removeFromParent(); detach(); }
          residents.clear();
          ground.geometry.dispose(); ground.material.dispose(); shadow.dispose(); env.dispose();
          haze.dispose(); contact.dispose(); releaseRenderer();
        };
      },
      render() {},
      onRemove() { release(); },
    };
    const install = () => {
      if (map.style?.getLayer("background") && !map.getLayer(id)) map.addLayer(layer);
    };
    // 모형·고가교가 늦게 로딩되어도 이번 프레임의 배치와 깊이를 모두 읽은 뒤 합성한다.
    function order() {
      const layers = map!.getLayersOrder(), index = layers.indexOf(id);
      if (index >= 0 && layers.slice(index+1).some(key => ["station-map-models","station-map-solids","line-2-eastern-viaduct"].includes(key))) {
        map!.moveLayer(id);
      }
    }
    install(); map.on("style.load",install); map.on("styledata",order);
    const removeNeighborhood = attachNeighborhood(map,sources,time);
    return () => {
      map.off("style.load",install); map.off("styledata",order); removeNeighborhood();
      if (map.style?.getLayer(id)) map.removeLayer(id);
    };
  }, [ref,time,sources]);
  return null;
}
