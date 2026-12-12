import type { Coordinate } from "./travel-time-data";
import type { TravelNetwork } from "./travel-network";
import type { TravelEndpoint, TravelRoute } from "./travel-route";
import { nearbyComplexes } from "./travel-route";

export function minutesText(seconds: number) {
  const minutes = seconds / 60;
  return minutes < 10 && minutes % 1 !== 0 ? minutes.toFixed(1).replace(/\.0$/, "") : String(Math.round(minutes));
}

export function deltaText(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes === 0) return "변화 없음";
  return `${minutes > 0 ? "+" : "−"}${Math.abs(minutes)}분`;
}

export function endpointLabel(endpoint: TravelEndpoint | null, network: TravelNetwork) {
  if (!endpoint) return null;
  if (endpoint.kind === "station") return network.complexes.get(endpoint.complex)?.name ?? endpoint.complex.split(":").at(-1)!;
  if (endpoint.label) return endpoint.label;
  const [nearest] = nearbyComplexes(network, endpoint.coordinate);
  if (!nearest) return "역에서 먼 지점";
  const name = nearest.complex.name;
  return `${name.endsWith("역") ? name : `${name}역`} 근처`;
}

export function platformName(network: TravelNetwork, id: string) {
  return network.platforms.get(id)?.name.split("(")[0] ?? id;
}

export function futureServicesUsed(route: TravelRoute | null, network: TravelNetwork) {
  return [...new Set((route?.legs ?? [])
    .flatMap(leg => leg.kind === "ride" ? leg.services : [])
    .filter(service => network.services.get(service)?.future))];
}

export function routeFailure(endpoint: TravelEndpoint, network: TravelNetwork) {
  if (endpoint.kind === "station") {
    return network.complexes.has(endpoint.complex) ? null : `${network.year}년 계산망에 아직 없는 역입니다`;
  }
  return null;
}

export const TIMELINE_PRESET = { id: "sanggye-samseong", label: "상계 → 삼성", origin: "상계", destination: "삼성" } as const;

export const TRAVEL_PRESETS = [
  { id: "jinjeop-seoul", label: "진접 → 서울역", origin: "진접", destination: "서울역" },
  { id: "byeollae-jamsil", label: "별내 → 잠실", origin: "별내", destination: "잠실" },
  { id: "byeollae-sangbong", label: "별내 → 상봉", origin: "별내", destination: "상봉" },
  TIMELINE_PRESET,
  { id: "onam-gwanghwamun", label: "오남 → 광화문", origin: "오남", destination: "광화문" },
] as const;

export function routeBounds(route: TravelRoute | null, extra: Coordinate[]) {
  const points = [
    ...extra,
    ...(route?.legs ?? []).flatMap(leg => leg.kind === "transfer" ? [] : leg.path),
  ];
  if (!points.length) return null;
  const lons = points.map(point => point[0]);
  const lats = points.map(point => point[1]);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]] as [Coordinate, Coordinate];
}

export function endpointCoordinate(endpoint: TravelEndpoint | null, network: TravelNetwork): Coordinate | null {
  if (!endpoint) return null;
  if (endpoint.kind === "point") return endpoint.coordinate;
  return network.complexes.get(endpoint.complex)?.coordinate ?? null;
}


// 비교 연도의 경로를 한 범위로 묶어 연도를 바꿔도 화면이 흔들리지 않게 한다.
export function unionBounds(all: ReturnType<typeof routeBounds>[]) {
  return all.reduce<ReturnType<typeof routeBounds>>((sum, next) => {
    if (!sum || !next) return sum ?? next;
    return [
      [Math.min(sum[0][0], next[0][0]), Math.min(sum[0][1], next[0][1])],
      [Math.max(sum[1][0], next[1][0]), Math.max(sum[1][1], next[1][1])],
    ];
  }, null);
}

/** 경로 맞춤 여백. 패널이 없거나 숨겨져 있으면 기본 여백만 두고, 있으면 패널 자리를 비운다. */
export function travelFitPadding(containerWidth: number, panel: { width: number; height: number } | null) {
  const mobile = containerWidth <= 640;
  return {
    top: 86,
    bottom: mobile && panel ? panel.height + 42 : 48,
    left: mobile ? 30 : 48,
    right: panel && !mobile ? panel.width + 40 : mobile ? 30 : 48,
  };
}
