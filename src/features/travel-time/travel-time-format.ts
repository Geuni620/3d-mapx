import type { Coordinate, FutureLine } from "./travel-time-data";
import type { TravelNetwork } from "./travel-network";
import type { TravelEndpoint, TravelRoute } from "./travel-route";
import { nearbyComplexes } from "./travel-route";
import { isLineOpen, type TravelYear } from "./travel-years";

// 걸리는 시간은 정수 분으로만 보인다. 0분으로 반올림되는 짧은 구간은 사라져 보이지 않게 "<1"로 둔다.
export function minutesText(seconds: number, minutes = Math.round(seconds / 60)) {
  return minutes === 0 && seconds > 0 ? "<1" : String(minutes);
}

// 구성 요소를 각자 반올림하면 합이 반올림한 합계와 1~2분 어긋난다.
// 내림한 뒤 남은 분을 소수부가 큰 순서로 나눠(최대 잔여법) 합계 표시와 맞춘다.
export function partMinutes(seconds: number[]) {
  const exact = seconds.map(value => value / 60);
  const minutes = exact.map(Math.floor);
  let rest = Math.round(exact.reduce((sum, value) => sum + value, 0)) - minutes.reduce((sum, value) => sum + value, 0);
  const order = exact.map((_, i) => i).sort((a, b) => (exact[b] - minutes[b]) - (exact[a] - minutes[a]));
  for (const i of order) {
    if (rest <= 0) break;
    minutes[i] += 1;
    rest -= 1;
  }
  return minutes;
}

interface YearRoute {
  year: number;
  route: TravelRoute | null;
  network: TravelNetwork;
}

/** 대표 결과 아래 한 줄. note가 줄여 쓴 것이면 noteFull에 전체 노선 이름을 둔다. */
export interface YearChange {
  lead: string;
  value?: string;
  note?: string;
  noteFull?: string;
}

// 기준 연도 경로에 없던 장래 노선만 원인으로 본다. 탄 시간이 긴 노선을 앞에 둔다.
export function addedFutureLines(current: YearRoute, baseline: YearRoute) {
  const before = new Set(futureServicesUsed(baseline.route, baseline.network));
  const seconds = new Map<string, number>();
  for (const leg of current.route?.legs ?? []) {
    if (leg.kind !== "ride") continue;
    for (const service of leg.services) {
      if (!current.network.services.get(service)?.future || before.has(service)) continue;
      seconds.set(service, (seconds.get(service) ?? 0) + leg.seconds);
    }
  }
  return [...seconds].sort((a, b) => b[1] - a[1]).map(([service]) => current.network.services.get(service)!.label);
}

function openedNote(lines: string[]): Pick<YearChange, "note" | "noteFull"> {
  if (!lines.length) return {};
  if (lines.length === 1) return { note: `${lines[0]} 개통` };
  return { note: `${lines[0]} 외 ${lines.length - 1}개 노선 개통`, noteFull: `${lines.join("·")} 개통` };
}

/**
 * 선택 연도가 기준 연도와 몇 분 다른지와 그 이유.
 * 분 차이는 연도 탭에 보이는 반올림한 분끼리 빼서 탭 숫자와 어긋나지 않게 한다.
 * 변화가 없을 때의 이유는 최단 경로 탐색 결과로 말할 수 있는 것만 쓴다.
 * 개통 노선을 쓰지 않은 최단 경로라면, 개통 노선을 거치는 어떤 경로도 이보다 빠르지 않다.
 */
export function yearChange(current: YearRoute, baseline: YearRoute, mode: string): YearChange {
  if (current.year === baseline.year) return { lead: "비교 기준", note: "현재 운행 노선" };
  const lead = `${baseline.year} 대비`;
  if (!current.route) return { lead, value: "비교 불가" };
  const added = addedFutureLines(current, baseline);
  if (!baseline.route) return { lead: `${baseline.year}에는`, value: "경로 없음", ...openedNote(added) };
  const minutes = Math.round(current.route.totalSeconds / 60) - Math.round(baseline.route.totalSeconds / 60);
  if (minutes < 0) return { lead, value: `−${-minutes}분`, ...openedNote(added) };
  if (minutes > 0) return { lead, value: `+${minutes}분` };
  if (baseline.route.totalSeconds - current.route.totalSeconds >= 1 && added.length) {
    return { lead, value: "1분 미만 단축", ...openedNote(added) };
  }
  const anyOpen = [...current.network.services.values()].some(service => service.future);
  const note = mode === "car-only" ? "철도 개통과 무관"
    : anyOpen ? "개통 노선을 타도 빠르지 않음" : "계산에 넣은 개통 노선 없음";
  return { lead, value: "변화 없음", note };
}

export interface YearSwitchSummary {
  year: TravelYear;
  detail: string;
}

function formatLineGroup(names: string[]) {
  if (names.length === 1) return names[0];
  if (names.length <= 3) return names.join("·");
  return `신설 ${names.length}개 노선`;
}

/** 연도 버튼을 눌렀을 때 일시 배너에 띄울 간결한 변화 요약. */
export function yearSwitchSummary(
  lines: FutureLine[],
  current: YearRoute & { year: TravelYear },
  previousChrono: (YearRoute & { year: TravelYear }) | null,
  baseline: YearRoute & { year: TravelYear },
  mode: string,
): YearSwitchSummary {
  if (current.year === baseline.year) return { year: current.year, detail: "현재 운행 노선 기준" };
  const prevYear = previousChrono?.year ?? baseline.year;
  const newlyRoutable = lines
    .filter(line => line.routing.enabled && isLineOpen(line, current.year) && !isLineOpen(line, prevYear))
    .map(line => line.shortName);
  const newlyDisplayOnly = lines
    .filter(line => line.included && !line.routing.enabled && isLineOpen(line, current.year) && !isLineOpen(line, prevYear))
    .map(line => line.shortName);

  if (mode === "car-only" && current.route) {
    return { year: current.year, detail: "승용차 단독은 철도 개통과 무관" };
  }
  if (!current.route) {
    if (newlyRoutable.length > 0) return { year: current.year, detail: `${formatLineGroup(newlyRoutable)} 개통 반영` };
    if (newlyDisplayOnly.length > 0) return { year: current.year, detail: `${formatLineGroup(newlyDisplayOnly)} 노선 표시 추가` };
    return { year: current.year, detail: `${prevYear}년과 동일 계산망` };
  }

  const usedAdded = addedFutureLines(current, baseline);
  if (!baseline.route) {
    return {
      year: current.year,
      detail: usedAdded.length ? `${formatLineGroup(usedAdded)} 개통으로 경로 연결` : `${current.year}년 경로 연결`,
    };
  }
  const currentMinutes = Math.round(current.route.totalSeconds / 60);
  const diffMinutes = currentMinutes - Math.round(baseline.route.totalSeconds / 60);
  if (diffMinutes < 0) {
    const prevMinutes = previousChrono?.route ? Math.round(previousChrono.route.totalSeconds / 60) : null;
    if (newlyRoutable.length === 0) {
      return { year: current.year, detail: `${prevYear}년과 동일 계산망 · ${baseline.year} 대비 −${-diffMinutes}분` };
    }
    if (prevMinutes !== null && prevMinutes <= currentMinutes) {
      return { year: current.year, detail: `${formatLineGroup(newlyRoutable)} 추가 · ${prevYear}년 경로 유지` };
    }
    return {
      year: current.year,
      detail: `${usedAdded.length ? `${formatLineGroup(usedAdded)} 반영 · ` : ""}${baseline.year} 대비 −${-diffMinutes}분`,
    };
  }
  if (newlyRoutable.length > 0) {
    return { year: current.year, detail: `${formatLineGroup(newlyRoutable)} 반영 · 기존 경로 유지` };
  }
  if (newlyDisplayOnly.length > 0) {
    return { year: current.year, detail: `${prevYear}년과 동일 계산망 · ${formatLineGroup(newlyDisplayOnly)} 표시 추가` };
  }
  return { year: current.year, detail: `${prevYear}년과 동일 계산망` };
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
