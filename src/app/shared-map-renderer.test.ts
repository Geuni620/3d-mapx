import type { Map as MapLibreMap } from "maplibre-gl";
import { ACESFilmicToneMapping, BasicShadowMap, NoToneMapping, PCFShadowMap, type WebGLRenderer } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { acquireMapRenderer, renderWithMapRenderer } from "./shared-map-renderer";

interface MockRenderer {
  autoClear: boolean;
  sortObjects: boolean;
  toneMapping: number;
  toneMappingExposure: number;
  shadowMap: { enabled: boolean; type: number };
  resetState: ReturnType<typeof vi.fn>;
  setViewport: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
}

const createdRenderers = vi.hoisted(() => [] as MockRenderer[]);
const constructorCalls = vi.hoisted(() => vi.fn());

vi.mock("three", async original => ({
  ...await original<typeof import("three")>(),
  // three가 new로 만들므로 생성자만 있는 클래스 모양이 필요하다.
  // oxlint-disable-next-line typescript/no-extraneous-class
  WebGLRenderer: class {
    constructor(options: unknown) {
      constructorCalls(options);
      const instance: MockRenderer = {
        autoClear: true,
        sortObjects: true,
        toneMapping: NoToneMapping,
        toneMappingExposure: 1,
        shadowMap: { enabled: false, type: BasicShadowMap },
        resetState: vi.fn(),
        setViewport: vi.fn(),
        dispose: vi.fn(),
      };
      createdRenderers.push(instance);
      return instance;
    }
  },
}));

function createMockMap(canvas = {} as HTMLCanvasElement) {
  return { getCanvas: () => canvas } as unknown as MapLibreMap;
}

function createMockGL(width = 800, height = 600) {
  return { drawingBufferWidth: width, drawingBufferHeight: height } as unknown as WebGL2RenderingContext;
}

beforeEach(() => {
  createdRenderers.length = 0;
  constructorCalls.mockClear();
});

describe("공유 지도 WebGLRenderer", () => {
  it("같은 (map, gl)에서는 단일 렌더러를 공유하고 참조가 0이 될 때만 dispose한다", () => {
    const canvas = {} as HTMLCanvasElement;
    const map = createMockMap(canvas);
    const gl = createMockGL();

    const first = acquireMapRenderer(map, gl);
    const second = acquireMapRenderer(map, gl);

    expect(constructorCalls).toHaveBeenCalledOnce();
    expect(constructorCalls).toHaveBeenCalledWith({ canvas, context: gl });
    expect(first.renderer).toBe(second.renderer);
    expect(first.renderer.autoClear).toBe(false);

    first.release();
    expect(createdRenderers[0].dispose).not.toHaveBeenCalled();

    second.release();
    expect(createdRenderers[0].dispose).toHaveBeenCalledOnce();

    // 모두 해제된 뒤 다시 획득하면 새 렌더러를 만든다.
    const third = acquireMapRenderer(map, gl);
    expect(constructorCalls).toHaveBeenCalledTimes(2);
    expect(third.renderer).not.toBe(first.renderer);
    third.release();
    expect(createdRenderers[1].dispose).toHaveBeenCalledOnce();
  });

  it("같은 핸들의 release를 여러 번 호출해도 멱등하게 동작한다", () => {
    const map = createMockMap();
    const gl = createMockGL();

    const first = acquireMapRenderer(map, gl);
    const second = acquireMapRenderer(map, gl);

    first.release();
    first.release();
    expect(createdRenderers[0].dispose).not.toHaveBeenCalled();

    second.release();
    second.release();
    expect(createdRenderers[0].dispose).toHaveBeenCalledOnce();
  });

  it("WebGL 컨텍스트가 바뀌면 새 렌더러를 만들고 이전 해제 시 새 항목을 지우지 않는다", () => {
    const map = createMockMap();
    const gl1 = createMockGL(640, 480);
    const gl2 = createMockGL(1280, 720);

    const oldHandle = acquireMapRenderer(map, gl1);
    const newHandle1 = acquireMapRenderer(map, gl2);

    expect(constructorCalls).toHaveBeenCalledTimes(2);
    expect(newHandle1.renderer).not.toBe(oldHandle.renderer);

    // 이전 컨텍스트 핸들이 나중에 해제돼도 현재 컨텍스트의 공유 항목을 유지해야 한다.
    oldHandle.release();
    expect(createdRenderers[0].dispose).toHaveBeenCalledOnce();
    expect(createdRenderers[1].dispose).not.toHaveBeenCalled();

    const newHandle2 = acquireMapRenderer(map, gl2);
    expect(newHandle2.renderer).toBe(newHandle1.renderer);
    expect(constructorCalls).toHaveBeenCalledTimes(2);

    newHandle1.release();
    expect(createdRenderers[1].dispose).not.toHaveBeenCalled();
    newHandle2.release();
    expect(createdRenderers[1].dispose).toHaveBeenCalledOnce();
  });

  it("렌더 중 임시 옵션을 적용하고 정상 종료와 예외 모두에서 옵션과 상태를 원복한다", () => {
    const map = createMockMap();
    const gl = createMockGL(1024, 768);
    const { renderer, release } = acquireMapRenderer(map, gl);
    const mock = createdRenderers[0];

    const observed: Record<string, unknown> = {};
    renderWithMapRenderer(
      renderer,
      gl,
      () => {
        observed.sortObjects = renderer.sortObjects;
        observed.toneMapping = renderer.toneMapping;
        observed.toneMappingExposure = renderer.toneMappingExposure;
        observed.shadowMapEnabled = renderer.shadowMap.enabled;
        observed.shadowMapType = renderer.shadowMap.type;
      },
      {
        sortObjects: false,
        toneMapping: ACESFilmicToneMapping,
        toneMappingExposure: 1.35,
        shadowMapEnabled: true,
        shadowMapType: PCFShadowMap,
      },
    );

    expect(observed).toEqual({
      sortObjects: false,
      toneMapping: ACESFilmicToneMapping,
      toneMappingExposure: 1.35,
      shadowMapEnabled: true,
      shadowMapType: PCFShadowMap,
    });
    expect(mock.setViewport).toHaveBeenCalledWith(0, 0, 1024, 768);
    expect(mock.resetState).toHaveBeenCalledTimes(2);
    expect(renderer.sortObjects).toBe(true);
    expect(renderer.toneMapping).toBe(NoToneMapping);
    expect(renderer.toneMappingExposure).toBe(1);
    expect(renderer.shadowMap.enabled).toBe(false);
    expect(renderer.shadowMap.type).toBe(BasicShadowMap);

    // draw에서 예외가 발생해도 모든 옵션과 WebGL 상태가 원복돼야 한다.
    expect(() =>
      renderWithMapRenderer(
        renderer as WebGLRenderer,
        gl,
        () => {
          throw new Error("render failed");
        },
        {
          sortObjects: false,
          toneMapping: ACESFilmicToneMapping,
          toneMappingExposure: 2.1,
          shadowMapEnabled: true,
          shadowMapType: PCFShadowMap,
        },
      ),
    ).toThrow("render failed");

    expect(mock.resetState).toHaveBeenCalledTimes(4);
    expect(renderer.sortObjects).toBe(true);
    expect(renderer.toneMapping).toBe(NoToneMapping);
    expect(renderer.toneMappingExposure).toBe(1);
    expect(renderer.shadowMap.enabled).toBe(false);
    expect(renderer.shadowMap.type).toBe(BasicShadowMap);

    release();
  });
});
