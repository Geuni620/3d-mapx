import { LngLat, type Map as LibreMap } from "maplibre-gl";
import {
  CanvasTexture, Color, DoubleSide, Matrix4, Mesh, MeshStandardMaterial, RepeatWrapping, Scene, SRGBColorSpace,
} from "three";
import { extrudedSurfaces, type Coordinate } from "./extruded-surfaces";
import type { LightingTime } from "./lighting-preset";
import { STATION_SHELL_PROPERTY } from "../subway/station-building-footprints";
import { stationById } from "../subway/capital-network";
import type { ModelSources } from "./model-sources";

const sites = ["osm-node-5933687293", "osm-node-6033544692"].map(id => stationById.get(id)!);
const radius = 240;
const finishes = ["#d3c4b2", "#c0b9af", "#c2c7c5", "#bca69a", "#d2cfc2", "#aebbc1", "#bbaea2"];

function windowAtlas(emission: boolean, night: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = emission ? "#000" : "#ece9e0"; ctx.fillRect(0, 0, 256, 256);
  for (let row=0; row<4; row++) for (let col=0; col<4; col++) {
    const x = col * 64, y = row * 64, index = row * 4 + col;
    const lit = night && [0,3,5,6,10,13,15].includes(index);
    if (!emission) {
      ctx.fillStyle = "#cbc8be"; ctx.fillRect(x, y + 60, 64, 3);
      ctx.fillStyle = "#8b8d8c"; ctx.fillRect(x + 10, y + 13, 43, 34);
    }
    ctx.fillStyle = lit ? (index % 3 ? "#ffd097" : "#ffe4b9") : emission ? "#000" : night ? "#34404c" : "#8296a0";
    ctx.fillRect(x+13, y+16, 17, 27); ctx.fillRect(x+32, y+16, 18, 27);
    if (!emission && !night && index % 3 === 0) {
      ctx.fillStyle = "#abb5b4"; ctx.fillRect(x+13, y+16, 37, 8);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

export function attachNeighborhood(map: LibreMap, sources: ModelSources, time: LightingTime) {
  let scene: Scene | undefined, signature = "";
  let dispose = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    if (scene) sources.delete(scene);
    dispose(); dispose = () => {}; scene = undefined; signature = "";
  }
  function update() {
    timer = undefined;
    const center = map.getCenter();
    const site = map.getZoom() >= 17 && sites.find(s => center.distanceTo(new LngLat(s.longitude,s.latitude)) < 500);
    if (!site || !map.getSource("openmaptiles")) { if (scene) { clear(); map.triggerRepaint(); } return; }
    const anchor: Coordinate = [site.longitude,site.latitude];
    const east = 111320*Math.cos(site.latitude*Math.PI/180);
    const features = map.querySourceFeatures("openmaptiles", { sourceLayer: "building" });
    const polygons = new Map<string, { rings: number[][][]; base: number; top: number; distance: number }>();
    for (const f of features) {
      const props = f.properties;
      if (props[STATION_SHELL_PROPERTY] || Object.keys(props).some(k => k.endsWith("_exterior"))) continue;
      const g = f.geometry;
      const parts = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
      for (const rings of parts) {
        const ring = rings[0];
        if (ring.length < 4) continue;
        const [lng,lat] = ring[0];
        const distance = Math.hypot((lng-site.longitude)*east,(lat-site.latitude)*111320);
        if (distance > radius || ring.some(([x,y]) => Math.hypot((x-site.longitude)*east,(y-site.latitude)*111320) > radius)) continue;
        const base = Number(props.render_min_height ?? props.min_height ?? 0);
        const top = Number(props.render_height ?? props.height ?? 12);
        if (!Number.isFinite(base+top) || top-base < 3) continue;
        const key = JSON.stringify([rings,base,top]);
        polygons.set(key, { rings, base, top, distance });
      }
    }
    const selected = [...polygons].sort((a,b)=>a[1].distance-b[1].distance || a[0].localeCompare(b[0])).slice(0,180);
    const next = site.id + selected.map(([k])=>k).join("|");
    if (signature === next) return;
    clear(); signature = next;
    if (!selected.length) return;
    const batch = extrudedSurfaces(anchor), color = new Color();
    for (const [, {rings,base,top}] of selected) {
      const [x,y] = rings[0][0];
      const seed = Math.abs(Math.round(x*1e5)*31 + Math.round(y*1e5));
      // 같은 타일 높이의 기존 지붕 위에 얇은 마감면을 둬 원거리 깊이 정밀도에서도 깜박이지 않게 한다.
      batch.add(rings,base,top+0.12,color.set(finishes[seed%finishes.length]),(seed%4)/4);
    }
    const night = time === "night", facade = windowAtlas(false,night), emissive = night ? windowAtlas(true,true) : null;
    const common = { vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 };
    const roof = new MeshStandardMaterial({ ...common, roughness: 0.90 });
    const wall = new MeshStandardMaterial({ ...common, map: facade, roughness: 0.76,
      emissive: night ? "#ffffff" : "#000000", emissiveIntensity: 1.5, emissiveMap: emissive });
    scene = new Scene();
    const [caps,sides] = batch.geometries();
    scene.add(new Mesh(caps,roof), new Mesh(sides,wall));
    sources.set(scene,new Matrix4().fromArray(map.transform.getMatrixForModel(anchor,0)));
    dispose = () => { caps.dispose(); sides.dispose(); roof.dispose(); wall.dispose(); facade.dispose(); emissive?.dispose(); };
    map.triggerRepaint();
  }
  const queue = () => { timer ??= setTimeout(update,120); };
  const sourceLoaded = (event: {sourceId?: string}) => {
    if (event.sourceId === "openmaptiles") queue();
  };
  map.on("sourcedata",sourceLoaded); map.on("moveend",queue); queue();
  return () => { clearTimeout(timer); map.off("sourcedata",sourceLoaded); map.off("moveend",queue); clear(); };
}
