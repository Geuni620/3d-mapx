import { BufferAttribute, BufferGeometry, Camera, Color, DataTexture, FloatType, LineBasicMaterial,
  LineSegments, Matrix4, Points, RGBAFormat, Scene, ShaderMaterial, WebGLRenderer } from "three";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { MapTheme } from "../../app/seoul-daylight";
import { departures, motionMeter, motionOrigin, type BusPaths } from "./bus-motion";
import type { ServiceDay } from "./travel-time-data";

const vertexShader = `
uniform sampler2D paths;
uniform int rowWidth;
uniform float seconds, zoom, ratio;
uniform vec2 viewport;
attribute vec4 service;
attribute vec3 limits;
attribute vec3 tint;
varying vec3 ink;
varying vec2 heading;
varying float detail;
vec3 vertexAt(int index) { return texelFetch(paths, ivec2(index % rowWidth, index / rowWidth), 0).xyz; }
void main() {
  float speed = limits.x, from = limits.y, to = limits.z;
  float elapsed = seconds - service.x - from / speed;
  float trip = floor(elapsed / service.z) - position.z;
  float distance = from + (elapsed - trip * service.z) * speed;
  if (trip < 0. || service.x + trip * service.z > service.y || distance > to) {
    gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 1.; return;
  }
  int low = int(position.x), high = int(position.y);
  while (high - low > 1) {
    int mid = (low + high) / 2;
    if (vertexAt(mid).z <= distance) low = mid; else high = mid;
  }
  vec3 a = vertexAt(low), b = vertexAt(high);
  vec2 p = mix(a.xy, b.xy, clamp((distance - a.z) / max(.001, b.z - a.z), 0., 1.));
  gl_Position = projectionMatrix * vec4(p, 0., 1.);
  vec4 ahead = projectionMatrix * vec4(p + normalize(b.xy - a.xy + vec2(0.000001)), 0., 1.);
  vec2 direction = (ahead.xy / ahead.w - gl_Position.xy / gl_Position.w) * viewport;
  heading = normalize(vec2(direction.x, -direction.y) + vec2(.000001));
  detail = smoothstep(13.5, 15., zoom);
  gl_PointSize = ratio * mix(clamp(2. + (zoom - 10.) * .6, 1.7, 5.), clamp(15. + (zoom - 15.) * 4., 15., 29.), detail);
  ink = tint;
}`;
const fragmentShader = `
varying vec3 ink;
varying vec2 heading;
varying float detail;
void main() {
  vec2 p = gl_PointCoord - .5;
  vec2 uv = vec2(dot(p, heading), dot(p, vec2(-heading.y, heading.x)));
  if (detail < .5) {
    if (dot(p,p) > .24) discard;
    gl_FragColor = vec4(ink, .78); return;
  }
  vec2 edge = abs(uv) - vec2(.37,.14);
  if (length(max(edge,0.)) > .086) discard;
  vec3 body = mix(ink, vec3(1.), .24);
  if (uv.y > .10) body = ink * .55;
  if (uv.x > .20 && uv.x < .32 && abs(uv.y) < .13) body = vec3(.09,.17,.22);
  if (uv.y < -.12) body = mix(body, vec3(1.), .72);
  gl_FragColor = vec4(body,1.);
}`;

export function createBusRenderer(canvas: HTMLCanvasElement, map: MapLibreMap, data: BusPaths, theme: MapTheme) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setClearColor(0, 0);
  const camera = new Camera(), scene = new Scene();
  const transform = new Matrix4().makeScale(motionMeter, motionMeter, motionMeter)
    .setPosition(motionOrigin.x, motionOrigin.y, 0);
  const texture = new DataTexture(data.vertices, data.width, data.height, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  const uniforms = { paths: {value: texture}, rowWidth: {value: data.width}, seconds: {value: 0}, zoom: {value: 0},
    viewport: {value: [1, 1]}, ratio: {value: 1} };
  // Three.js의 기본 GLSL3 변환이 gl_FragColor 출력을 선언한다.
  const material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthTest: false });
  const roadGeometry = new BufferGeometry();
  roadGeometry.setAttribute("position", new BufferAttribute(data.roads, 3));
  const roadInk = new LineBasicMaterial({ color: theme === "dark" ? "#78aaa6" : "#386c70", transparent: true, opacity: .10, depthTest: false });
  const roads = new LineSegments(roadGeometry, roadInk);
  roads.frustumCulled = false;
  scene.add(roads);
  const buses = new Points(new BufferGeometry(), material);
  buses.frustumCulled = false;
  buses.renderOrder = 1;
  scene.add(buses);
  let serviceDay: ServiceDay | undefined;
  function setDay(day: ServiceDay) {
    const path: number[] = [], schedule: number[] = [], limits: number[] = [], colors: number[] = [];
    for (const route of data.routes) {
      const runs = departures(route, day);
      if (!runs) continue;
      const color = new Color(route.color[theme]).convertLinearToSRGB();
      for (let slot = 0; slot < runs.slots; slot++) {
        path.push(route.first, route.last, slot);
        schedule.push(runs.start, runs.end, runs.interval, 0);
        limits.push(route.speed, route.from, route.to);
        colors.push(color.r, color.g, color.b);
      }
    }
    const geometry = new BufferGeometry();
    for (const [key, values, size] of [["position",path,3],["service",schedule,4],["limits",limits,3],["tint",colors,3]] as const)
      geometry.setAttribute(key, new BufferAttribute(Float32Array.from(values), size));
    buses.geometry.dispose();
    buses.geometry = geometry;
    serviceDay = day;
  }
  return {
    draw(seconds: number, day: ServiceDay) {
      if (day !== serviceDay) setDay(day);
      const { clientWidth: w, clientHeight: h } = map.getCanvas();
      const ratio = Math.min(devicePixelRatio, 2);
      if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio)) {
        renderer.setPixelRatio(ratio);
        renderer.setSize(w, h, false);
      }
      uniforms.viewport.value = [w,h];
      uniforms.ratio.value = ratio;
      uniforms.seconds.value = seconds;
      uniforms.zoom.value = map.getZoom();
      roads.visible = map.getZoom() <= 13 && data.roads.length > 0;
      camera.projectionMatrix.fromArray(map.transform.getProjectionDataForCustomLayer(false).mainMatrix).multiply(transform);
      renderer.render(scene, camera);
    },
    dispose() {
      texture.dispose(); buses.geometry.dispose(); material.dispose();
      roadGeometry.dispose(); roadInk.dispose(); renderer.dispose(); renderer.forceContextLoss();
    },
  };
}
