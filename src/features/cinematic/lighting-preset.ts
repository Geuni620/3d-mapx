import type { LightSpecification, SkySpecification } from "maplibre-gl";
import type { MapTheme } from "../../app/seoul-daylight";

export type LightingTime = "day" | "sunset" | "night";

export function readLightingPreset(params: URLSearchParams, theme: MapTheme, travel: boolean): LightingTime | undefined {
  if (travel || params.get("quality") !== "cinematic") return;
  const time = params.get("lighting");
  if (time === "day" || time === "sunset" || time === "night") return time;
  return theme === "dark" ? "night" : "day";
}

export const lightingProfiles = {
  day: { azimuth: 144, altitude: 48, sun: "#fff1d8", power: 2.55, sky: "#72a5cc", horizon: "#d9e6eb",
    ground: "#bfbeb1", fill: 0.95, exposure: 1.03, fog: 0.00065, pavement: "#dbded8", building: "#c5c6bd" },
  sunset: { azimuth: 258, altitude: 14, sun: "#ffb577", power: 2.9, sky: "#939fbf", horizon: "#f3c6ac",
    ground: "#9f8880", fill: 0.80, exposure: 1.04, fog: 0.0010, pavement: "#dfc7ac", building: "#cfb6a1" },
  night: { azimuth: 118, altitude: 38, sun: "#a5c0e8", power: 0.55, sky: "#14243d", horizon: "#39465e",
    ground: "#555568", fill: 0.52, exposure: 0.90, fog: 0.0012, pavement: "#192331", building: "#465361" },
} as const;

export function mapAtmosphere(time: LightingTime) {
  const p = lightingProfiles[time];
  // MapLibre는 직사광 색으로 그늘까지 곱한다. 환경광이 섞인 색으로 원거리 벽의 명암을 맞춘다.
  const tint = { day: "#fff6e7", sunset: "#ffe5cc", night: "#b7c7e0" }[time];
  const light: LightSpecification = { anchor: "map", position: [1, p.azimuth, 90 - p.altitude], color: tint, intensity: 0.36 };
  const sky: SkySpecification = { "sky-color": p.sky, "horizon-color": p.horizon, "fog-color": p.horizon,
    "sky-horizon-blend": 0.70, "horizon-fog-blend": 0.55, "fog-ground-blend": 0.62, "atmosphere-blend": 0 };
  return { light, sky };
}

export function sunDirection(time: LightingTime): [number, number, number] {
  const profile = lightingProfiles[time];
  const azimuth = profile.azimuth * Math.PI / 180, altitude = profile.altitude * Math.PI / 180;
  // 지도 로컬 축은 동쪽 +X, 위 +Y, 남쪽 +Z다.
  return [Math.sin(azimuth) * Math.cos(altitude), Math.sin(altitude), -Math.cos(azimuth) * Math.cos(altitude)];
}
