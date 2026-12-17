import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from "maplibre-gl";
import type { MapTheme } from "../../app/seoul-daylight";
import type { AccessMode } from "./travel-access";
import type { Coordinate } from "./travel-time-data";

export const ROUTE_FLOW_ARROWS_LAYER_ID = "travel-route-flow-arrows";

const MAX_MERCATOR_LAT = 85.05112877980659;
const TILE_SIZE = 512;
const DEFAULT_MAX_ARROWS = 360;
const EDGE_MARGIN_PX = 14;
const FADE_SPAN_PX = 20;
const TANGENT_EPS_PX = 3;
const PROJECTION_EPS_PX = 16;

const QUAD_CORNERS: readonly [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, -1],
  [1, 1],
  [-1, 1],
];

const FLOATS_PER_VERTEX = 8;
const VERTICES_PER_ARROW = 6;
const FLOATS_PER_ARROW = FLOATS_PER_VERTEX * VERTICES_PER_ARROW;

export interface FlowArrowTrack {
  legIndex: number;
  path: readonly Coordinate[];
  kind: "rail" | "bus" | "street" | "connector" | "approx";
  mode: AccessMode | "rail";
}

export interface PreparedFlowTrack {
  legIndex: number;
  kind: FlowArrowTrack["kind"];
  mode: FlowArrowTrack["mode"];
  points: [number, number][];
  cumulative: number[];
  totalLength: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface FlowArrowBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface FlowArrowSample {
  x: number;
  y: number;
  dx: number;
  dy: number;
  halfSizePx: number;
  alpha: number;
  legIndex: number;
}

export interface FlowArrowRenderState {
  tracks: readonly PreparedFlowTrack[];
  theme: MapTheme;
  hasSelection: boolean;
  focusLegId: number;
}

export interface RouteFlowArrowsController {
  layer: CustomLayerInterface;
  update: (state: FlowArrowRenderState) => void;
  dispose: () => void;
}

interface FlowTrackStyle {
  spacingPx: number;
  speedPxPerSec: number;
  halfSizePx: number;
  baseAlpha: number;
}

const VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_dir;
layout(location = 2) in vec2 a_corner;
layout(location = 3) in vec2 a_style;

uniform mat4 u_matrix;
uniform vec2 u_viewport;
uniform float u_tangentEps;

out vec2 v_uv;
out float v_alpha;

void main() {
  vec4 p0 = u_matrix * vec4(a_pos, 0.0, 1.0);
  if (p0.w <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    v_uv = a_corner;
    v_alpha = 0.0;
    return;
  }
  vec4 p1 = u_matrix * vec4(a_pos + a_dir * u_tangentEps, 0.0, 1.0);
  vec2 ndc0 = p0.xy / p0.w;
  vec2 ndc1 = p1.w > 1e-6 ? p1.xy / p1.w : ndc0 + vec2(0.0, 0.01);
  vec2 screenDelta = (ndc1 - ndc0) * u_viewport * 0.5;
  float deltaLen = length(screenDelta);
  vec2 forward = deltaLen > 1e-4 ? screenDelta / deltaLen : vec2(0.0, 1.0);
  vec2 right = vec2(forward.y, -forward.x);
  vec2 offsetPx = (right * a_corner.x + forward * a_corner.y) * a_style.x;
  gl_Position = vec4(p0.xy + offsetPx * (2.0 / u_viewport) * p0.w, p0.z, p0.w);
  v_uv = a_corner;
  v_alpha = a_style.y;
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
in float v_alpha;

uniform vec3 u_coreColor;
uniform vec4 u_haloColor;

out vec4 outColor;

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  vec2 p = vec2(abs(v_uv.x), v_uv.y);
  float d = sdSegment(p, vec2(0.0, 0.30), vec2(0.50, -0.26));
  float coreR = 0.145;
  float haloR = 0.255;
  float aa = max(fwidth(d), 0.03);
  float haloMask = 1.0 - smoothstep(haloR - aa, haloR + aa, d);
  float coreMask = 1.0 - smoothstep(coreR - aa, coreR + aa, d);
  float haloAlpha = u_haloColor.a * haloMask;
  float outAlpha = max(coreMask, haloAlpha) * v_alpha;
  if (outAlpha < 0.01) discard;
  vec3 color = mix(u_haloColor.rgb, u_coreColor, coreMask);
  outColor = vec4(color, outAlpha);
}
`;

/** 경위도 좌표를 [0, 1] 범위의 Web Mercator 좌표로 변환한다. */
export function lngLatToMercator(lng: number, lat: number): [number, number] {
  const x = (lng + 180) / 360;
  const clamped = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const rad = (clamped * Math.PI) / 180;
  const y = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
  return [x, y];
}

/** 실제 경로 선형(`rail`, `bus`, `street`)을 Mercator 거리·경계 메타데이터로 전처리한다. */
export function prepareFlowTracks(tracks: readonly FlowArrowTrack[]): PreparedFlowTrack[] {
  const prepared: PreparedFlowTrack[] = [];
  for (const track of tracks) {
    if (track.kind !== "rail" && track.kind !== "bus" && track.kind !== "street") continue;
    if (track.path.length < 2) continue;

    const points: [number, number][] = [];
    const cumulative: number[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let totalLength = 0;

    for (let i = 0; i < track.path.length; i++) {
      const [lng, lat] = track.path[i];
      const [mx, my] = lngLatToMercator(lng, lat);
      if (i > 0) {
        const [prevX, prevY] = points[i - 1];
        totalLength += Math.hypot(mx - prevX, my - prevY);
      }
      points.push([mx, my]);
      cumulative.push(totalLength);
      if (mx < minX) minX = mx;
      if (mx > maxX) maxX = mx;
      if (my < minY) minY = my;
      if (my > maxY) maxY = my;
    }

    if (!Number.isFinite(totalLength) || totalLength <= 0) continue;

    prepared.push({
      legIndex: track.legIndex,
      kind: track.kind,
      mode: track.mode,
      points,
      cumulative,
      totalLength,
      minX,
      maxX,
      minY,
      maxY,
    });
  }
  return prepared;
}

function trackStyleFor(
  track: PreparedFlowTrack,
  hasSelection: boolean,
  focusLegId: number,
): FlowTrackStyle | null {
  if (!hasSelection) {
    if (track.mode === "walk") return null;
    return { spacingPx: 92, speedPxPerSec: 26, halfSizePx: 5.4, baseAlpha: 0.94 };
  }
  if (track.legIndex === focusLegId) {
    return {
      spacingPx: 60,
      speedPxPerSec: 36,
      halfSizePx: track.mode === "walk" ? 4.4 : 6.4,
      baseAlpha: 1.0,
    };
  }
  if (track.mode === "walk") return null;
  return {
    spacingPx: 112,
    speedPxPerSec: 22,
    halfSizePx: 5.0,
    baseAlpha: focusLegId >= 0 ? 0.14 : 0.18,
  };
}

function pointAtDistance(
  track: PreparedFlowTrack,
  target: number,
): { x: number; y: number; segmentIndex: number } {
  const { cumulative, points, totalLength } = track;
  const clamped = Math.max(0, Math.min(totalLength, target));

  let low = 0;
  let high = cumulative.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (cumulative[mid] <= clamped) low = mid;
    else high = mid - 1;
  }

  const startDist = cumulative[low];
  const endDist = cumulative[low + 1];
  const span = endDist - startDist;
  const t = span > 0 ? (clamped - startDist) / span : 0;
  const [x0, y0] = points[low];
  const [x1, y1] = points[low + 1];
  return {
    x: x0 + (x1 - x0) * t,
    y: y0 + (y1 - y0) * t,
    segmentIndex: low,
  };
}

function tangentAtDistance(
  track: PreparedFlowTrack,
  s: number,
  eps: number,
  segmentIndex: number,
): [number, number] | null {
  const p0 = pointAtDistance(track, Math.max(0, s - eps));
  const p1 = pointAtDistance(track, Math.min(track.totalLength, s + eps));
  let vx = p1.x - p0.x;
  let vy = p1.y - p0.y;
  let len = Math.hypot(vx, vy);
  if (len <= 1e-12) {
    const [a0, b0] = track.points[segmentIndex];
    const [a1, b1] = track.points[segmentIndex + 1];
    vx = a1 - a0;
    vy = b1 - b0;
    len = Math.hypot(vx, vy);
  }
  if (len <= 1e-12) return null;
  return [vx / len, vy / len];
}

function sampleSingleTrack(
  track: PreparedFlowTrack,
  style: FlowTrackStyle,
  mercatorPerPx: number,
  timeSeconds: number,
  reducedMotion: boolean,
  bounds: FlowArrowBounds | undefined,
  maxRemaining: number,
  out: FlowArrowSample[],
) {
  if (bounds) {
    const pad = style.halfSizePx * 4 * mercatorPerPx;
    if (
      track.maxX < bounds.minX - pad ||
      track.minX > bounds.maxX + pad ||
      track.maxY < bounds.minY - pad ||
      track.minY > bounds.maxY + pad
    ) {
      return;
    }
  }

  const edgeMargin = EDGE_MARGIN_PX * mercatorPerPx;
  if (track.totalLength <= edgeMargin * 2 || maxRemaining <= 0) return;

  const fadeSpan = FADE_SPAN_PX * mercatorPerPx;
  const { spacingPx, speedPxPerSec, halfSizePx, baseAlpha } = style;
  const rawPhase = (((timeSeconds * speedPxPerSec) % spacingPx) + spacingPx) % spacingPx;
  const phasePx = reducedMotion ? spacingPx * 0.5 : rawPhase;
  const step = spacingPx * mercatorPerPx;
  const eps = Math.min(TANGENT_EPS_PX * mercatorPerPx, track.totalLength * 0.25);

  let s = phasePx * mercatorPerPx;
  while (s < edgeMargin) s += step;

  const endLimit = track.totalLength - edgeMargin;
  for (; s <= endLimit && maxRemaining > 0; s += step) {
    const center = pointAtDistance(track, s);
    if (bounds) {
      const pad = halfSizePx * 4 * mercatorPerPx;
      if (
        center.x < bounds.minX - pad ||
        center.x > bounds.maxX + pad ||
        center.y < bounds.minY - pad ||
        center.y > bounds.maxY + pad
      ) {
        continue;
      }
    }

    const dir = tangentAtDistance(track, s, eps, center.segmentIndex);
    if (!dir) continue;

    const edgeAlpha = Math.min(1, (s - edgeMargin) / fadeSpan, (endLimit - s) / fadeSpan);
    const alpha = baseAlpha * Math.max(0, edgeAlpha);
    if (alpha < 0.02) continue;

    out.push({
      x: center.x,
      y: center.y,
      dx: dir[0],
      dy: dir[1],
      halfSizePx,
      alpha,
      legIndex: track.legIndex,
    });
    maxRemaining -= 1;
  }
}

/** 현재 줌·뷰포트 안에서 애니메이션 화살표가 나타날 수 있는 트랙이 있는지 확인한다. */
export function hasAnimatableTrack({
  tracks,
  zoom,
  hasSelection,
  focusLegId,
  bounds,
}: {
  tracks: readonly PreparedFlowTrack[];
  zoom: number;
  hasSelection: boolean;
  focusLegId: number;
  bounds?: FlowArrowBounds;
}): boolean {
  const mercatorPerPx = 1 / (TILE_SIZE * 2 ** zoom);
  const minLength = EDGE_MARGIN_PX * 2 * mercatorPerPx;
  for (const track of tracks) {
    const style = trackStyleFor(track, hasSelection, focusLegId);
    if (!style || track.totalLength <= minLength) continue;
    if (!bounds) return true;
    const pad = style.halfSizePx * 4 * mercatorPerPx;
    if (
      track.maxX >= bounds.minX - pad &&
      track.minX <= bounds.maxX + pad &&
      track.maxY >= bounds.minY - pad &&
      track.minY <= bounds.maxY + pad
    ) {
      return true;
    }
  }
  return false;
}

/** 현재 줌·시각·선택 상태에 맞춰 선 정중앙에 놓이는 화살표 샘플 목록을 계산한다. */
export function sampleFlowArrows({
  tracks,
  zoom,
  timeSeconds,
  hasSelection,
  focusLegId,
  reducedMotion = false,
  bounds,
  maxArrows = DEFAULT_MAX_ARROWS,
}: {
  tracks: readonly PreparedFlowTrack[];
  zoom: number;
  timeSeconds: number;
  hasSelection: boolean;
  focusLegId: number;
  reducedMotion?: boolean;
  bounds?: FlowArrowBounds;
  maxArrows?: number;
}): FlowArrowSample[] {
  const mercatorPerPx = 1 / (TILE_SIZE * 2 ** zoom);
  const samples: FlowArrowSample[] = [];
  const background: { track: PreparedFlowTrack; style: FlowTrackStyle }[] = [];
  const foreground: { track: PreparedFlowTrack; style: FlowTrackStyle }[] = [];

  for (const track of tracks) {
    const style = trackStyleFor(track, hasSelection, focusLegId);
    if (!style) continue;
    if (hasSelection && track.legIndex === focusLegId) foreground.push({ track, style });
    else background.push({ track, style });
  }

  // 집중 구간 화살표를 마지막에 쌓아 환승 지점에서도 가리지 않게 그린다.
  for (const item of [...foreground, ...background]) {
    if (samples.length >= maxArrows) break;
    sampleSingleTrack(
      item.track,
      item.style,
      mercatorPerPx,
      timeSeconds,
      reducedMotion,
      bounds,
      maxArrows - samples.length,
      samples,
    );
  }

  // 그리기 순서는 비선택 먼저, 선택 구간이 마지막(위)에 오도록 정렬한다.
  if (hasSelection && foreground.length > 0 && background.length > 0) {
    samples.sort((a, b) => Number(a.legIndex === focusLegId) - Number(b.legIndex === focusLegId));
  }
  return samples;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createShaderProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function computeRtcMatrix(mainMatrix: ArrayLike<number>, ox: number, oy: number, out: Float32Array) {
  for (let i = 0; i < 12; i++) out[i] = mainMatrix[i];
  // 고배율 확대에서 32비트 부동소수점 떨림이 생기지 않도록 Float64 단계에서 RTC 기준점을 먼저 합산한다.
  out[12] = mainMatrix[0] * ox + mainMatrix[4] * oy + mainMatrix[12];
  out[13] = mainMatrix[1] * ox + mainMatrix[5] * oy + mainMatrix[13];
  out[14] = mainMatrix[2] * ox + mainMatrix[6] * oy + mainMatrix[14];
  out[15] = mainMatrix[3] * ox + mainMatrix[7] * oy + mainMatrix[15];
}

function isWebGL2(gl: WebGLRenderingContext | WebGL2RenderingContext): gl is WebGL2RenderingContext {
  return "createVertexArray" in gl && typeof gl.createVertexArray === "function";
}

function readReducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    Boolean(matchMedia("(prefers-reduced-motion: reduce)")?.matches)
  );
}

/** 경로 진행 방향 SDF 셰브론 화살표를 그리는 MapLibre WebGL2 커스텀 레이어를 생성한다. */
export function createRouteFlowArrowsController(
  initialState: FlowArrowRenderState,
): RouteFlowArrowsController {
  let state = initialState;
  let map: MapLibreMap | undefined;
  let glContext: WebGL2RenderingContext | undefined;
  let program: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let vbo: WebGLBuffer | null = null;
  let uMatrix: WebGLUniformLocation | null = null;
  let uViewport: WebGLUniformLocation | null = null;
  let uTangentEps: WebGLUniformLocation | null = null;
  let uCoreColor: WebGLUniformLocation | null = null;
  let uHaloColor: WebGLUniformLocation | null = null;

  let vertexBuffer = new Float32Array(DEFAULT_MAX_ARROWS * FLOATS_PER_ARROW);
  const rtcMatrix = new Float32Array(16);

  let repaintFrame: number | undefined;
  let disposed = false;
  let reducedMotion = readReducedMotion();
  let cleanupListeners: (() => void) | undefined;

  function cancelRepaint() {
    if (repaintFrame !== undefined) cancelAnimationFrame(repaintFrame);
    repaintFrame = undefined;
  }

  function releaseGl() {
    cancelRepaint();
    if (!glContext) return;
    if (vao) glContext.deleteVertexArray(vao);
    if (vbo) glContext.deleteBuffer(vbo);
    if (program) glContext.deleteProgram(program);
    vao = null;
    vbo = null;
    program = null;
    uMatrix = null;
    uViewport = null;
    uTangentEps = null;
    uCoreColor = null;
    uHaloColor = null;
    glContext = undefined;
  }

  function setupGl(gl: WebGL2RenderingContext) {
    releaseGl();
    glContext = gl;
    program = createShaderProgram(gl);
    if (!program) return;

    uMatrix = gl.getUniformLocation(program, "u_matrix");
    uViewport = gl.getUniformLocation(program, "u_viewport");
    uTangentEps = gl.getUniformLocation(program, "u_tangentEps");
    uCoreColor = gl.getUniformLocation(program, "u_coreColor");
    uHaloColor = gl.getUniformLocation(program, "u_haloColor");

    vao = gl.createVertexArray();
    vbo = gl.createBuffer();
    if (!vao || !vbo) {
      releaseGl();
      return;
    }

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const stride = FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 2 * Float32Array.BYTES_PER_ELEMENT);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 6 * Float32Array.BYTES_PER_ELEMENT);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  function scheduleRepaint() {
    if (disposed || reducedMotion || document.hidden || state.tracks.length === 0) {
      cancelRepaint();
      return;
    }
    if (repaintFrame !== undefined || !map || map.isMoving()) return;
    repaintFrame = requestAnimationFrame(() => {
      repaintFrame = undefined;
      if (disposed || reducedMotion || document.hidden || state.tracks.length === 0) return;
      map?.triggerRepaint();
    });
  }

  function currentViewportBounds(targetMap: MapLibreMap): FlowArrowBounds | undefined {
    const raw = targetMap.getBounds();
    const west = raw.getWest();
    const east = raw.getEast();
    const south = raw.getSouth();
    const north = raw.getNorth();
    if (west >= east || south >= north) return undefined;
    const nw = lngLatToMercator(west, north);
    const se = lngLatToMercator(east, south);
    if (nw[0] >= se[0] || nw[1] >= se[1]) return undefined;
    return { minX: nw[0], maxX: se[0], minY: nw[1], maxY: se[1] };
  }

  const layer: CustomLayerInterface = {
    id: ROUTE_FLOW_ARROWS_LAYER_ID,
    type: "custom",
    renderingMode: "2d",
    onAdd(nextMap, gl) {
      map = nextMap;
      if (isWebGL2(gl)) setupGl(gl);

      const canvas = nextMap.getCanvas();
      const media =
        typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;
      const onVisibility = () => {
        if (document.hidden) cancelRepaint();
        else if (state.tracks.length > 0) nextMap.triggerRepaint();
      };
      const onMotionChange = () => {
        reducedMotion = Boolean(media?.matches);
        if (reducedMotion) cancelRepaint();
        if (state.tracks.length > 0) nextMap.triggerRepaint();
      };
      const onMoveEnd = () => {
        scheduleRepaint();
      };
      const onContextLost = (event: Event) => {
        event.preventDefault();
        releaseGl();
      };
      const onContextRestored = () => {
        if (isWebGL2(gl)) setupGl(gl);
        nextMap.triggerRepaint();
      };

      document.addEventListener("visibilitychange", onVisibility);
      if (media && typeof media.addEventListener === "function") {
        media.addEventListener("change", onMotionChange);
      }
      nextMap.on("moveend", onMoveEnd);
      canvas.addEventListener("webglcontextlost", onContextLost);
      canvas.addEventListener("webglcontextrestored", onContextRestored);

      cleanupListeners = () => {
        document.removeEventListener("visibilitychange", onVisibility);
        if (media && typeof media.removeEventListener === "function") {
          media.removeEventListener("change", onMotionChange);
        }
        nextMap.off("moveend", onMoveEnd);
        canvas.removeEventListener("webglcontextlost", onContextLost);
        canvas.removeEventListener("webglcontextrestored", onContextRestored);
      };
    },
    render(gl, input: CustomRenderMethodInput) {
      if (disposed || !map || state.tracks.length === 0 || !isWebGL2(gl)) {
        cancelRepaint();
        return;
      }
      if (!program || !vao || !vbo || glContext !== gl) {
        setupGl(gl);
        if (!program || !vao || !vbo) return;
      }

      const zoom = map.getZoom();
      const timeSeconds = performance.now() * 0.001;
      const bounds = currentViewportBounds(map);
      const arrows = sampleFlowArrows({
        tracks: state.tracks,
        zoom,
        timeSeconds,
        hasSelection: state.hasSelection,
        focusLegId: state.focusLegId,
        reducedMotion,
        bounds,
      });

      if (arrows.length === 0) {
        if (
          hasAnimatableTrack({
            tracks: state.tracks,
            zoom,
            hasSelection: state.hasSelection,
            focusLegId: state.focusLegId,
            bounds,
          })
        ) {
          scheduleRepaint();
        } else {
          cancelRepaint();
        }
        return;
      }

      const center = MercatorCoordinate.fromLngLat(map.getCenter());
      const ox = center.x;
      const oy = center.y;
      computeRtcMatrix(input.defaultProjectionData.mainMatrix, ox, oy, rtcMatrix);

      const neededFloats = arrows.length * FLOATS_PER_ARROW;
      if (vertexBuffer.length < neededFloats) {
        vertexBuffer = new Float32Array(neededFloats);
      }

      let offset = 0;
      for (const arrow of arrows) {
        const rx = arrow.x - ox;
        const ry = arrow.y - oy;
        for (const [cx, cy] of QUAD_CORNERS) {
          vertexBuffer[offset++] = rx;
          vertexBuffer[offset++] = ry;
          vertexBuffer[offset++] = arrow.dx;
          vertexBuffer[offset++] = arrow.dy;
          vertexBuffer[offset++] = cx;
          vertexBuffer[offset++] = cy;
          vertexBuffer[offset++] = arrow.halfSizePx;
          vertexBuffer[offset++] = arrow.alpha;
        }
      }

      const canvas = map.getCanvas();
      const viewportW = Math.max(1, canvas.clientWidth || canvas.width);
      const viewportH = Math.max(1, canvas.clientHeight || canvas.height);
      const mercatorPerPx = 1 / (TILE_SIZE * 2 ** zoom);
      const tangentEps = PROJECTION_EPS_PX * mercatorPerPx;
      const dark = state.theme === "dark";

      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, vertexBuffer.subarray(0, neededFloats), gl.DYNAMIC_DRAW);

      gl.uniformMatrix4fv(uMatrix, false, rtcMatrix);
      gl.uniform2f(uViewport, viewportW, viewportH);
      gl.uniform1f(uTangentEps, tangentEps);
      gl.uniform3f(uCoreColor, 1, 1, 1);
      if (dark) gl.uniform4f(uHaloColor, 8 / 255, 22 / 255, 28 / 255, 0.78);
      else gl.uniform4f(uHaloColor, 14 / 255, 36 / 255, 46 / 255, 0.68);

      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.drawArrays(gl.TRIANGLES, 0, arrows.length * VERTICES_PER_ARROW);

      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.useProgram(null);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(true);

      scheduleRepaint();
    },
    onRemove() {
      cleanupListeners?.();
      cleanupListeners = undefined;
      releaseGl();
      map = undefined;
    },
  };

  function update(nextState: FlowArrowRenderState) {
    state = nextState;
    if (state.tracks.length === 0) cancelRepaint();
    map?.triggerRepaint();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    cleanupListeners?.();
    cleanupListeners = undefined;
    releaseGl();
    map = undefined;
  }

  return { layer, update, dispose };
}
