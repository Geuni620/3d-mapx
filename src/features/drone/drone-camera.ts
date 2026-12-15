import { LngLat, type Map as MapLibreMap } from "maplibre-gl";
import type { DroneCameraView, DroneState } from "./drone-physics";

const METERS_PER_DEGREE_LAT = 111_320;
const CHASE_HEADING_TAU_SEC = 0.22;
const CHASE_ROLL_TAU_SEC = 0.18;

export interface DroneCameraRig {
  chaseHeading: number;
  cameraRollDegrees: number;
}

export interface DroneCameraOptions {
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
  elevation: number;
  roll: number;
}

export function createDroneCameraRig(initialHeading: number): DroneCameraRig {
  return {
    chaseHeading: initialHeading,
    cameraRollDegrees: 0,
  };
}

function shortestAngleDelta(from: number, to: number) {
  return ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
}

function offsetLngLat(lng: number, lat: number, eastMeters: number, northMeters: number): LngLat {
  const metersPerDegreeLng = METERS_PER_DEGREE_LAT * Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  return new LngLat(lng + eastMeters / metersPerDegreeLng, lat + northMeters / METERS_PER_DEGREE_LAT);
}

// 드론 위치·방향·짐벌 각도로부터 3인칭 추격 또는 1인칭 MapLibre 카메라를 계산한다.
export function computeDroneCamera(
  map: MapLibreMap,
  state: Readonly<DroneState>,
  rig: DroneCameraRig,
  view: DroneCameraView,
  dt: number,
): DroneCameraOptions | null {
  const safeDt = Math.min(0.05, Math.max(0, dt));
  const headingBlend = view === "fpv" ? 1 : 1 - Math.exp(-safeDt / CHASE_HEADING_TAU_SEC);
  rig.chaseHeading += shortestAngleDelta(rig.chaseHeading, state.heading) * headingBlend;

  const targetRollDegrees = (state.roll * 180) / Math.PI * (view === "fpv" ? 0.32 : 0.16);
  const rollBlend = 1 - Math.exp(-safeDt / CHASE_ROLL_TAU_SEC);
  rig.cameraRollDegrees += (targetRollDegrees - rig.cameraRollDegrees) * rollBlend;

  const forwardEast = Math.sin(rig.chaseHeading);
  const forwardNorth = Math.cos(rig.chaseHeading);

  let eyePoint: LngLat;
  let eyeAltitude: number;
  let targetPoint: LngLat;
  let targetAltitude: number;

  if (view === "fpv") {
    const lookDistance = Math.max(120, state.altitude * 2.2);
    eyePoint = new LngLat(state.lng, state.lat);
    eyeAltitude = state.altitude;
    targetPoint = offsetLngLat(state.lng, state.lat, forwardEast * lookDistance, forwardNorth * lookDistance);
    targetAltitude = Math.max(0, state.altitude - lookDistance * Math.tan(Math.max(0.08, state.gimbalPitch)));
  } else {
    // 3인칭: 드론 뒤·위에서 기체를 HUD 위 여유 공간에 두고 전방 서울 풍경을 내려다본다.
    const backDistance = 28 + Math.min(52, state.altitude * 0.14);
    const heightOffset = backDistance * (0.18 + state.gimbalPitch * 0.24);
    const lookAhead = 80 + Math.min(260, state.altitude * 0.72);

    eyePoint = offsetLngLat(state.lng, state.lat, -forwardEast * backDistance, -forwardNorth * backDistance);
    eyeAltitude = state.altitude + heightOffset;
    targetPoint = offsetLngLat(state.lng, state.lat, forwardEast * lookAhead, forwardNorth * lookAhead);
    targetAltitude = Math.max(0, state.altitude - lookAhead * Math.tan(Math.max(0.12, state.gimbalPitch)) * 0.62);
  }

  const camera = map.calculateCameraOptionsFromTo(eyePoint, eyeAltitude, targetPoint, targetAltitude);
  if (
    camera.center === undefined ||
    camera.zoom === undefined ||
    camera.pitch === undefined ||
    camera.bearing === undefined
  ) {
    return null;
  }

  return {
    center: LngLat.convert(camera.center),
    zoom: camera.zoom,
    pitch: camera.pitch,
    bearing: camera.bearing,
    elevation: camera.elevation ?? targetAltitude,
    roll: rig.cameraRollDegrees,
  };
}
