import type { BusRide } from "./travel-access";
import type { TransferRule, TravelNetwork } from "./travel-network";
import type { RouteLeg, TravelRoute } from "./travel-route";
import type { FutureLine } from "./travel-time-data";
import {
  BUS_HEADWAYS,
  FUTURE_SERVICE_OVERRIDES,
  TRAVEL_PARAMETERS as P,
  type TravelParameter,
} from "./travel-time-parameters";

/**
 * 계산 근거 탭의 "이 경로가 쓴 값". 화면에는 이름·값·상태만 두고 출처·인용은 저장소 문서에서 관리한다.
 * - parameter: 시간 계산에 들어간 상수 한 행
 * - timetable: 1~8호선 공표 시간표(역간 시간·배차)
 * - regional: 1~8호선 밖 기준망 노선 한 행
 */
export type UsedBasisItem =
  | { kind: "parameter"; parameter: TravelParameter }
  | { kind: "timetable"; services: string[] }
  | { kind: "regional"; line: string };

const TRANSFER_PARAMETERS: Record<TransferRule, TravelParameter> = {
  csv: P.transfer,
  "csv-reverse": P.transfer,
  "same-csv": P.transfer,
  same: P.sameStationTransfer,
  future: P.futureTransfer,
  fallback: P.transferFallback,
};

// bus-network.ts의 노선 유형별 속도·배차 분류와 같아야 한다. 엔진이 고른 값을 BusRide에 싣지 않아 유형으로 다시 고른다.
const REGIONAL_BUS_TYPES = new Set(["광역", "광역급행", "직행좌석", "좌석", "공항"]);

function busRideParameters(ride: BusRide, network: TravelNetwork): TravelParameter[] {
  const regional = REGIONAL_BUS_TYPES.has(ride.routeType);
  const speed = regional ? P.regionalBusSpeed : ride.routeType === "간선" ? P.trunkBusSpeed
    : ride.routeType === "순환" ? P.circularBusSpeed : P.busSpeed;
  // 노선 자체 배차가 있으면 버스 노선 자료가 근거이고, 없을 때만 요일별 평균 배차를 쓴다.
  const headway = ride.headwayMinutes === null ? [BUS_HEADWAYS[network.band.day][regional ? 1 : 0]] : [];
  return [speed, ...headway, P.busWaitRatio];
}

function accessItems(leg: Extract<RouteLeg, { kind: "access" }>, network: TravelNetwork): UsedBasisItem[] {
  const parameters: TravelParameter[] = [];
  const onStreet = leg.streetMeters !== undefined;
  switch (leg.mode) {
    case "walk":
      parameters.push(P.walkSpeed, ...(onStreet ? [] : [P.walkDetour]));
      break;
    case "bike":
      parameters.push(P.bikeHandle, P.bikeSpeed, P.bikeDetour);
      break;
    case "ddareungi":
      parameters.push(P.walkSpeed, P.walkDetour, P.dockRental, P.bikeSpeed, P.bikeDetour, P.dockReturn);
      break;
    case "bus":
      parameters.push(P.walkSpeed, P.walkDetour, ...leg.bus.flatMap(ride => busRideParameters(ride, network)));
      break;
    case "car":
      parameters.push(P.carDeparture, ...(onStreet ? [] : [P.roadDetour]), P.localRoadMeters, P.carSpeed);
      if (leg.meters > P.localRoadMeters.value) parameters.push(P.expresswaySpeed);
      parameters.push(leg.role === "access" ? P.parkRideParking : P.destinationParking);
      break;
  }
  return parameters.map(parameter => ({ kind: "parameter", parameter }));
}

type RideLeg = Extract<RouteLeg, { kind: "ride" }>;

function serviceItems(service: string, leg: RideLeg, network: TravelNetwork): UsedBasisItem[] {
  const info = network.services.get(service);
  if (!info) return [];
  if (info.regional) return [{ kind: "regional", line: service }];
  if (!info.future) return [{ kind: "timetable", services: [service] }];
  const line = network.openFutureLines.find(item => item.id === service);
  const speeds = network.futureSegmentSpeeds.get(service);
  const headway = network.futureHeadways.get(service);
  if (!line?.routing.enabled || !speeds || !headway) return [];
  // 구간마다 근거가 다른 노선(GTX-B·C)은 탄 구간의 속도만 고른다.
  // 직결로 이어 탄 노선은 타고 내린 승강장이 다른 노선에 있어 구간을 가릴 수 없으므로 노선 전체 값을 든다.
  const from = line.routing.order.indexOf(leg.fromPlatform);
  const to = line.routing.order.indexOf(leg.toPlatform);
  const ridden = from < 0 || to < 0 ? speeds : speeds.slice(Math.min(from, to), Math.max(from, to));
  return [...new Set(ridden.map(speed => sourceTiming(line, speed))), headway].map(parameter => ({ kind: "parameter", parameter }));
}

/**
 * 구간 소요시간 출처에서 앱이 나눠 구한 표정속도 대신 출처의 소요시간("덕정–삼성 29분")을 보인다.
 * 방문자에게는 공표된 분이 계산한 km/h보다 읽기 쉽다. 표정속도 이름은 travel-network.ts의 futureSegmentTimes와 같아야 한다.
 */
function sourceTiming(line: FutureLine, speed: TravelParameter) {
  const override = FUTURE_SERVICE_OVERRIDES[line.id];
  const timings = override?.timings ?? (override?.timing ? [override.timing] : []);
  return timings.find(timing => `${line.shortName} ${timing.from}–${timing.to} 표정속도` === speed.label)?.parameter ?? speed;
}

// 1~8호선은 모두 같은 시간표가 근거라 탄 노선을 한 행에 모은다.
function itemKey(item: UsedBasisItem) {
  switch (item.kind) {
    case "parameter": return `parameter:${item.parameter.label}`;
    case "timetable": return "timetable";
    case "regional": return `regional:${item.line}`;
  }
}

/** 경로 구간 순서대로, 같은 값은 처음 쓴 자리에 한 번만 둔다. */
export function usedBasis(route: TravelRoute | null, network: TravelNetwork): UsedBasisItem[] {
  if (!route) return [];
  const items: UsedBasisItem[] = [];
  const firstRide = route.legs.findIndex(leg => leg.kind === "ride");
  const lastRide = route.legs.findLastIndex(leg => leg.kind === "ride");
  route.legs.forEach((leg, i) => {
    if (leg.kind === "access") items.push(...accessItems(leg, network));
    else if (leg.kind === "transfer") items.push({ kind: "parameter", parameter: TRANSFER_PARAMETERS[leg.rule] });
    else {
      if (i === firstRide && route.breakdown.entry > 0) items.push({ kind: "parameter", parameter: P.entry });
      if (leg.waitSeconds > 0) items.push({ kind: "parameter", parameter: P.waitRatio });
      for (const service of leg.services) items.push(...serviceItems(service, leg, network));
      // 진출은 마지막 탑승 뒤, 도착지 이동 앞에 둔다.
      if (i === lastRide && route.breakdown.exit > 0) items.push({ kind: "parameter", parameter: P.exit });
    }
  });
  const seen = new Map<string, UsedBasisItem>();
  return items.filter(item => {
    const key = itemKey(item);
    const first = seen.get(key);
    if (first?.kind === "timetable" && item.kind === "timetable") {
      first.services.push(...item.services.filter(service => !first.services.includes(service)));
    }
    if (first) return false;
    seen.set(key, item);
    return true;
  });
}
