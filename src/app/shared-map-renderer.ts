import type { Map as MapLibreMap } from "maplibre-gl";
import { WebGLRenderer, type ShadowMapType, type ToneMapping } from "three";

type MapGLContext = WebGLRenderingContext | WebGL2RenderingContext;

interface SharedRendererEntry {
  gl: MapGLContext;
  renderer: WebGLRenderer;
  refs: number;
}

export interface SharedMapRendererHandle {
  renderer: WebGLRenderer;
  release: () => void;
}

export interface MapRendererOverrides {
  sortObjects?: boolean;
  toneMapping?: ToneMapping;
  toneMappingExposure?: number;
  shadowMapEnabled?: boolean;
  shadowMapType?: ShadowMapType;
}

const sharedRenderers = new WeakMap<MapLibreMap, SharedRendererEntry>();

// 같은 MapLibre WebGL 컨텍스트를 쓰는 Three.js 커스텀 레이어가 하나의 WebGLRenderer를 공유한다.
export function acquireMapRenderer(map: MapLibreMap, gl: MapGLContext): SharedMapRendererHandle {
  let entry = sharedRenderers.get(map);
  if (!entry || entry.gl !== gl) {
    const renderer = new WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl as WebGL2RenderingContext,
    });
    renderer.autoClear = false;
    entry = { gl, renderer, refs: 0 };
    sharedRenderers.set(map, entry);
  }
  entry.refs += 1;

  const acquired = entry;
  let released = false;
  return {
    renderer: acquired.renderer,
    release() {
      if (released) return;
      released = true;
      acquired.refs -= 1;
      if (acquired.refs === 0) {
        if (sharedRenderers.get(map) === acquired) {
          sharedRenderers.delete(map);
        }
        acquired.renderer.dispose();
      }
    },
  };
}

// 레이어별 렌더링 옵션을 임시 적용하고, 예외가 나더라도 공유 렌더러 옵션과 WebGL 상태를 원복한다.
export function renderWithMapRenderer(
  renderer: WebGLRenderer,
  gl: MapGLContext,
  draw: () => void,
  overrides?: MapRendererOverrides,
) {
  const hasSortObjects = overrides?.sortObjects !== undefined;
  const hasToneMapping = overrides?.toneMapping !== undefined;
  const hasToneMappingExposure = overrides?.toneMappingExposure !== undefined;
  const hasShadowMapEnabled = overrides?.shadowMapEnabled !== undefined;
  const hasShadowMapType = overrides?.shadowMapType !== undefined;

  const previousSortObjects = hasSortObjects ? renderer.sortObjects : undefined;
  const previousToneMapping = hasToneMapping ? renderer.toneMapping : undefined;
  const previousToneMappingExposure = hasToneMappingExposure ? renderer.toneMappingExposure : undefined;
  const previousShadowMapEnabled = hasShadowMapEnabled ? renderer.shadowMap.enabled : undefined;
  const previousShadowMapType = hasShadowMapType ? renderer.shadowMap.type : undefined;

  if (hasSortObjects) renderer.sortObjects = overrides.sortObjects!;
  if (hasToneMapping) renderer.toneMapping = overrides.toneMapping!;
  if (hasToneMappingExposure) renderer.toneMappingExposure = overrides.toneMappingExposure!;
  if (hasShadowMapEnabled) renderer.shadowMap.enabled = overrides.shadowMapEnabled!;
  if (hasShadowMapType) renderer.shadowMap.type = overrides.shadowMapType!;

  try {
    renderer.resetState();
    renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    draw();
  } finally {
    if (hasSortObjects) renderer.sortObjects = previousSortObjects!;
    if (hasToneMapping) renderer.toneMapping = previousToneMapping!;
    if (hasToneMappingExposure) renderer.toneMappingExposure = previousToneMappingExposure!;
    if (hasShadowMapEnabled) renderer.shadowMap.enabled = previousShadowMapEnabled!;
    if (hasShadowMapType) renderer.shadowMap.type = previousShadowMapType!;
    renderer.resetState();
  }
}
