import { MercatorCoordinate, type Map as MapLibreMap } from "maplibre-gl";
import type { MapCamera } from "../../atlas/map-navigation";
import { readMapCamera } from "../../atlas/map-navigation";
import { TRANSITION_MS } from "./xray-surface";
import type { trainFrame } from "./inspection-train";

export type Target = Pick<NonNullable<ReturnType<typeof trainFrame>>, "center" | "elevation" | "bearing"> & {
  zoom?: number;
  length?: number;
  body?: [number,number,number][];
  cab?: { center: [number, number]; elevation: number; bearing: number };
};
const angleDelta = (from: number, to: number) => ((to - from + 540) % 360) - 180;

// 편성의 가까운 끝과 먼 끝은 투영 배율이 다르다. 가까운 후방 시점에서 두 끝의 화면 폭을 맞춘다.
export function closeTrainFraming(width: number, focal: number, tileSize: number, meter: number, length: number, pitch: number,
  heading = 0, body: readonly [number,number,number][] = [[0,length/2,0],[0,-length/2,0]]) {
  const half = length / 2;
  const distance = Math.max(half * 1.35, Math.min(focal * length / (width * .4), focal / (tileSize * 2 ** 19.35 * meter)));
  const zoom = Math.log2(focal / (distance * tileSize * meter));
  const slope = pitch * Math.PI / 180;
  let low = 0, high = 90;
  for (let i = 0; i < 15; i++) {
    const angle = (low + high) / 2;
    const bearing = (heading - angle) * Math.PI / 180;
    const sin = Math.sin(bearing), cos = Math.cos(bearing);
    let left = Infinity, right = -Infinity;
    for (const [east,north,up] of body) {
      const depth = distance + (east * sin + north * cos) * Math.sin(slope) - up * Math.cos(slope);
      const x = focal * (east * cos - north * sin) / Math.max(1,depth);
      left = Math.min(left,x); right = Math.max(right,x);
    }
    if (right - left < width * .4) low = angle; else high = angle;
  }
  return {zoom, angle:(low+high)/2, distance};
}

export function inspectionCamera(map: MapLibreMap) {
  const original = readMapCamera(map)!;
  const limit = map.getMaxPitch();
  const previousTransform = map.transformCameraUpdate;
  let desired: MapCamera | undefined;
  let lastDrawn: MapCamera | undefined;
  let lastActive: boolean | undefined, lastFraming: string | undefined, start = 0, duration = TRANSITION_MS, origin = original;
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
    update(target: Target, active: boolean, now: number, train: boolean, framing?: "overview" | "close" | "cab") {
      if (active !== lastActive) {
        origin = readMapCamera(map)!; start = now; duration = TRANSITION_MS; lastActive = active; lastFraming = framing;
      } else if (framing !== lastFraming) {
        origin = readMapCamera(map)!; start = now; duration = 550; lastFraming = framing;
      }
      const t = reduced.matches ? 1 : Math.min(1, (now - start) / duration);
      const { clientWidth, clientHeight } = map.getCanvas();
      const meter = MercatorCoordinate.fromLngLat(target.center).meterInMercatorCoordinateUnits();
      const close = framing === "close" && train && target.length
        ? closeTrainFraming(clientWidth,map.transform.cameraToCenterDistance,map.transform.tileSize,meter,target.length,active ? 89 : 56,target.bearing + 74,target.body)
        : undefined;
      const zoom = close?.zoom ?? 18.9 + Math.min(0, Math.log2(Math.max(.4, clientWidth / Math.max(1, clientHeight)) / 1.45));
      const undergroundTrack = target.elevation < -2;
      const elevation = undergroundTrack ? target.elevation + 1.8 : Math.max(0, target.elevation);
      // 지상·고가 구간(1호선 코레일 등)에서 수동 엑스레이를 켜도 카메라가 땅 밑(90° 초과)으로 뒤집히지 않게 보정한다.
      const distance = map.transform.cameraToCenterDistance / (map.transform.tileSize * 2 ** zoom * meter);
      const undergroundPitch = Math.min(89, Math.max(85, Math.acos(Math.max(-1, Math.min(1, (-1 - elevation) / distance))) * 180 / Math.PI));
      const pitch = undergroundTrack ? undergroundPitch : 64;
      let cabView: MapCamera | undefined;
      if (framing === "cab" && train && target.cab) {
        // 선두차 앞유리 위치에서 38m 전방 선로를 바라보도록 시점 거리와 고도를 맞춘다.
        const cabDistance = 38;
        const cabMeter = MercatorCoordinate.fromLngLat(target.cab.center).meterInMercatorCoordinateUnits();
        const cabZoom = Math.min(22, Math.log2(map.transform.cameraToCenterDistance / (cabDistance * map.transform.tileSize * cabMeter)));
        const cabElevation = target.cab.elevation + 1.8;
        const cabPitch = active
          ? Math.min(91, Math.max(84, Math.acos(Math.max(-1, Math.min(1, (-1 - cabElevation) / cabDistance))) * 180 / Math.PI))
          : 78;
        cabView = {
          center: target.cab.center,
          elevation: cabElevation,
          bearing: target.cab.bearing,
          pitch: cabPitch,
          zoom: cabZoom,
        };
      }
      const to: MapCamera = framing === "overview" ? {...target,zoom:target.zoom!,pitch:57} :
        cabView ? cabView :
        close ? {...target, elevation:active && undergroundTrack ? elevation : target.elevation, zoom:close.zoom, pitch:active && undergroundTrack ? undergroundPitch : 56, bearing:target.bearing + 74 - close.angle} : active ? { ...target, bearing: target.bearing + (train ? 18 : 0), elevation, pitch, zoom: undergroundTrack ? zoom : (target.zoom ?? 17.8) } :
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
