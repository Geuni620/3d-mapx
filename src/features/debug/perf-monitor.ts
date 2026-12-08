// WebGL 프리미티브 모드 상수 (WebGL1/WebGL2 공통 규격 값)
export const GL_TRIANGLES = 0x0004;
export const GL_TRIANGLE_STRIP = 0x0005;
export const GL_TRIANGLE_FAN = 0x0006;

const DEFAULT_WINDOW_SIZE = 60;
const DEFAULT_REPORT_INTERVAL_MS = 250;
// 백그라운드 탭 전환 등으로 1초 이상 멈춘 프레임 간격은 통계 왜곡을 막기 위해 제외한다.
const MAX_FRAME_DELTA_MS = 1000;
// 지도는 필요할 때만 다시 그리므로, 브라우저 FPS와 별도로 최근 1초 동안 실제로 그린 횟수를 센다.
const RENDER_RATE_WINDOW_MS = 1000;
const BYTES_PER_MIB = 1024 * 1024;

export interface WebGLDrawContext {
  drawArrays(mode: number, first: number, count: number): void;
  drawElements(mode: number, count: number, type: number, offset: number): void;
  drawArraysInstanced?(mode: number, first: number, count: number, instanceCount: number): void;
  drawElementsInstanced?(
    mode: number,
    count: number,
    type: number,
    offset: number,
    instanceCount: number,
  ): void;
  drawRangeElements?(
    mode: number,
    start: number,
    end: number,
    count: number,
    type: number,
    offset: number,
  ): void;
}

export interface PerformanceMemoryInfo {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

export interface PerfSnapshot {
  /** 브라우저 프레임(rAF) 기준 FPS. 지도가 다시 그리지 않은 프레임도 포함한다. */
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  /** 최근 1초 동안 MapLibre가 실제로 지도를 다시 그린 횟수 */
  mapRendersPerSecond: number;
  /** 최근 렌더 프레임들의 평균 CPU 시간(ms): 프레임 첫 draw 호출부터 render 이벤트까지 */
  renderCpuMs: number;
  drawCalls: number;
  triangles: number;
  canvasWidth: number;
  canvasHeight: number;
  dpr: number;
  heapUsedMB: number | null;
  heapTotalMB: number | null;
}

export interface FrameMetrics {
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
}

export interface PerfMonitorMap {
  getCanvas(): Pick<HTMLCanvasElement, "width" | "height" | "getContext">;
  on(type: "render", listener: () => void): unknown;
  off(type: "render", listener: () => void): unknown;
  triggerRepaint?: () => void;
  painter?: {
    context?: {
      gl?: WebGLDrawContext;
    };
  };
}

export interface PerfMonitorOptions {
  gl?: WebGLDrawContext | null;
  windowSize?: number;
  reportIntervalMs?: number;
  requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame?: (id: number) => void;
  getDpr?: () => number;
  getMemory?: () => PerformanceMemoryInfo | undefined;
  now?: () => number;
}

export interface PerfMonitor {
  getSnapshot(): PerfSnapshot;
  subscribe(listener: (snapshot: PerfSnapshot) => void): () => void;
  dispose(): void;
}

type DrawMethodName =
  | "drawArrays"
  | "drawElements"
  | "drawArraysInstanced"
  | "drawElementsInstanced"
  | "drawRangeElements";

interface PatchedMethodRecord {
  name: DrawMethodName;
  wasOwn: boolean;
  original: unknown;
}

interface PerformanceWithMemory extends Performance {
  memory?: PerformanceMemoryInfo;
}

/** URL 쿼리의 `?debug=1` 활성화 여부를 확인한다. */
export function isDebugPerfEnabled(search?: string): boolean {
  const query = search ?? (typeof location !== "undefined" ? location.search : "");
  return new URLSearchParams(query).get("debug") === "1";
}

/** WebGL 프리미티브 모드와 정점·인스턴스 수로부터 실제 그려진 삼각형 수를 계산한다. */
export function countTriangles(mode: number, count: number, instanceCount = 1): number {
  if (count < 3 || instanceCount <= 0) return 0;
  let perInstance = 0;
  if (mode === GL_TRIANGLES) {
    perInstance = Math.floor(count / 3);
  } else if (mode === GL_TRIANGLE_STRIP || mode === GL_TRIANGLE_FAN) {
    perInstance = count - 2;
  }
  return perInstance * instanceCount;
}

/** 최근 프레임 간격(ms) 표본에서 FPS, 평균 프레임 타임, P95 프레임 타임을 계산한다. */
export function computeFrameMetrics(samples: readonly number[]): FrameMetrics {
  const n = samples.length;
  if (n === 0) {
    return { fps: 0, avgFrameMs: 0, p95FrameMs: 0 };
  }

  let total = 0;
  for (let i = 0; i < n; i++) {
    total += samples[i];
  }
  const avgFrameMs = total / n;
  const fps = avgFrameMs > 0 ? 1000 / avgFrameMs : 0;

  const sorted = [...samples].sort((a, b) => a - b);
  const p95Index = Math.min(n - 1, Math.max(0, Math.ceil(n * 0.95) - 1));
  return {
    fps,
    avgFrameMs,
    p95FrameMs: sorted[p95Index],
  };
}

/**
 * WebGL 컨텍스트의 그리기 메서드를 래핑해 프레임당 드로우콜과 삼각형 수를 집계한다.
 * 반환된 복원 함수를 호출하면 프로토타입 상속 여부를 포함해 원본 메서드를 그대로 되돌린다.
 */
export function patchWebGLDrawCalls(
  gl: WebGLDrawContext,
  onDraw: (triangles: number) => void,
): () => void {
  const records: PatchedMethodRecord[] = [];
  const target = gl as unknown as Record<DrawMethodName, unknown>;

  function wrap<T extends (...args: never[]) => void>(
    name: DrawMethodName,
    factory: (original: T) => T,
  ) {
    const candidate = target[name];
    if (typeof candidate !== "function") return;
    const wasOwn = Object.prototype.hasOwnProperty.call(gl, name);
    records.push({ name, wasOwn, original: candidate });
    target[name] = factory(candidate as T);
  }

  wrap<WebGLDrawContext["drawArrays"]>("drawArrays", (original) => {
    return function drawArraysWrapped(this: WebGLDrawContext, mode, first, count) {
      onDraw(countTriangles(mode, count, 1));
      return original.call(this, mode, first, count);
    };
  });

  wrap<WebGLDrawContext["drawElements"]>("drawElements", (original) => {
    return function drawElementsWrapped(this: WebGLDrawContext, mode, count, type, offset) {
      onDraw(countTriangles(mode, count, 1));
      return original.call(this, mode, count, type, offset);
    };
  });

  wrap<NonNullable<WebGLDrawContext["drawArraysInstanced"]>>(
    "drawArraysInstanced",
    (original) => {
      return function drawArraysInstancedWrapped(
        this: WebGLDrawContext,
        mode,
        first,
        count,
        instanceCount,
      ) {
        onDraw(countTriangles(mode, count, instanceCount));
        return original.call(this, mode, first, count, instanceCount);
      };
    },
  );

  wrap<NonNullable<WebGLDrawContext["drawElementsInstanced"]>>(
    "drawElementsInstanced",
    (original) => {
      return function drawElementsInstancedWrapped(
        this: WebGLDrawContext,
        mode,
        count,
        type,
        offset,
        instanceCount,
      ) {
        onDraw(countTriangles(mode, count, instanceCount));
        return original.call(this, mode, count, type, offset, instanceCount);
      };
    },
  );

  wrap<NonNullable<WebGLDrawContext["drawRangeElements"]>>(
    "drawRangeElements",
    (original) => {
      return function drawRangeElementsWrapped(
        this: WebGLDrawContext,
        mode,
        start,
        end,
        count,
        type,
        offset,
      ) {
        onDraw(countTriangles(mode, count, 1));
        return original.call(this, mode, start, end, count, type, offset);
      };
    },
  );

  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    for (const record of records) {
      if (record.wasOwn) {
        target[record.name] = record.original;
      } else {
        delete target[record.name];
      }
    }
  };
}

function resolveWebGLContext(map: PerfMonitorMap): WebGLDrawContext | null {
  // MapLibre painter의 컨텍스트를 우선 사용하면 별도 getContext 호출 없이 공유 GL을 얻는다.
  const painterGl = map.painter?.context?.gl;
  if (painterGl) return painterGl;
  try {
    const canvas = map.getCanvas();
    return (
      (canvas.getContext("webgl2") as WebGLDrawContext | null) ??
      (canvas.getContext("webgl") as WebGLDrawContext | null)
    );
  } catch {
    return null;
  }
}

function defaultGetMemory(): PerformanceMemoryInfo | undefined {
  if (typeof performance === "undefined") return undefined;
  return (performance as PerformanceWithMemory).memory;
}

function defaultNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function defaultGetDpr(): number {
  if (typeof window === "undefined") return 1;
  return window.devicePixelRatio || 1;
}

/**
 * MapLibre 캔버스에 연결해 WebGL 드로우콜·삼각형 수와 프레임 통계를 수집하는 경량 모니터를 생성한다.
 * 반드시 `?debug=1`이 활성화된 경우에만 생성해 일반 모드 오버헤드를 0으로 유지한다.
 */
export function createPerfMonitor(
  map: PerfMonitorMap,
  options: PerfMonitorOptions = {},
): PerfMonitor {
  const windowSize = Math.max(1, options.windowSize ?? DEFAULT_WINDOW_SIZE);
  const reportIntervalMs = Math.max(0, options.reportIntervalMs ?? DEFAULT_REPORT_INTERVAL_MS);
  const raf =
    options.requestAnimationFrame ??
    (typeof requestAnimationFrame === "function" ? requestAnimationFrame : undefined);
  const cancelRaf =
    options.cancelAnimationFrame ??
    (typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : undefined);
  const getDpr = options.getDpr ?? defaultGetDpr;
  const getMemory = options.getMemory ?? defaultGetMemory;
  const now = options.now ?? defaultNow;

  const gl = options.gl !== undefined ? options.gl : resolveWebGLContext(map);

  const frameDeltas: number[] = [];
  let frameWriteIndex = 0;
  let lastRafTime: number | null = null;
  let lastReportTime: number | null = null;
  let rafId: number | null = null;

  let pendingDrawCalls = 0;
  let pendingTriangles = 0;
  let lastDrawCalls = 0;
  let lastTriangles = 0;
  let pendingFrameStart: number | null = null;
  const renderTimes: number[] = [];
  const renderCpuSamples: number[] = [];
  let renderCpuWriteIndex = 0;

  let disposed = false;
  const listeners = new Set<(snapshot: PerfSnapshot) => void>();

  const restoreGl = gl
    ? patchWebGLDrawCalls(gl, (triangles) => {
        if (pendingDrawCalls === 0) pendingFrameStart = now();
        pendingDrawCalls += 1;
        pendingTriangles += triangles;
      })
    : undefined;

  function dropOldRenders(timestamp: number) {
    while (renderTimes.length > 0 && timestamp - renderTimes[0] > RENDER_RATE_WINDOW_MS) {
      renderTimes.shift();
    }
  }

  const handleRender = () => {
    // MapLibre render 이벤트는 MapLibre + deck.gl + Three.js 커스텀 레이어 렌더 직후 발생한다.
    const timestamp = now();
    renderTimes.push(timestamp);
    dropOldRenders(timestamp);
    if (pendingFrameStart !== null) {
      // MapLibre에는 프레임 시작 이벤트가 없으므로 첫 draw 호출을 시작점으로 삼는다.
      // 그리기 전 스타일·라벨 배치 시간은 빠지므로 실제 프레임 CPU 시간의 하한값이다.
      const span = timestamp - pendingFrameStart;
      if (span >= 0 && span <= MAX_FRAME_DELTA_MS) {
        if (renderCpuSamples.length < windowSize) {
          renderCpuSamples.push(span);
        } else {
          renderCpuSamples[renderCpuWriteIndex] = span;
          renderCpuWriteIndex = (renderCpuWriteIndex + 1) % windowSize;
        }
      }
    }
    lastDrawCalls = pendingDrawCalls;
    lastTriangles = pendingTriangles;
    pendingDrawCalls = 0;
    pendingTriangles = 0;
    pendingFrameStart = null;
  };

  map.on("render", handleRender);

  function buildSnapshot(): PerfSnapshot {
    const metrics = computeFrameMetrics(frameDeltas);
    dropOldRenders(now());
    let renderCpuTotal = 0;
    for (const sample of renderCpuSamples) renderCpuTotal += sample;
    const canvas = map.getCanvas();
    const memory = getMemory();
    const hasMemory =
      memory !== undefined &&
      Number.isFinite(memory.usedJSHeapSize) &&
      Number.isFinite(memory.totalJSHeapSize);

    return {
      fps: metrics.fps,
      avgFrameMs: metrics.avgFrameMs,
      p95FrameMs: metrics.p95FrameMs,
      mapRendersPerSecond: renderTimes.length,
      renderCpuMs: renderCpuSamples.length > 0 ? renderCpuTotal / renderCpuSamples.length : 0,
      drawCalls: lastDrawCalls,
      triangles: lastTriangles,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      dpr: getDpr(),
      heapUsedMB: hasMemory ? memory.usedJSHeapSize / BYTES_PER_MIB : null,
      heapTotalMB: hasMemory ? memory.totalJSHeapSize / BYTES_PER_MIB : null,
    };
  }

  function notify() {
    if (listeners.size === 0) return;
    const snapshot = buildSnapshot();
    for (const listener of listeners) {
      listener(snapshot);
    }
  }

  const onAnimationFrame: FrameRequestCallback = (timestamp) => {
    if (disposed) return;

    if (lastRafTime !== null) {
      const delta = timestamp - lastRafTime;
      if (delta > 0 && delta <= MAX_FRAME_DELTA_MS) {
        if (frameDeltas.length < windowSize) {
          frameDeltas.push(delta);
        } else {
          frameDeltas[frameWriteIndex] = delta;
          frameWriteIndex = (frameWriteIndex + 1) % windowSize;
        }
      }
    }
    lastRafTime = timestamp;

    if (lastReportTime === null || timestamp - lastReportTime >= reportIntervalMs) {
      lastReportTime = timestamp;
      notify();
    }

    if (raf && !disposed) {
      rafId = raf(onAnimationFrame);
    }
  };

  if (raf) {
    rafId = raf(onAnimationFrame);
  }

  // 정지된 지도에서도 오버레이를 열자마자 현재 프레임의 드로우콜·삼각형 수를 측정한다.
  map.triggerRepaint?.();

  return {
    getSnapshot: buildSnapshot,
    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      listener(buildSnapshot());
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (rafId !== null && cancelRaf) {
        cancelRaf(rafId);
      }
      rafId = null;
      map.off("render", handleRender);
      restoreGl?.();
      listeners.clear();
    },
  };
}
