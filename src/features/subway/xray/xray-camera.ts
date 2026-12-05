import { MercatorCoordinate, type Map as MapLibreMap } from "maplibre-gl";
import type { MapCamera } from "../../atlas/map-navigation";
import { readMapCamera } from "../../atlas/map-navigation";
import { TRANSITION_MS } from "./xray-surface";
import type { trainFrame } from "./inspection-train";

export type Target = Pick<NonNullable<ReturnType<typeof trainFrame>>, "center" | "elevation" | "bearing"> & { zoom?: number; length?: number };
const angleDelta = (from: number, to: number) => ((to - from + 540) % 360) - 180;

export function inspectionCamera(map: MapLibreMap) {
  const original = readMapCamera(map)!;
  const limit = map.getMaxPitch();
  const previousTransform = map.transformCameraUpdate;
  let desired: MapCamera | undefined;
  let lastDrawn: MapCamera | undefined;
  let lastActive: boolean | undefined, start = 0, origin = original;
  // MapLibre는 음수 중심 고도를 허용하지만 눈높이는 지표로 보정한다.
  // 공개 카메라 콜백에서 엑스레이가 소유한 프레임에만 요청한 시야를 적용한다.
  const override: NonNullable<typeof previousTransform> = tr =>
    desired ? { pitch: desired.pitch, zoom: desired.zoom } : previousTransform?.(tr) ?? {};
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function draw(to: MapCamera, t: number) {
    const k = t * t * (3 - 2 * t);
    const mix = (a: number, b: number) => a + (b - a) * k;
    desired = { center: [mix(origin.center[0], to.center[0]), mix(origin.center[1], to.center[1])],
      bearing: origin.bearing + angleDelta(origin.bearing, to.bearing) * k,
      pitch: mix(origin.pitch, to.pitch), zoom: mix(origin.zoom, to.zoom), elevation: mix(origin.elevation, to.elevation) };
    if (lastDrawn && Math.abs(lastDrawn.center[0] - desired.center[0]) < 1e-9 &&
        Math.abs(lastDrawn.center[1] - desired.center[1]) < 1e-9 && lastDrawn.bearing === desired.bearing &&
        lastDrawn.pitch === desired.pitch && lastDrawn.elevation === desired.elevation && lastDrawn.zoom === desired.zoom) {
      desired = undefined;
      return;
    }
    lastDrawn = desired;
    map.jumpTo(desired);
    desired = undefined;
  }
  map.stop();
  map.setMaxPitch(Math.max(limit, 94));
  map.transformCameraUpdate = override;
  return {
    update(target: Target, active: boolean, now: number, train: boolean, framing?: "overview" | "close") {
      if (active !== lastActive) { origin = readMapCamera(map)!; start = now; lastActive = active; }
      const t = reduced.matches ? 1 : Math.min(1, (now - start) / TRANSITION_MS);
      const { clientWidth, clientHeight } = map.getCanvas();
      const meter = MercatorCoordinate.fromLngLat(target.center).meterInMercatorCoordinateUnits();
      const closeZoom = Math.log2(clientWidth * .4 / (map.transform.tileSize * meter * (target.length ?? 1)));
      const zoom = framing === "close" ? closeZoom : 18.9 + Math.min(0, Math.log2(Math.max(.4, clientWidth / Math.max(1, clientHeight)) / 1.45));
      const elevation = target.elevation + 1.8;
      // 화면 비율이 달라도 얕은 선로에서는 눈높이가 지표 아래에 오도록 시선 각도를 정한다.
      const distance = map.transform.cameraToCenterDistance / (map.transform.tileSize * 2 ** zoom * meter);
      const pitch = Math.min(94, Math.max(87, Math.acos(Math.max(-1, Math.min(1, (-1 - elevation) / distance))) * 180 / Math.PI));
      const to: MapCamera = framing === "overview" ? {...target,zoom:target.zoom!,pitch:57} :
        framing === "close" && train ? {...target, zoom:closeZoom, pitch:active ? pitch : 56, bearing:target.bearing-16} : active ? { ...target, bearing: target.bearing + (train ? 18 : 0), elevation, pitch, zoom } :
        train ? { ...target, pitch: 52, zoom: target.zoom ?? 17.8 } : original;
      draw(to, t);
      return t < 1;
    },
    release() {
      if (map.transformCameraUpdate === override) map.transformCameraUpdate = previousTransform;
      // 이동을 인계할 때 음수 중심 고도와 임시 최대 피치를 남기지 않는다.
      map.jumpTo(original);
      map.setMaxPitch(limit);
    },
  };
}
