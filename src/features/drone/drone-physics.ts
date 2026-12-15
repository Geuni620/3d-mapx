export type DroneCameraView = "chase" | "fpv";

export interface DronePreset {
  id: string;
  label: string;
  lng: number;
  lat: number;
  altitude: number;
  headingDegrees: number;
}

export interface DroneState {
  lng: number;
  lat: number;
  altitude: number;
  heading: number;
  yawRate: number;
  vx: number;
  vy: number;
  vz: number;
  pitch: number;
  roll: number;
  gimbalPitch: number;
  rotorPhase: number;
}

export interface DroneInput {
  forward: boolean;
  backward: boolean;
  strafeLeft: boolean;
  strafeRight: boolean;
  yawLeft: boolean;
  yawRight: boolean;
  ascend: boolean;
  descend: boolean;
  boost: boolean;
  gimbalUp: boolean;
  gimbalDown: boolean;
}

export const DRONE_MIN_ALTITUDE = 16;
export const DRONE_MAX_ALTITUDE = 900;
export const DRONE_DEFAULT_ALTITUDE = 110;
export const DRONE_MIN_GIMBAL_PITCH = -0.05;
export const DRONE_MAX_GIMBAL_PITCH = 1.15;
export const DRONE_DEFAULT_GIMBAL_PITCH = 0.28;

// 수도권 밖으로 벗어나지 않도록 서울·경기 광역 범위로 제한한다.
const BOUNDS = {
  minLng: 126.45,
  maxLng: 127.65,
  minLat: 37.1,
  maxLat: 37.9,
} as const;

const METERS_PER_DEGREE_LAT = 111_320;
const YAW_SPEED_RAD_PER_SEC = 0.95;
const YAW_RESPONSE_SEC = 0.18;
const GIMBAL_SPEED_RAD_PER_SEC = 0.85;
const MAX_TILT_RAD = 0.36;
const HORIZONTAL_RESPONSE_SEC = 0.15;
const VERTICAL_RESPONSE_SEC = 0.2;
const TILT_RESPONSE_SEC = 0.14;

// 3D 열차·한강 철교·도심 건물을 바로 체감할 수 있는 대표 비행 지점이다.
export const DRONE_PRESETS: readonly DronePreset[] = [
  {
    id: "dangsan",
    label: "당산철교",
    lng: 126.9038,
    lat: 37.5378,
    altitude: 85,
    headingDegrees: 24,
  },
  {
    id: "seoul-station",
    label: "서울역·남산",
    lng: 126.9722,
    lat: 37.5528,
    altitude: 145,
    headingDegrees: 22,
  },
  {
    id: "jamsil",
    label: "잠실철교",
    lng: 127.0938,
    lat: 37.5236,
    altitude: 125,
    headingDegrees: 142,
  },
  {
    id: "ddp",
    label: "동대문",
    lng: 127.0078,
    lat: 37.5651,
    altitude: 110,
    headingDegrees: 345,
  },
];

export function createEmptyDroneInput(): DroneInput {
  return {
    forward: false,
    backward: false,
    strafeLeft: false,
    strafeRight: false,
    yawLeft: false,
    yawRight: false,
    ascend: false,
    descend: false,
    boost: false,
    gimbalUp: false,
    gimbalDown: false,
  };
}

export function createDroneState(
  lng: number,
  lat: number,
  altitude = DRONE_DEFAULT_ALTITUDE,
  headingDegrees = 35,
): DroneState {
  return {
    lng: clamp(lng, BOUNDS.minLng, BOUNDS.maxLng),
    lat: clamp(lat, BOUNDS.minLat, BOUNDS.maxLat),
    altitude: clamp(altitude, DRONE_MIN_ALTITUDE, DRONE_MAX_ALTITUDE),
    heading: normalizeAngle((headingDegrees * Math.PI) / 180),
    yawRate: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    pitch: 0,
    roll: 0,
    gimbalPitch: DRONE_DEFAULT_GIMBAL_PITCH,
    rotorPhase: 0,
  };
}

export function createDroneFromPreset(preset: DronePreset): DroneState {
  return createDroneState(preset.lng, preset.lat, preset.altitude, preset.headingDegrees);
}

// 고도가 높을수록 넓은 도시를 쾌적하게 횡단하고, 저공에서는 세밀하게 조종하도록 속도를 스케일한다.
export function droneMaxHorizontalSpeed(altitude: number, boost: boolean) {
  const base = Math.min(320, 48 + altitude * 0.42);
  return boost ? base * 2.2 : base;
}

export function droneMaxVerticalSpeed(altitude: number, boost: boolean) {
  const base = Math.min(85, 22 + altitude * 0.1);
  return boost ? base * 1.65 : base;
}

export function stepDroneState(state: DroneState, input: Readonly<DroneInput>, rawDt: number): DroneState {
  const dt = Math.min(0.05, Math.max(0, rawDt));
  if (dt === 0) return state;

  const yawAxis = Number(input.yawRight) - Number(input.yawLeft);
  const targetYawRate = yawAxis * YAW_SPEED_RAD_PER_SEC;
  const yawBlend = 1 - Math.exp(-dt / YAW_RESPONSE_SEC);
  const nextYawRate = state.yawRate + (targetYawRate - state.yawRate) * yawBlend;
  const yawRate = Math.abs(nextYawRate) < 0.004 && yawAxis === 0 ? 0 : nextYawRate;
  const heading = normalizeAngle(state.heading + yawRate * dt);

  const gimbalAxis = Number(input.gimbalDown) - Number(input.gimbalUp);
  const gimbalPitch = clamp(
    state.gimbalPitch + gimbalAxis * GIMBAL_SPEED_RAD_PER_SEC * dt,
    DRONE_MIN_GIMBAL_PITCH,
    DRONE_MAX_GIMBAL_PITCH,
  );

  let localForward = Number(input.forward) - Number(input.backward) * 0.72;
  let localRight = (Number(input.strafeRight) - Number(input.strafeLeft)) * 0.75;
  const planarMagnitude = Math.hypot(localForward, localRight);
  if (planarMagnitude > 1) {
    localForward /= planarMagnitude;
    localRight /= planarMagnitude;
  }

  const maxSpeed = droneMaxHorizontalSpeed(state.altitude, input.boost);
  const sinH = Math.sin(heading);
  const cosH = Math.cos(heading);
  // heading 0 = 북(+Y), +PI/2 = 동(+X)
  const targetVx = (localForward * sinH + localRight * cosH) * maxSpeed;
  const targetVy = (localForward * cosH - localRight * sinH) * maxSpeed;

  const climbAxis = Number(input.ascend) - Number(input.descend);
  const targetVz = climbAxis * droneMaxVerticalSpeed(state.altitude, input.boost);

  const horizontalBlend = 1 - Math.exp(-dt / HORIZONTAL_RESPONSE_SEC);
  const verticalBlend = 1 - Math.exp(-dt / VERTICAL_RESPONSE_SEC);

  const vx = state.vx + (targetVx - state.vx) * horizontalBlend;
  const vy = state.vy + (targetVy - state.vy) * horizontalBlend;
  const vz = state.vz + (targetVz - state.vz) * verticalBlend;

  const metersPerDegreeLng = METERS_PER_DEGREE_LAT * Math.max(0.2, Math.cos((state.lat * Math.PI) / 180));
  const nextLng = clamp(state.lng + (vx * dt) / metersPerDegreeLng, BOUNDS.minLng, BOUNDS.maxLng);
  const nextLat = clamp(state.lat + (vy * dt) / METERS_PER_DEGREE_LAT, BOUNDS.minLat, BOUNDS.maxLat);
  const unclampedAlt = state.altitude + vz * dt;
  const nextAltitude = clamp(unclampedAlt, DRONE_MIN_ALTITUDE, DRONE_MAX_ALTITUDE);
  const clampedVz = unclampedAlt !== nextAltitude ? 0 : vz;

  // 기체 기준 전진/좌우 속도와 회전 입력으로 자연스러운 기울기를 만든다.
  const bodyForwardSpeed = vx * sinH + vy * cosH;
  const bodyRightSpeed = vx * cosH - vy * sinH;
  const speedRatioForward = clamp(bodyForwardSpeed / Math.max(1, maxSpeed), -1, 1);
  const speedRatioRight = clamp(bodyRightSpeed / Math.max(1, maxSpeed), -1, 1);

  const targetPitch = -speedRatioForward * MAX_TILT_RAD;
  const targetRoll = clamp(
    speedRatioRight * MAX_TILT_RAD + (yawRate / YAW_SPEED_RAD_PER_SEC) * 0.14,
    -MAX_TILT_RAD * 1.15,
    MAX_TILT_RAD * 1.15,
  );

  const tiltBlend = 1 - Math.exp(-dt / TILT_RESPONSE_SEC);
  const pitch = state.pitch + (targetPitch - state.pitch) * tiltBlend;
  const roll = state.roll + (targetRoll - state.roll) * tiltBlend;

  const speedNorm = Math.hypot(vx, vy) / Math.max(1, maxSpeed);
  const rotorRate = 34 + speedNorm * 26 + Math.max(0, climbAxis) * 14 + (input.boost ? 14 : 0);
  const rotorPhase = (state.rotorPhase + rotorRate * dt) % (Math.PI * 2);

  return {
    lng: nextLng,
    lat: nextLat,
    altitude: nextAltitude,
    heading,
    yawRate,
    vx: Math.abs(vx) < 0.02 && localForward === 0 && localRight === 0 ? 0 : vx,
    vy: Math.abs(vy) < 0.02 && localForward === 0 && localRight === 0 ? 0 : vy,
    vz: Math.abs(clampedVz) < 0.02 && climbAxis === 0 ? 0 : clampedVz,
    pitch,
    roll,
    gimbalPitch,
    rotorPhase,
  };
}

export function droneSpeedKmh(state: Readonly<DroneState>) {
  return Math.hypot(state.vx, state.vy, state.vz) * 3.6;
}

export function formatCompassHeading(headingRadians: number) {
  const degrees = (((headingRadians * 180) / Math.PI) % 360 + 360) % 360;
  const labels = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
  return {
    degrees: Math.round(degrees) % 360,
    cardinal: labels[Math.round(degrees / 45) % 8],
  };
}

export function normalizeAngle(radians: number) {
  const twoPi = Math.PI * 2;
  return ((radians % twoPi) + twoPi) % twoPi;
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
