import { describe, expect, it, vi } from "vitest";
import {
  computeFrameMetrics,
  countTriangles,
  createPerfMonitor,
  GL_TRIANGLE_FAN,
  GL_TRIANGLE_STRIP,
  GL_TRIANGLES,
  isDebugPerfEnabled,
  type PerfMonitorMap,
  type PerfSnapshot,
  type WebGLDrawContext,
} from "./perf-monitor";

const GL_POINTS = 0x0000;
const GL_LINES = 0x0001;
const GL_LINE_STRIP = 0x0003;
const GL_UNSIGNED_SHORT = 0x1403;

function createMockMap(gl: WebGLDrawContext | null, width = 1920, height = 1080) {
  const renderListeners = new Set<() => void>();
  const triggerRepaint = vi.fn();

  const map: PerfMonitorMap = {
    getCanvas: () => ({
      width,
      height,
      getContext: ((contextId: string) =>
        contextId === "webgl2" ? gl : null) as HTMLCanvasElement["getContext"],
    }),
    on: (type, listener) => {
      if (type === "render") renderListeners.add(listener);
    },
    off: (type, listener) => {
      if (type === "render") renderListeners.delete(listener);
    },
    triggerRepaint,
  };

  return {
    map,
    renderListeners,
    triggerRepaint,
    emitRender() {
      for (const listener of renderListeners) {
        listener();
      }
    },
  };
}

function createManualRaf() {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  const canceled: number[] = [];

  return {
    requestAnimationFrame(cb: FrameRequestCallback) {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id: number) {
      canceled.push(id);
      callbacks.delete(id);
    },
    step(timestamp: number) {
      const batch = [...callbacks.entries()];
      callbacks.clear();
      for (const [, cb] of batch) {
        cb(timestamp);
      }
    },
    pendingCount() {
      return callbacks.size;
    },
    canceled,
  };
}

describe("isDebugPerfEnabled", () => {
  it("debug=1일 때만 활성화된다", () => {
    expect(isDebugPerfEnabled("?debug=1")).toBe(true);
    expect(isDebugPerfEnabled("?vehicles=1&debug=1")).toBe(true);
    expect(isDebugPerfEnabled("?debug=0")).toBe(false);
    expect(isDebugPerfEnabled("?debug=true")).toBe(false);
    expect(isDebugPerfEnabled("")).toBe(false);
  });
});

describe("countTriangles", () => {
  it("TRIANGLES, TRIANGLE_STRIP, TRIANGLE_FAN의 삼각형 수를 정확히 계산한다", () => {
    expect(countTriangles(GL_TRIANGLES, 0)).toBe(0);
    expect(countTriangles(GL_TRIANGLES, 2)).toBe(0);
    expect(countTriangles(GL_TRIANGLES, 3)).toBe(1);
    expect(countTriangles(GL_TRIANGLES, 7)).toBe(2);

    expect(countTriangles(GL_TRIANGLE_STRIP, 2)).toBe(0);
    expect(countTriangles(GL_TRIANGLE_STRIP, 3)).toBe(1);
    expect(countTriangles(GL_TRIANGLE_STRIP, 6)).toBe(4);

    expect(countTriangles(GL_TRIANGLE_FAN, 2)).toBe(0);
    expect(countTriangles(GL_TRIANGLE_FAN, 5)).toBe(3);
  });

  it("삼각형이 아닌 프리미티브와 비정상 인스턴스 수는 0을 반환한다", () => {
    expect(countTriangles(GL_POINTS, 100)).toBe(0);
    expect(countTriangles(GL_LINES, 100)).toBe(0);
    expect(countTriangles(GL_LINE_STRIP, 100)).toBe(0);
    expect(countTriangles(GL_TRIANGLES, 12, 0)).toBe(0);
    expect(countTriangles(GL_TRIANGLES, 12, -2)).toBe(0);
  });

  it("인스턴스 드로우 호출에 인스턴스 배수를 곱한다", () => {
    expect(countTriangles(GL_TRIANGLES, 12, 10)).toBe(40);
    expect(countTriangles(GL_TRIANGLE_STRIP, 4, 25)).toBe(50);
    expect(countTriangles(GL_TRIANGLE_FAN, 5, 4)).toBe(12);
  });
});

describe("computeFrameMetrics", () => {
  it("표본이 비어 있으면 모두 0을 반환한다", () => {
    expect(computeFrameMetrics([])).toEqual({ fps: 0, avgFrameMs: 0, p95FrameMs: 0 });
  });

  it("FPS, 평균 프레임 타임, P95 프레임 타임을 계산한다", () => {
    // 100개 표본: 1ms ~ 100ms
    const samples = Array.from({ length: 100 }, (_, i) => i + 1);
    const metrics = computeFrameMetrics(samples);
    expect(metrics.avgFrameMs).toBeCloseTo(50.5, 5);
    expect(metrics.fps).toBeCloseTo(1000 / 50.5, 5);
    expect(metrics.p95FrameMs).toBe(95);

    // 20개 표본 중 2개가 스파이크(48ms), 나머지 18개는 16ms
    const burst = [...Array(18).fill(16), 48, 48];
    const burstMetrics = computeFrameMetrics(burst);
    expect(burstMetrics.avgFrameMs).toBeCloseTo((18 * 16 + 96) / 20, 5);
    expect(burstMetrics.fps).toBeCloseTo(1000 / burstMetrics.avgFrameMs, 5);
    expect(burstMetrics.p95FrameMs).toBe(48);
  });
});

describe("createPerfMonitor", () => {
  it("WebGL2 그리기 호출 5종과 비삼각형 드로우콜을 프레임 단위로 집계하고 render 시 스냅샷한다", () => {
    const drawArrays = vi.fn();
    const drawElements = vi.fn();
    const drawArraysInstanced = vi.fn();
    const drawElementsInstanced = vi.fn();
    const drawRangeElements = vi.fn();

    const gl: WebGLDrawContext = {
      drawArrays,
      drawElements,
      drawArraysInstanced,
      drawElementsInstanced,
      drawRangeElements,
    };

    const { map, emitRender, triggerRepaint } = createMockMap(gl, 2560, 1440);
    const raf = createManualRaf();

    const monitor = createPerfMonitor(map, {
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      getDpr: () => 2,
      getMemory: () => ({
        usedJSHeapSize: 64 * 1024 * 1024,
        totalJSHeapSize: 128 * 1024 * 1024,
        jsHeapSizeLimit: 2048 * 1024 * 1024,
      }),
    });

    expect(triggerRepaint).toHaveBeenCalledTimes(1);

    // 첫 렌더 프레임: MapLibre + deck.gl + Three.js 호출 혼합 시뮬레이션
    gl.drawArrays(GL_TRIANGLES, 0, 9); // 3 triangles
    gl.drawElements(GL_TRIANGLE_STRIP, 6, GL_UNSIGNED_SHORT, 0); // 4 triangles
    gl.drawArraysInstanced!(GL_TRIANGLE_FAN, 0, 5, 4); // 3 * 4 = 12 triangles
    gl.drawElementsInstanced!(GL_TRIANGLES, 6, GL_UNSIGNED_SHORT, 0, 10); // 2 * 10 = 20 triangles
    gl.drawRangeElements!(GL_TRIANGLES, 0, 11, 12, GL_UNSIGNED_SHORT, 0); // 4 triangles
    gl.drawArrays(GL_LINES, 0, 20); // 0 triangles, +1 draw call

    // render 이벤트 전에는 원본 호출은 전달되었지만 마지막 완료 프레임 스냅샷은 아직 0
    expect(drawArrays).toHaveBeenCalledTimes(2);
    expect(drawElements).toHaveBeenCalledWith(GL_TRIANGLE_STRIP, 6, GL_UNSIGNED_SHORT, 0);
    expect(drawArraysInstanced).toHaveBeenCalledWith(GL_TRIANGLE_FAN, 0, 5, 4);
    expect(drawElementsInstanced).toHaveBeenCalledWith(GL_TRIANGLES, 6, GL_UNSIGNED_SHORT, 0, 10);
    expect(drawRangeElements).toHaveBeenCalledWith(GL_TRIANGLES, 0, 11, 12, GL_UNSIGNED_SHORT, 0);

    emitRender();

    const first = monitor.getSnapshot();
    expect(first.drawCalls).toBe(6);
    expect(first.triangles).toBe(3 + 4 + 12 + 20 + 4);
    expect(first.canvasWidth).toBe(2560);
    expect(first.canvasHeight).toBe(1440);
    expect(first.dpr).toBe(2);
    expect(first.heapUsedMB).toBe(64);
    expect(first.heapTotalMB).toBe(128);

    // 다음 렌더 프레임: 누적기가 초기화되어 새 프레임 값만 반영된다.
    gl.drawElements(GL_TRIANGLES, 15, GL_UNSIGNED_SHORT, 0); // 5 triangles
    emitRender();

    const second = monitor.getSnapshot();
    expect(second.drawCalls).toBe(1);
    expect(second.triangles).toBe(5);

    // 추가 렌더가 없으면 마지막 렌더 프레임 수치를 유지한다.
    expect(monitor.getSnapshot().drawCalls).toBe(1);
    expect(monitor.getSnapshot().triangles).toBe(5);

    monitor.dispose();
  });

  it("rAF 타임스탬프로 FPS와 평균·P95 프레임 타임을 갱신하고 백그라운드 공백을 무시한다", () => {
    const gl: WebGLDrawContext = {
      drawArrays: vi.fn(),
      drawElements: vi.fn(),
    };
    const { map } = createMockMap(gl, 1280, 720);
    const raf = createManualRaf();
    const received: PerfSnapshot[] = [];

    const monitor = createPerfMonitor(map, {
      windowSize: 20,
      reportIntervalMs: 100,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      getDpr: () => 1,
      getMemory: () => undefined,
    });

    const unsubscribe = monitor.subscribe((snap) => received.push(snap));

    // 구독 직후 초기 스냅샷 1회 전달 (memory 미지원 시 null)
    expect(received).toHaveLength(1);
    expect(received[0].heapUsedMB).toBeNull();
    expect(received[0].heapTotalMB).toBeNull();

    // 10프레임: 9개는 16ms, 1개는 40ms 스파이크 + 중간에 2500ms 백그라운드 정지
    let t = 1000;
    raf.step(t); // 기준 타임스탬프
    for (let i = 0; i < 9; i++) {
      t += 16;
      raf.step(t);
    }
    t += 2500; // 1000ms 초과 공백 -> 무시되어야 함
    raf.step(t);
    t += 40;
    raf.step(t);

    const snapshot = monitor.getSnapshot();
    const expectedAvg = (9 * 16 + 40) / 10;
    expect(snapshot.avgFrameMs).toBeCloseTo(expectedAvg, 5);
    expect(snapshot.fps).toBeCloseTo(1000 / expectedAvg, 5);
    expect(snapshot.p95FrameMs).toBe(40);
    // reportIntervalMs(100ms)에 따라 갱신이 스로틀링되어 전달된다.
    expect(received.length).toBeGreaterThanOrEqual(3);

    unsubscribe();
    monitor.dispose();
  });

  it("브라우저 FPS와 별도로 초당 실제 지도 렌더 횟수와 렌더 CPU 시간을 집계한다", () => {
    const gl: WebGLDrawContext = {
      drawArrays: vi.fn(),
      drawElements: vi.fn(),
    };
    const { map, emitRender } = createMockMap(gl);
    const raf = createManualRaf();
    let clock = 0;

    const monitor = createPerfMonitor(map, {
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      getDpr: () => 1,
      getMemory: () => undefined,
      now: () => clock,
    });

    // 브라우저는 60Hz로 프레임을 주지만 지도는 약 4프레임마다 한 번만 다시 그린다.
    for (let frame = 0; frame < 60; frame++) {
      clock = frame * (1000 / 60);
      raf.step(clock);
      if (frame % 4 === 0) {
        gl.drawArrays(GL_TRIANGLES, 0, 3);
        clock += 3;
        gl.drawElements(GL_TRIANGLES, 6, GL_UNSIGNED_SHORT, 0);
        clock += 2;
        emitRender();
      }
    }

    const snapshot = monitor.getSnapshot();
    expect(snapshot.fps).toBeCloseTo(60, 0);
    expect(snapshot.mapRendersPerSecond).toBe(15);
    expect(snapshot.renderCpuMs).toBeCloseTo(5, 5);

    // 1초 넘게 다시 그리지 않으면 렌더 횟수는 0으로 떨어진다.
    clock += 1500;
    expect(monitor.getSnapshot().mapRendersPerSecond).toBe(0);

    // draw 없이 render만 발생한 프레임은 CPU 시간 표본에 넣지 않는다.
    emitRender();
    expect(monitor.getSnapshot().renderCpuMs).toBeCloseTo(5, 5);

    monitor.dispose();
  });

  it("dispose() 시 자체 속성과 프로토타입 상속 WebGL 메서드를 모두 완전히 복원한다", () => {
    // 1) 실제 WebGL2RenderingContext처럼 프로토타입에 메서드가 있는 경우
    const protoDrawArrays = vi.fn();
    const protoDrawElements = vi.fn();
    const protoDrawArraysInstanced = vi.fn();
    const protoDrawElementsInstanced = vi.fn();
    const protoDrawRangeElements = vi.fn();

    const proto: WebGLDrawContext = {
      drawArrays: protoDrawArrays,
      drawElements: protoDrawElements,
      drawArraysInstanced: protoDrawArraysInstanced,
      drawElementsInstanced: protoDrawElementsInstanced,
      drawRangeElements: protoDrawRangeElements,
    };
    const protoGl: WebGLDrawContext = Object.create(proto);

    const { map: protoMap, renderListeners, emitRender } = createMockMap(protoGl);
    const raf = createManualRaf();

    const monitor = createPerfMonitor(protoMap, {
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
    });

    expect(protoGl.drawArrays).not.toBe(protoDrawArrays);
    expect(Object.prototype.hasOwnProperty.call(protoGl, "drawArrays")).toBe(true);
    expect(renderListeners.size).toBe(1);

    protoGl.drawArrays(GL_TRIANGLES, 0, 6);
    emitRender();
    expect(monitor.getSnapshot().drawCalls).toBe(1);

    monitor.dispose();
    // 중복 dispose 호출도 안전해야 한다.
    monitor.dispose();

    // 프로토타입 상속 메서드 복원 및 자체 오버라이드 속성 제거 확인
    expect(Object.prototype.hasOwnProperty.call(protoGl, "drawArrays")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(protoGl, "drawElements")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(protoGl, "drawArraysInstanced")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(protoGl, "drawElementsInstanced")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(protoGl, "drawRangeElements")).toBe(false);
    expect(protoGl.drawArrays).toBe(protoDrawArrays);
    expect(protoGl.drawElements).toBe(protoDrawElements);
    expect(protoGl.drawArraysInstanced).toBe(protoDrawArraysInstanced);
    expect(protoGl.drawElementsInstanced).toBe(protoDrawElementsInstanced);
    expect(protoGl.drawRangeElements).toBe(protoDrawRangeElements);
    expect(renderListeners.size).toBe(0);
    expect(raf.pendingCount()).toBe(0);
    expect(raf.canceled.length).toBe(1);

    // 2) 객체 자체 속성으로 메서드가 있는 경우
    const ownDrawArrays = vi.fn();
    const ownDrawElements = vi.fn();
    const ownGl: WebGLDrawContext = {
      drawArrays: ownDrawArrays,
      drawElements: ownDrawElements,
    };
    const { map: ownMap } = createMockMap(ownGl);
    const ownMonitor = createPerfMonitor(ownMap, {
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
    });

    expect(ownGl.drawArrays).not.toBe(ownDrawArrays);
    ownMonitor.dispose();
    expect(ownGl.drawArrays).toBe(ownDrawArrays);
    expect(ownGl.drawElements).toBe(ownDrawElements);
    expect(Object.prototype.hasOwnProperty.call(ownGl, "drawArrays")).toBe(true);
  });
});
