import { useEffect, useRef } from "react";
import { useMap } from "react-map-gl/maplibre";
import { MercatorCoordinate, type CustomLayerInterface, type Map as LibreMap } from "maplibre-gl";
import {
  BufferAttribute, BufferGeometry, Camera, Color, DataTexture, DataUtils, DoubleSide, FloatType, HalfFloatType,
  LinearFilter, Matrix4, Mesh, RGBAFormat, RGFormat, Scene, ShaderMaterial, Vector3,
  type PixelFormat, type WebGLRenderer,
} from "three";
import { BUILDING_LAYER_ID } from "../../app/map-style";
import type { MapTheme } from "../../app/seoul-daylight";
import { acquireMapRenderer, renderWithMapRenderer } from "../../app/shared-map-renderer";
import { lightingProfiles, sunDirection, type LightingTime } from "../cinematic/lighting-preset";
import { canopyByEntrance } from "../subway/station-canopies";
import { FACILITIES, facilityStationIds } from "../subway/station-facilities";
import { publicEntrance } from "../subway/station-public-metrics";
import {
  buildingDistance, carveEntranceIslands, kerbsideEntrances, type EntrancePose, type EntranceSpot,
} from "./ground-entrances";
import {
  ALONG_PERIOD, FIELD_HALF_SPAN, FIELD_SIZE, LANE_WIDTH, bakeGroundField, type GroundField, type OsmElement,
} from "./ground-field";
import { GROUND_SITES, nearestGroundSite, siteDataUrl, type GroundSite } from "./ground-sites";
import { setGroundState, type GroundEntrance } from "./ground-state";
import groundFragmentShader from "./ground.frag.glsl?raw";
import groundVertexShader from "./ground.vert.glsl?raw";

// 바닥 재질 시험. 역 둘레 약 280m의 차도와 보도를 OSM 도로 중심선에서 만들어 건물 아래에 깐다.
const LAYER_ID = "ground-spike";
/** 건물이 서기 시작하는 줌부터 서서히 나타난다. */
const FADE_ZOOM = [14.8, 15.6] as const;
/** 지도 중심이 구역 기준점에서 이 거리(m) 안에 들어오면 그 구역으로 바꾼다. */
const SWITCH_RANGE = 1500;
/** 바닥이 절반 넘게 덮는 반경과 거의 다 사라지는 반경의 비율. 셰이더가 0.80~0.98 구간에서 바닥을 흐린다. */
const SOLID_REACH = 0.89, RIM_REACH = 0.95;

interface Baked {
  field: GroundField;
  /** 보도로 옮길 수 있는 출입구. 섬이나 내민 보도에 이미 자리 잡은 것은 빠져 있다. */
  spots: EntranceSpot[];
  /** 도로 가운데 섬에 다시 놓은 출입구. */
  islands: EntrancePose[];
  local: (lon: number, lat: number) => [number, number];
  lngLat: (x: number, z: number) => [number, number];
}

let baking: { id: string; baked: Promise<Baked> } | undefined;

/** 구역 안의 역 출입구. 차도에 걸친 곳을 찾으려고 바닥과 같은 좌표로 옮겨 둔다. */
function entranceSpots(local: (lon: number, lat: number) => [number, number]) {
  const spots = new Map<string, EntranceSpot>();
  for (const feature of FACILITIES.features) {
    if (feature.properties.kind !== "entrance" || feature.geometry.type !== "Point") continue;
    const [x, z] = local(feature.geometry.coordinates[0], feature.geometry.coordinates[1]);
    // 바닥이 흐려지기 시작하는 곳 바깥의 출입구는 다루지 않는다.
    if (Math.hypot(x, z) > FIELD_HALF_SPAN * 0.94) continue;
    const width = publicEntrance(facilityStationIds(feature), feature.properties.ref)?.width ?? 3.1;
    const canopy = canopyByEntrance.get(feature.properties.osm)?.geometry.coordinates[0].map(([lon, lat]) => local(lon, lat));
    spots.set(feature.properties.osm, { id: feature.properties.osm, x, z, width, canopy });
  }
  return [...spots.values()];
}

/** 지도에 실린 건물 바닥의 바깥 고리(로컬 미터). 구역에 걸친 것만 고른다. */
function buildingRings(map: LibreMap, local: Baked["local"]) {
  const layer = map.getLayer(BUILDING_LAYER_ID), rings: [number, number][][] = [];
  if (!layer) return rings;
  const features = map.querySourceFeatures(layer.source, { sourceLayer: layer.sourceLayer, filter: map.getFilter(BUILDING_LAYER_ID) ?? undefined });
  for (const { geometry } of features) {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
    for (const polygon of polygons) {
      const ring = polygon[0].map(([lon, lat]) => local(lon, lat));
      if (ring.some(([x, z]) => Math.abs(x) < FIELD_HALF_SPAN && Math.abs(z) < FIELD_HALF_SPAN)) rings.push(ring);
    }
  }
  return rings;
}

// 구운 결과 한 벌이 수십 MB라 마지막 구역 하나만 들고 있는다. 스타일이 다시 실려 레이어를 새로 붙여도 다시 쓴다.
function loadField(site: GroundSite) {
  if (baking?.id === site.id) return baking.baked;
  const baked = siteDataUrl(site).then(url => fetch(url)).then(response => response.json()).then((osm: { elements: OsmElement[] }): Baked => {
    const origin = MercatorCoordinate.fromLngLat(site.anchor), scale = origin.meterInMercatorCoordinateUnits();
    const local = (lon: number, lat: number): [number, number] => {
      const point = MercatorCoordinate.fromLngLat([lon, lat]);
      return [(point.x - origin.x) / scale, (point.y - origin.y) / scale];
    };
    const lngLat = (x: number, z: number): [number, number] => {
      const at = new MercatorCoordinate(origin.x + x * scale, origin.y + z * scale).toLngLat();
      return [at.lng, at.lat];
    };
    const started = performance.now();
    const field = bakeGroundField(osm.elements, local), spots = entranceSpots(local);
    // 실측 캐노피가 선 출입구와 도로 가운데 승강장으로 나오는 출입구는 여기서 바닥을 고쳐 맞춘다. 보도로 옮길 자리는 건물 자료가 실린 뒤 레이어가 정한다.
    const islands = carveEntranceIslands(field, spots);
    field.stats.bakeMs = Math.round(performance.now() - started);
    field.stats.entranceIslands = islands.count;
    field.stats.kerbExtensions = islands.extended;
    return { field, spots: spots.filter(spot => !islands.settled.has(spot.id)), islands: islands.poses, local, lngLat };
  });
  baking = { id: site.id, baked };
  return baked;
}

function createGroundLayer() {
  const uniforms = {
    fieldA: { value: null as DataTexture | null }, fieldB: { value: null as DataTexture | null },
    fieldC: { value: null as DataTexture | null }, fieldD: { value: null as DataTexture | null },
    fieldE: { value: null as DataTexture | null },
    eye: { value: new Vector3() }, sunDirection: { value: new Vector3(0, 1, 0) },
    sunLight: { value: new Color() }, skyLight: { value: new Color() }, skyColor: { value: new Color() },
    lampLight: { value: new Color(0, 0, 0) }, fade: { value: 0 }, grain: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms, vertexShader: groundVertexShader, fragmentShader: groundFragmentShader,
    // 깊이를 쓰지 않아 뒤에 그리는 건물과 열차가 그대로 위에 놓인다.
    transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false,
    defines: {
      HALF_SPAN: FIELD_HALF_SPAN.toFixed(1), FIELD_SIZE: FIELD_SIZE.toFixed(1),
      LANE_WIDTH: LANE_WIDTH.toFixed(2), ALONG_PERIOD: ALONG_PERIOD.toFixed(1),
    },
  });
  const geometry = new BufferGeometry(), reach = FIELD_HALF_SPAN;
  geometry.setAttribute("position", new BufferAttribute(new Float32Array([
    -reach, 0, -reach, reach, 0, -reach, reach, 0, reach, -reach, 0, reach,
  ]), 3));
  geometry.setIndex([0, 2, 1, 0, 3, 2]);
  const mesh = new Mesh(geometry, material), scene = new Scene(), camera = new Camera(), frame = new Matrix4();
  mesh.frustumCulled = false; mesh.visible = false; scene.add(mesh);
  let textures: DataTexture[] = [];
  let map: LibreMap | undefined, renderer: WebGLRenderer | undefined, release: (() => void) | undefined, disposed = false;
  // 화면에 올라온 구역과, 굽는 중이라 곧 올라올 구역.
  let shown: { site: GroundSite; origin: MercatorCoordinate; scale: number; baked: Baked } | undefined, wanted: string | undefined;
  // 출입구 자리는 건물 타일이 실린 뒤에 정한다. 지도가 움직여 타일이 바뀌면 다시 본다.
  let unsettled = false, settledWith = "", published = "";
  const queueSettle = () => { unsettled = true; };

  /** 차도에 걸친 출입구가 설 보도 자리를 정해 역사 모형 쪽에 알린다. 건물 구성이 그대로면 다시 계산하지 않는다. */
  const settle = () => {
    if (disposed || !map || !shown) return;
    const { baked, site } = shown, rings = buildingRings(map, baked.local), basis = `${site.id}:${rings.length}`;
    if (basis === settledWith) return;
    settledWith = basis;
    const { moves, crowded, spare } = kerbsideEntrances(baked.field, baked.spots, rings.length ? buildingDistance(rings, FIELD_HALF_SPAN) : undefined);
    const entrances = new Map<string, GroundEntrance>();
    for (const pose of [...baked.islands, ...moves]) entrances.set(pose.id, { point: baked.lngLat(pose.x, pose.z), bearing: pose.bearing });
    const signature = site.id + [...entrances].map(([id, seat]) => `|${id}:${seat.point[0].toFixed(6)},${seat.point[1].toFixed(6)},${seat.bearing.toFixed(0)}`).join("");
    if (signature === published) return;
    published = signature;
    setGroundState({ site: site.id, anchor: site.anchor, reach: FIELD_HALF_SPAN * SOLID_REACH, rim: FIELD_HALF_SPAN * RIM_REACH, entrances });
    if (import.meta.env.DEV) {
      const refs = new Map(FACILITIES.features.map(feature => [feature.properties.osm, feature.properties.ref]));
      console.info("ground-entrances", site.id, JSON.stringify({
        moved: moves.map(move => `${refs.get(move.id) || "?"}번 ${move.distance.toFixed(1)}m`), islands: baked.islands.length,
        extended: baked.field.stats.kerbExtensions, crowded, kerbSpare: spare.kerb, buildingSpare: spare.building, buildings: rings.length,
      }));
    }
  };

  const show = (site: GroundSite) => {
    wanted = site.id;
    loadField(site).then(baked => {
      if (disposed || !renderer || wanted !== site.id || shown?.site.id === site.id) return;
      const { field } = baked;
      // 32비트 실수 텍스처를 보간하지 못하는 기기에서는 16비트로 낮춘다.
      const linear = renderer.extensions.has("OES_texture_float_linear"), previous = textures;
      textures = [];
      const texture = (data: Float32Array, format: PixelFormat) => {
        const made = linear ? new DataTexture(data, field.size, field.size, format, FloatType)
          : new DataTexture(Uint16Array.from(data, DataUtils.toHalfFloat), field.size, field.size, format, HalfFloatType);
        made.minFilter = made.magFilter = LinearFilter; made.needsUpdate = true;
        textures.push(made);
        return made;
      };
      uniforms.fieldA.value = texture(field.a, RGBAFormat); uniforms.fieldB.value = texture(field.b, RGBAFormat);
      uniforms.fieldC.value = texture(field.c, RGBAFormat); uniforms.fieldD.value = texture(field.d, RGBAFormat);
      uniforms.fieldE.value = texture(field.e, RGFormat);
      uniforms.grain.value = field.grain;
      for (const old of previous) old.dispose();
      const origin = MercatorCoordinate.fromLngLat(site.anchor);
      shown = { site, origin, scale: origin.meterInMercatorCoordinateUnits(), baked };
      mesh.visible = true; unsettled = true;
      if (import.meta.env.DEV) console.info("ground-spike", site.id, JSON.stringify(field.stats));
      map?.triggerRepaint();
    }).catch((error: unknown) => console.error("ground-spike", site.id, error));
  };

  const layer: CustomLayerInterface = {
    id: LAYER_ID, type: "custom", renderingMode: "3d",
    onAdd(instance, gl) {
      map = instance;
      ({ renderer, release } = acquireMapRenderer(instance, gl));
      instance.on("moveend", queueSettle);
      unsettled = true;
    },
    render(gl, input) {
      if (!map || !renderer) return;
      const zoom = map.getZoom(), shared = renderer;
      if (zoom <= FADE_ZOOM[0]) return;
      const centre = map.getCenter(), near = nearestGroundSite(centre.lng, centre.lat);
      if (near.distance < SWITCH_RANGE && near.site.id !== wanted) show(near.site);
      if (!shown) return;
      const buildings = map.getLayer(BUILDING_LAYER_ID)?.source;
      if (unsettled && (!buildings || map.isSourceLoaded(buildings))) {
        unsettled = false;
        // 그리는 도중에 React 상태를 바꾸지 않게 프레임 밖으로 미룬다.
        setTimeout(settle);
      }
      uniforms.fade.value = Math.min(1, (zoom - FADE_ZOOM[0]) / (FADE_ZOOM[1] - FADE_ZOOM[0]));
      frame.fromArray(map.transform.getMatrixForModel(shown.site.anchor, 0));
      camera.projectionMatrix.fromArray(input.defaultProjectionData.mainMatrix).multiply(frame);
      // 반사 각도 계산에 쓰는 카메라 위치(로컬 미터).
      const position = MercatorCoordinate.fromLngLat(map.transform.getCameraLngLat(), map.transform.getCameraAltitude());
      uniforms.eye.value.set((position.x - shown.origin.x) / shown.scale, position.z / shown.scale, (position.y - shown.origin.y) / shown.scale);
      renderWithMapRenderer(shared, gl, () => shared.render(scene, camera));
    },
    onRemove() {
      map?.off("moveend", queueSettle);
      release?.(); release = undefined; renderer = undefined;
      // 굽는 도중에 레이어가 떨어졌으면 다시 붙었을 때 새로 요청한다.
      wanted = shown?.site.id;
      // 바닥이 내려가면 역사 모형과 열차는 기존 화면으로 돌아간다.
      settledWith = published = "";
      setGroundState(null);
    },
  };

  return {
    layer,
    setTime(time: LightingTime) {
      const profile = lightingProfiles[time];
      uniforms.sunDirection.value.set(...sunDirection(time));
      uniforms.sunLight.value.set(profile.sun).multiplyScalar(profile.power / Math.PI);
      uniforms.skyLight.value.set(profile.horizon).multiplyScalar(profile.fill / Math.PI);
      uniforms.skyColor.value.set(profile.sky).lerp(new Color(profile.horizon), 0.5);
      if (time === "night") uniforms.lampLight.value.setRGB(0.105, 0.082, 0.060);
      else uniforms.lampLight.value.setRGB(0, 0, 0);
      map?.triggerRepaint();
    },
    dispose() {
      disposed = true;
      geometry.dispose(); material.dispose();
      for (const texture of textures) texture.dispose();
    },
  };
}

export default function GroundSpikeLayer({ theme, lighting }: { theme: MapTheme; lighting?: LightingTime }) {
  const { current: ref } = useMap();
  const ground = useRef<ReturnType<typeof createGroundLayer> | undefined>(undefined);
  const time: LightingTime = lighting ?? (theme === "dark" ? "night" : "day");

  useEffect(() => {
    const map = ref?.getMap();
    if (!map) return;
    const created = createGroundLayer();
    ground.current = created;
    const install = () => {
      if (!map.style?.getLayer("background") || map.getLayer(LAYER_ID)) return;
      // 건물보다 먼저 그려야 건물 벽과 지붕이 바닥을 덮는다.
      map.addLayer(created.layer, map.getLayer(BUILDING_LAYER_ID) ? BUILDING_LAYER_ID : undefined);
    };
    install(); map.on("style.load", install);
    // 주소에 시점이 없으면 site=<id>로 고른 구역(없으면 첫 구역)의 기본 시점으로 옮긴다.
    const params = new URLSearchParams(location.search);
    if (!params.has("center")) map.jumpTo((GROUND_SITES.find(site => site.id === params.get("site")) ?? GROUND_SITES[0]).view);
    if (import.meta.env.DEV) Object.assign(window, { groundSpike: { map, sites: GROUND_SITES } });
    return () => {
      map.off("style.load", install);
      if (map.style?.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
      created.dispose(); ground.current = undefined;
    };
  }, [ref]);

  useEffect(() => { ground.current?.setTime(time); }, [ref, time]);
  return null;
}
