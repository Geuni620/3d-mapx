import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { isInCapitalArea } from "../subway/user-location";
import { FUTURE_LINES, type FutureLine } from "./travel-time-data";
import {
  TRAVEL_PRESETS,
  endpointLabel,
  futureServicesUsed,
  minutesText,
  partMinutes,
  platformName,
  routeFailure,
  yearChange,
  type YearChange,
} from "./travel-time-format";
import { TIME_BANDS, type TimeBand, type TransferRule, type TravelNetwork } from "./travel-network";
import { BREAKDOWN_KEYS, BREAKDOWN_LABELS, type AccessComparison, type BreakdownKey, type TravelEndpoint, type TravelRoute } from "./travel-route";
import { ACCESS_MODE_LABELS, type BusRide } from "./travel-access";
import { ACCESS_COLORS, comparisonLabel, type ComparisonMode } from "./travel-mode-display";
import { busColor } from "./bus-ride-display";
import { TravelModeIcon } from "./travel-mode-icon";
import { TravelModeComparison } from "./travel-mode-comparison";
import type { ParameterStatus, TravelParameter } from "./travel-time-parameters";
import { describeOpening, isLineOpen, TRAVEL_YEARS, type TravelYear } from "./travel-years";
import { TravelPlaceSearch } from "./travel-place-search";
import { usedBasis, type UsedBasisItem } from "./travel-basis-used";
import { BUSINESS_HUBS, type CandidateComparisonRow } from "./travel-compare";
import { TravelComparePanel } from "./travel-compare-panel";
import { MAX_CANDIDATES, tripKey, type SavedTrip } from "./travel-storage";

export type TravelTab = "route" | "compare" | "basis";

const TRAVEL_TABS: readonly TravelTab[] = ["route", "compare", "basis"];
const EMPTY_TRIPS: SavedTrip[] = [];
const EMPTY_CANDIDATE_ROWS: CandidateComparisonRow[] = [];

// 출처·인용·기준값 표는 화면 대신 저장소 문서에서 관리한다(VISION.md 화면 원칙).
const BASIS_DOC_URL = "https://github.com/Geuni620/3d-mapx/blob/main/docs/travel-time-model.md";


export interface YearResult {
  year: TravelYear;
  network: TravelNetwork;
  route: TravelRoute | null;
  choices: AccessComparison[];
}

function noRoutes(choices: AccessComparison[]) {
  return choices.length > 0 && choices.every(choice => choice.route === null);
}

function unavailableReason(choices: AccessComparison[], modeLabel: string, missingStation: boolean) {
  if (choices.some(choice => choice.route)) return `${modeLabel} 이용 불가 · 다른 수단을 선택하세요.`;
  return missingStation
    ? "경로 없음 · 선택한 역이 이 연도 계산망에 없습니다." : "경로 없음 · 이 연도에는 어느 수단으로도 연결되지 않습니다.";
}

const BREAKDOWN_TONES: Record<BreakdownKey, string> = {
  walkAccess: "walk",
  entry: "gate",
  wait: "wait",
  ride: "ride",
  transferWalk: "transfer",
  transferWait: "transfer-wait",
  exit: "gate",
  walkEgress: "walk",
};

const TRANSFER_RULE_LABELS: Record<TransferRule, string> = {
  csv: "서울교통공사 환승거리",
  "csv-reverse": "서울교통공사 환승거리(반대 방향 값)",
  "same-csv": "같은 역 계통 변경 · 서울교통공사 환승거리",
  same: "같은 역 계통 변경 · 보행 가정 0",
  future: "장래 환승 · 앱 추정",
  fallback: "환승 · 앱 추정(코레일 구간 등 거리 미확보)",
};

// 상태별로 묶어 소제목 하나로 상태를 알린다. 내부 분류 "가정값"은 경로 탭·엑스레이와 같은 말인 "앱 추정"으로 보인다.
const BASIS_GROUPS: { status: ParameterStatus; id: string; title: string }[] = [
  { status: "출처", id: "source", title: "공표 자료" },
  { status: "문헌 가정", id: "literature", title: "논문 가정" },
  { status: "가정값", id: "assumed", title: "앱 추정" },
];

function durationText(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (!minutes) return `${rest}초`;
  return rest ? `${minutes}분 ${rest}초` : `${minutes}분`;
}

function parameterValue({ value, unit }: TravelParameter) {
  if (unit === "초") return durationText(value);
  if (unit === "분") return `${value}분`;
  if (unit === "m") return value >= 1000 ? `${value / 1000}km` : `${value}m`;
  if (unit.startsWith("× ")) {
    const base = unit.slice(2);
    return value === 0.5 ? `${base}의 절반` : `${base}의 ${value}배`;
  }
  return `${value} ${unit}`;
}

function basisRow(item: UsedBasisItem, network: TravelNetwork) {
  switch (item.kind) {
    case "parameter":
      return { key: item.parameter.label, name: item.parameter.label, value: parameterValue(item.parameter), status: item.parameter.status };
    case "timetable":
      return { key: "timetable", name: `${item.services.map(service => network.services.get(service)!.label).join("·")} 운행`, value: "공표 시간표", status: "출처" as const };
    case "regional": {
      const line = network.regionalLines.find(entry => entry.id === item.line)!;
      const basis = network.regionalParameters.get(item.line)!;
      const value = basis.kind === "timetable" ? "공표 시간표" : basis.status === "출처" ? "공표 소요시간" : "일부 추정";
      return { key: item.line, name: `${line.name} 운행`, value, status: basis.status };
    }
  }
}

function AnimatedMinutes({ seconds }: { seconds: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(seconds);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const from = shown.current;
    const to = seconds;
    shown.current = to;
    if (from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      element.textContent = minutesText(to);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / 240);
      const eased = 1 - (1 - t) ** 3;
      element.textContent = String(Math.round((from + (to - from) * eased) / 60));
      if (t < 1) frame = requestAnimationFrame(tick);
      else element.textContent = minutesText(to);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [seconds]);
  return <span ref={ref}>{minutesText(seconds)}</span>;
}

function YearSegments({ year, onYear, results }: {
  year: TravelYear;
  onYear: (year: TravelYear) => void;
  results?: YearResult[];
}) {
  const baseline = results?.[0];
  return (
    <div className="travel-year-segments" role="radiogroup" aria-label="계산 연도">
      {TRAVEL_YEARS.map(value => {
        const result = results?.find(item => item.year === value);
        const improved = Boolean(
          value !== TRAVEL_YEARS[0] && result?.route && (
            !baseline?.route || Math.round(result.route.totalSeconds / 60) < Math.round(baseline.route.totalSeconds / 60)
          ),
        );
        return (
          <button key={value} type="button" role="radio" aria-checked={year === value} data-improved={improved ? "" : undefined} onClick={() => onYear(value)}>
            <span>{value}</span>
            {result && result.choices.length > 0 && <small>{result.route ? `${minutesText(result.route.totalSeconds)}분` : noRoutes(result.choices) ? "경로 없음" : "—"}</small>}
          </button>
        );
      })}
    </div>
  );
}

// 줄여 쓴 노선 목록은 화면에 한 줄로 두고, 전체 이름은 title과 스크린리더 문구로 준다.
function YearChangeLine({ change }: { change: YearChange }) {
  return (
    <span className="travel-delta">
      {change.lead}
      {change.value && <b>{change.value}</b>}
      {change.note && <span className="travel-delta-note" title={change.noteFull}>
        <span aria-hidden={change.noteFull ? true : undefined}>· {change.note}</span>
        {change.noteFull && <span className="sr-only">· {change.noteFull}</span>}
      </span>}
    </span>
  );
}

function assumedTransfer(rule: TransferRule) {
  return rule === "future" || rule === "fallback" || rule === "same";
}

function journeyModes(route: TravelRoute, network: TravelNetwork) {
  const labels = route.legs.flatMap(leg => {
    if (leg.kind === "transfer") return [];
    if (leg.kind === "ride") return [network.services.get(leg.service)!.label];
    if (leg.mode === "bus") return leg.bus.map(ride => `버스 ${ride.routeName}`);
    return [leg.mode === "car" && leg.role === "access" ? "환승주차" : ACCESS_MODE_LABELS[leg.mode]];
  });
  return labels.filter((label, i) => label !== labels[i - 1]).join(" → ");
}

function EstimateBadge() {
  return <span className="travel-badge" data-status="가정값">앱 추정</span>;
}

function BusRideDetails({ ride, minutes }: { ride: BusRide; minutes: (seconds: number) => string }) {
  const color = busColor(ride);
  return <div className="travel-bus-ride">
    <div className="travel-bus-heading">
      <span className="travel-bus-number" style={{ color: `light-dark(${color.light}, ${color.dark})` }}>{ride.routeName}</span>
      <span>{ride.region === "seoul" ? "서울" : "경기"} {ride.routeType}</span>
    </div>
    <b><span className="travel-stop-role">승차</span> {ride.board.name} → <span className="travel-stop-role">하차</span> {ride.alight.name}</b>
    <small>{ride.stopCount}개 정류장 · 대기 {minutes(ride.waitSeconds)}분 · 탑승 {minutes(ride.rideSeconds)}분
      {" · "}{ride.headwayMinutes === null ? "배차 정보 없음" : `배차 ${ride.headwayMinutes}분`}</small>
    <small>{ride.shape === "line" ? "도로 형상" : "정류장 연결 근사"}</small>
  </div>;
}

function LegList({
  route,
  network,
  start,
  end,
  selectedLegIndex = null,
  onSelectLeg,
  transitionKey,
}: {
  route: TravelRoute;
  network: TravelNetwork;
  start: string;
  end: string;
  selectedLegIndex?: number | null;
  onSelectLeg?: (index: number | null) => void;
  transitionKey?: string;
}) {
  const hasSelection = selectedLegIndex !== null && selectedLegIndex !== undefined
    && selectedLegIndex >= 0 && selectedLegIndex < route.legs.length;

  return (
    <div className="travel-legs-group">
      {hasSelection && onSelectLeg && (
        <div className="travel-leg-focus-bar" role="status">
          <span>선택 구간 지도 표시 중</span>
          <button type="button" className="travel-text-action" onClick={() => onSelectLeg(null)}>전체 경로 보기</button>
        </div>
      )}
      <ol key={transitionKey} className="travel-legs" aria-label="경로 구간">
        {route.legs.map((leg, index) => {
          const selected = selectedLegIndex === index;
          const toggle = () => onSelectLeg?.(selected ? null : index);
          const legState = {
            "data-selected": selected ? "" : undefined,
            "data-dimmed": hasSelection && !selected ? "" : undefined,
          };
          const focusHint = <span className="travel-leg-hint" aria-hidden="true">{selected ? "지도 표시 중" : "지도 보기"}</span>;

          if (leg.kind === "access") {
            const { mode } = leg;
            const station = leg.name.endsWith("역") ? leg.name : `${leg.name}역`;
            const color = leg.bus?.length ? busColor(leg.bus[0]) : ACCESS_COLORS[mode];
            // 세부 시간 합이 구간 시간과 같도록 나눈 분을 버스 요약 줄에도 그대로 쓴다.
            const minutes = partMinutes(leg.parts.map(part => part.seconds));
            const partText = (seconds: number) => {
              const i = leg.parts.findIndex(part => part.seconds === seconds);
              return minutesText(seconds, i < 0 ? undefined : minutes[i]);
            };
            return <li key={index} className="travel-leg" data-mode={mode} {...legState} style={{ "--leg-color": `light-dark(${color.light}, ${color.dark})` } as CSSProperties}>
              <button type="button" className="travel-leg-trigger" aria-pressed={selected} onClick={toggle}>
                <span className="travel-leg-chip"><TravelModeIcon mode={mode} />
                  {ACCESS_MODE_LABELS[mode]} <EstimateBadge /></span>
                <span className="travel-leg-time">{minutesText(leg.seconds)}분</span>
                <div>
                  {mode === "bus" ? leg.bus.map((ride, i) => <BusRideDetails key={i} ride={ride} minutes={partText} />) :
                    leg.role === "transfer" ? <b>{(leg.fromName?.endsWith("역") ? leg.fromName : `${leg.fromName ?? ""}역`)} → {station} · 도보 환승</b> :
                    <b>{leg.role === "access" ? `${start} → ${station}` : leg.role === "egress" ? `${station} → ${end}` : `${start} → ${end}`}
                      {mode === "car" && leg.role === "access" && " · 환승주차"}</b>}
                  <div className="travel-leg-foot">
                    <small>{leg.streetMeters === undefined ? "예상 이동거리" : "도로망 기준 거리"} {leg.meters < 1000 ? `${Math.round(leg.meters)}m` : `${(leg.meters / 1000).toFixed(1)}km`}</small>
                    {focusHint}
                  </div>
                </div>
              </button>
              {leg.parts.length > 0 && <details className="travel-leg-parts">
                <summary>세부 시간</summary>
                <ul>{leg.parts.map((part, i) => <li key={i}><span>{part.label}</span><span>{minutesText(part.seconds, minutes[i])}분</span></li>)}</ul>
              </details>}
            </li>;
          }
          if (leg.kind === "transfer") return (
            <li key={index} className="travel-leg" data-kind="transfer" {...legState}>
              <button type="button" className="travel-leg-trigger" aria-pressed={selected} onClick={toggle}>
                <span className="travel-leg-chip"><TravelModeIcon mode="transfer" />환승 {assumedTransfer(leg.rule) && <EstimateBadge />}</span>
                <span className="travel-leg-time">{minutesText(leg.seconds)}분</span>
                <div>
                  {!assumedTransfer(leg.rule) ? (
                    <>
                      <b>{leg.at} 환승</b>
                      <div className="travel-leg-foot">
                        <small>{TRANSFER_RULE_LABELS[leg.rule]}</small>
                        {focusHint}
                      </div>
                    </>
                  ) : (
                    <div className="travel-leg-foot travel-leg-foot-inline">
                      <b>{leg.at} 환승</b>
                      {focusHint}
                    </div>
                  )}
                </div>
              </button>
            </li>
          );
          const service = network.services.get(leg.service)!;
          const prevLeg = index > 0 ? route.legs[index - 1] : null;
          const nextLeg = index + 1 < route.legs.length ? route.legs[index + 1] : null;
          const prevSameService = prevLeg?.kind === "ride" && prevLeg.service === leg.service ? prevLeg : null;
          const nextSameService = nextLeg?.kind === "ride" && nextLeg.service === leg.service ? nextLeg : null;
          const showLocal = !leg.express && Boolean(prevSameService?.express || nextSameService?.express);
          const expressTransferNote = prevSameService && Boolean(prevSameService.express) !== Boolean(leg.express)
            ? (prevSameService.express ? "급행→일반 갈아타기" : "일반→급행 갈아타기")
            : null;
          return (
            <li key={index} className="travel-leg" data-kind="ride" {...legState} style={{ "--leg-color": service.color } as CSSProperties}>
              <button type="button" className="travel-leg-trigger" aria-pressed={selected} onClick={toggle}>
                <span className="travel-leg-chip"><TravelModeIcon mode="rail" /><span className="sr-only">지하철 </span>{service.label}
                  {leg.express && <span className="travel-service-kind" data-express="">급행</span>}
                  {showLocal && <span className="travel-service-kind">일반</span>}
                  {(leg.assumedRide || leg.assumedWait) && <EstimateBadge />}</span>
                <span className="travel-leg-time">탑승 {minutesText(leg.seconds)}분</span>
                <div>
                  <b>{platformName(network, leg.fromPlatform)} 승차 → {platformName(network, leg.toPlatform)} 하차</b>
                  <div className="travel-leg-foot">
                    <small>
                      {leg.stops}개 역 이동 · 대기 {minutesText(leg.waitSeconds)}분
                      {expressTransferNote && ` · ${expressTransferNote}`}
                      {service.future && " · 장래선"}
                      {leg.approxMeters > 0 && ` · 개략선형 ${(leg.approxMeters / 1000).toFixed(1)}km`}
                    </small>
                    {focusHint}
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function BreakdownDetails({ route }: { route: TravelRoute }) {
  const keys = BREAKDOWN_KEYS.filter(key => route.breakdown[key] > 0);
  // 범례 합이 위의 대표 소요시간과 같도록 분을 함께 나눈다.
  const minutes = partMinutes(keys.map(key => route.breakdown[key]));
  const text = (i: number) => minutesText(route.breakdown[keys[i]], minutes[i]);
  return (
    <details className="travel-breakdown">
      <summary>시간 구성</summary>
      <div className="travel-bar" role="img" aria-label={keys.map((key, i) => `${BREAKDOWN_LABELS[key]} ${text(i)}분`).join(", ")}>
        {keys.map((key, i) => (
          <span key={key} data-tone={BREAKDOWN_TONES[key]} style={{ flexGrow: route.breakdown[key] }} title={`${BREAKDOWN_LABELS[key]} ${text(i)}분`} />
        ))}
      </div>
      <ul className="travel-bar-legend">
        {keys.map((key, i) => (
          <li key={key} data-tone={BREAKDOWN_TONES[key]}>
            <span aria-hidden="true" />{BREAKDOWN_LABELS[key]}<b>{text(i)}</b>
          </li>
        ))}
      </ul>
    </details>
  );
}

function useLocateOrigin(picking: "origin" | "destination" | null, onChoose?: (endpoint: TravelEndpoint) => void) {
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    requestIdRef.current += 1;
    setLocating(false);
    setNotice(null);
  }, [picking]);

  function locate() {
    if (!onChoose) return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setNotice("이 브라우저에서는 위치 기능을 지원하지 않습니다.");
      return;
    }
    const requestId = ++requestIdRef.current;
    setLocating(true);
    setNotice(null);
    navigator.geolocation.getCurrentPosition(
      position => {
        if (!mountedRef.current || requestIdRef.current !== requestId) return;
        setLocating(false);
        const { longitude, latitude } = position.coords;
        if (!isInCapitalArea(longitude, latitude)) {
          setNotice("수도권 범위 밖의 위치입니다. 지도에서 역이나 지점을 선택해 주세요.");
          return;
        }
        onChoose({ kind: "point", coordinate: [longitude, latitude], label: "현재 위치" });
      },
      error => {
        if (!mountedRef.current || requestIdRef.current !== requestId) return;
        setLocating(false);
        if (error.code === error.PERMISSION_DENIED) {
          setNotice("위치 권한을 허용하면 현재 위치에서 바로 출발할 수 있습니다.");
        } else if (error.code === error.TIMEOUT) {
          setNotice("위치 확인 시간이 초과되었습니다. 다시 시도해 주세요.");
        } else {
          setNotice("현재 위치를 확인할 수 없습니다.");
        }
      },
      { enableHighAccuracy: false, timeout: 8_000, maximumAge: 60_000 },
    );
  }

  return { locating, notice, locate };
}

/**
 * 출발·도착을 고르는 동안의 입력 묶음. 지금 고르는 쪽의 줄이 그대로 검색창이 되고,
 * 현재 위치·주요 업무지구 같은 지름길은 그 줄 안이나 바로 아래에 붙여 따로 떠 있는 버튼을 두지 않는다.
 */
function RouteComposer({ picking, origin, destination, labelNetwork, onChoose, onSwap, onReset }: {
  picking: "origin" | "destination" | null;
  origin: TravelEndpoint | null;
  destination: TravelEndpoint | null;
  labelNetwork: TravelNetwork;
  onChoose?: (endpoint: TravelEndpoint) => void;
  onSwap: () => void;
  onReset: () => void;
}) {
  const { locating, notice, locate } = useLocateOrigin(picking, onChoose);
  const searching = onChoose ? picking : null;
  const originLabel = endpointLabel(origin, labelNetwork);
  const destinationLabel = endpointLabel(destination, labelNetwork);
  const hint = searching === "origin" ? "또는 지도에서 출발지를 누르세요" : searching === "destination" ? "또는 지도에서 도착지를 누르세요" : null;

  const locateButton = (
    <button type="button" className="travel-quick-locate" disabled={locating} aria-busy={locating}
      aria-label="현재 위치로 출발" title="현재 위치로 출발" onClick={locate}>
      <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
        <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
      </svg>
      <span>{locating ? "확인 중…" : "현재 위치"}</span>
    </button>
  );

  return (
    <div className="travel-od" data-picking={picking ?? undefined}>
      <div className="travel-od-row" data-role="origin">
        <span className="travel-od-marker" aria-hidden="true" />
        {searching === "origin" && onChoose
          ? <TravelPlaceSearch key="origin" network={labelNetwork} role="출발지" choose={onChoose} trailing={locateButton} />
          : <b data-empty={originLabel ? undefined : ""}>{originLabel ?? "지도에서 출발지를 누르세요"}</b>}
      </div>
      <div className="travel-od-row" data-role="destination">
        <span className="travel-od-marker" aria-hidden="true" />
        {searching === "destination" && onChoose
          ? <TravelPlaceSearch key="destination" network={labelNetwork} role="도착지" choose={onChoose} />
          : <b data-empty={destinationLabel ? undefined : ""}>{destinationLabel ?? (origin ? "도착지를 누르세요" : "도착")}</b>}
      </div>
      <button type="button" className="travel-od-swap" onClick={onSwap} disabled={!origin || !destination}
        aria-label="출발·도착 바꾸기" title="출발·도착 바꾸기">⇅</button>
      {searching === "destination" && onChoose && (
        <div className="travel-quick-picks">
          <span className="travel-quick-label">주요 업무지구</span>
          <div className="travel-quick-hubs" role="group" aria-label="주요 업무지구">
            {BUSINESS_HUBS.map(hub => (
              <button key={hub.id} type="button" disabled={origin?.kind === "station" && origin.complex === hub.id}
                onClick={() => onChoose({ kind: "station", complex: hub.id })}>
                {hub.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="travel-od-foot">
        {notice ? <p className="travel-quick-status" role="status">{notice}</p> : <small>{hint}</small>}
        <button type="button" className="travel-ghost" onClick={onReset} disabled={!origin}>다시 선택</button>
      </div>
    </div>
  );
}

/** 예시·최근 구간 묶음. 구간을 아직 고르지 않았을 때만 펼쳐 두고, 경로를 보는 동안에는 소제목 한 줄로 접는다. */
function ShortcutSection({ id, title, defaultOpen, action, children }: {
  id: string;
  title: string;
  defaultOpen: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="travel-shelf" data-open={open ? "" : undefined}>
      <div className="travel-shelf-head">
        <button type="button" className="travel-shelf-toggle" aria-expanded={open} aria-controls={`travel-shelf-${id}`} onClick={() => setOpen(!open)}>
          <span>{title}</span>
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="m3 4.5 3 3 3-3" />
          </svg>
        </button>
        {action}
      </div>
      <div id={`travel-shelf-${id}`} hidden={!open}>{children}</div>
    </section>
  );
}

export function TravelTimePanel({
  results, year, onYear, playing, onPlay, band, onBand, origin, destination, onPreset, onSwap, onReset, onClose, picking,
  showReference, onShowReference, mode, onMode, busStatus, onRetryBus, onChoose, streetStatus,
  selectedLegIndex = null, onSelectLeg,
  tab = "route", onTabChange, recents = EMPTY_TRIPS, onSelectTrip, onClearRecents,
  candidates = EMPTY_TRIPS, candidateRows = EMPTY_CANDIDATE_ROWS, isCurrentSaved = false, onToggleSaveCurrent,
  onAddCandidate, onRemoveCandidate, onLoadComparePreset, onClearCandidates,
}: {
  playing?: boolean;
  onChoose?: (endpoint:TravelEndpoint)=>void;
  streetStatus?: string;
  selectedLegIndex?: number | null;
  onSelectLeg?: (index: number | null) => void;
  onPlay?: () => void;
  busStatus: "loading" | "ready" | "error";
  onRetryBus: () => void;
  mode: ComparisonMode;
  onMode: (mode: ComparisonMode) => void;
  showReference: boolean;
  onShowReference: (show: boolean) => void;
  results: YearResult[];
  year: TravelYear;
  onYear: (year: TravelYear) => void;
  band: TimeBand;
  onBand: (band: TimeBand) => void;
  origin: TravelEndpoint | null;
  destination: TravelEndpoint | null;
  onPreset: (origin: string, destination: string) => void;
  onSwap: () => void;
  onReset: () => void;
  onClose: () => void;
  picking: "origin" | "destination" | null;
  tab?: TravelTab;
  onTabChange?: (tab: TravelTab) => void;
  recents?: SavedTrip[];
  onSelectTrip?: (trip: SavedTrip) => void;
  onClearRecents?: () => void;
  candidates?: SavedTrip[];
  candidateRows?: CandidateComparisonRow[];
  isCurrentSaved?: boolean;
  onToggleSaveCurrent?: () => void;
  onAddCandidate?: (origin: TravelEndpoint, destination: TravelEndpoint) => void;
  onRemoveCandidate?: (id: string) => void;
  onLoadComparePreset?: (presetId: string) => void;
  onClearCandidates?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [localTab, setLocalTab] = useState<TravelTab>(tab);
  const activeTab = onTabChange ? tab : localTab;
  const setTab = onTabChange ?? setLocalTab;
  const current = results.find(item => item.year === year)!;
  const baseline = results[0];
  const labelNetwork = results.at(-1)!.network;
  const { route, network } = current;
  const total = route?.totalSeconds ?? 0;
  const stationPair = origin?.kind === "station" && destination?.kind === "station";
  const modeLabel = comparisonLabel(mode, stationPair);
  const missingStation = [origin, destination].some(endpoint => endpoint && routeFailure(endpoint, network));
  const activeTripId = origin && destination ? tripKey(origin, destination) : null;
  const idle = !origin && !destination;
  const transitionKey = `${year}-${mode}`;

  return (
    <section className="travel-panel" data-expanded={expanded ? "" : undefined} aria-label="연도별 소요시간 예측">
      <header className="travel-panel-header">
        <div className="travel-panel-title">
          <h2>소요시간 예측</h2>
          <label className="travel-band">
            <span className="sr-only">출발 시간대</span>
            <select value={band.id} onChange={event => onBand(TIME_BANDS.find(item => item.id === event.target.value)!)}>
              {TIME_BANDS.map(item => <option key={item.id} value={item.id}>{item.label} 출발</option>)}
            </select>
          </label>
        </div>
        <button type="button" className="travel-icon-button travel-expand" aria-expanded={expanded}
          aria-label={expanded ? "패널 접기" : origin && destination ? "경로 상세 펼치기" : "예시 구간 펼치기"} onClick={() => setExpanded(!expanded)}>
          <span>{expanded ? "접기" : origin && destination ? "경로 상세" : "예시 구간"}</span>
          <span aria-hidden="true">{expanded ? "▾" : "▴"}</span>
        </button>
        <button type="button" className="travel-icon-button" aria-label="소요시간 모드 닫기" onClick={onClose}>×</button>
      </header>

      <div className="travel-summary">
        {origin && destination ? <div className="travel-journey">
          <h3><span>{endpointLabel(origin, labelNetwork)}</span><span aria-hidden="true">→</span><span>{endpointLabel(destination, labelNetwork)}</span></h3>
          <div className="travel-journey-actions">
            <button type="button" className="travel-ghost travel-journey-swap" onClick={onSwap} aria-label="출발·도착 바꾸기" title="출발·도착 바꾸기">⇄</button>
            {onToggleSaveCurrent && (
              <button
                type="button"
                className="travel-save-toggle"
                aria-pressed={isCurrentSaved}
                disabled={!isCurrentSaved && candidates.length >= MAX_CANDIDATES}
                title={!isCurrentSaved && candidates.length >= MAX_CANDIDATES ? `최대 ${MAX_CANDIDATES}개까지 비교할 수 있습니다` : undefined}
                onClick={onToggleSaveCurrent}
              >
                {isCurrentSaved ? "비교함 ✓" : "비교 담기"}
              </button>
            )}
            <button type="button" className="travel-ghost" onClick={onReset}>다시 선택</button>
          </div>
        </div> : <RouteComposer picking={picking} origin={origin} destination={destination} labelNetwork={labelNetwork}
          onChoose={onChoose} onSwap={onSwap} onReset={onReset} />}
        {route ? (
          <div className="travel-total" aria-live="polite">
            <strong><AnimatedMinutes seconds={total} /><span>분</span></strong>
            <div key={transitionKey} className="travel-total-detail">
              <b>{year}년 예상 · {modeLabel}</b>
              <small>{journeyModes(route, network)}</small>
              <YearChangeLine change={yearChange(current, baseline, mode)} />
            </div>
          </div>
        ) : origin && destination && busStatus !== "loading" && !(mode === "bus" && busStatus === "error") ? (
          <p className="travel-empty" role="status">{unavailableReason(current.choices, modeLabel, missingStation)}</p>
        ) : null}
        {busStatus === "loading" && <p className="travel-bus-status" role="status">서울·경기 버스 노선을 불러오는 중입니다.</p>}
        {busStatus === "error" && <p className="travel-bus-status" role="status">버스 노선을 불러오지 못해 다른 수단만 비교합니다. <button onClick={onRetryBus}>다시 불러오기</button></p>}
        <div className="travel-timeline">
          {onPlay && <button type="button" className="travel-play" aria-pressed={playing} onClick={onPlay}
            aria-label={playing ? "연도 흐름 중지" : "연도 흐름 재생"} title={playing ? "연도 흐름 중지" : "연도 흐름 재생"}>
            <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" fill="currentColor">
              {playing ? <rect x="2.5" y="2.5" width="7" height="7" rx="1.2" /> : <path d="M3.5 1.9v8.2a.6.6 0 0 0 .9.5l6.4-4.1a.6.6 0 0 0 0-1L4.4 1.4a.6.6 0 0 0-.9.5Z" />}
            </svg>
          </button>}
          <YearSegments year={year} onYear={onYear} results={results} />
        </div>
      </div>

      <div className="travel-tabs" role="tablist" aria-label="소요시간 상세">
        {TRAVEL_TABS.map((id, index) => (
          <button key={id} id={`travel-tab-${id}`} type="button" role="tab" tabIndex={id === activeTab ? 0 : -1}
            aria-selected={id === activeTab} aria-controls={`travel-view-${id}`} onClick={() => setTab(id)}
            onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? TRAVEL_TABS[0]
                : event.key === "End" ? TRAVEL_TABS[TRAVEL_TABS.length - 1]
                : event.key === "ArrowLeft" ? TRAVEL_TABS[(index + TRAVEL_TABS.length - 1) % TRAVEL_TABS.length]
                : TRAVEL_TABS[(index + 1) % TRAVEL_TABS.length];
              setTab(next);
              document.getElementById(`travel-tab-${next}`)?.focus();
            }}>
            {id === "route" ? "경로" : id === "basis" ? "계산 근거" : (
              <>후보 비교{candidates.length > 0 && <span className="travel-tab-count">{candidates.length}</span>}</>
            )}
          </button>
        ))}
      </div>
      <div className="travel-panel-body" id="travel-view-route" role="tabpanel" aria-labelledby="travel-tab-route" hidden={activeTab !== "route"}>
        {route && <>
          <LegList
            route={route}
            network={network}
            start={endpointLabel(origin,labelNetwork) ?? "출발지"}
            end={endpointLabel(destination,labelNetwork) ?? "도착지"}
            selectedLegIndex={selectedLegIndex}
            onSelectLeg={onSelectLeg}
            transitionKey={transitionKey}
          />
          {streetStatus && <p className="travel-bus-status" role="status">{streetStatus}</p>}
        </>}
        {current.choices.length > 0 && <TravelModeComparison choices={current.choices} mode={mode} stationPair={stationPair} onMode={onMode} />}
        {route && <BreakdownDetails route={route} />}
        <ShortcutSection key={`examples-${idle}`} id="examples" title="예시 구간" defaultOpen={idle}>
          <div className="travel-presets" aria-label="예시 구간">
            {TRAVEL_PRESETS.map(preset => (
              <button key={preset.id} type="button"
                aria-pressed={origin?.kind === "station" && destination?.kind === "station" && origin.complex === preset.origin && destination.complex === preset.destination}
                onClick={() => onPreset(preset.origin, preset.destination)}>{preset.label}</button>
            ))}
          </div>
        </ShortcutSection>
        {recents.length > 0 && onSelectTrip && (
          <ShortcutSection key={`recents-${idle}`} id="recents" title="최근 확인한 구간" defaultOpen={idle}
            action={onClearRecents && <button type="button" className="travel-text-action" onClick={onClearRecents}>기록 지우기</button>}>
            <ul className="travel-recent-list" aria-label="최근 확인한 구간">
              {recents.map(item => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={activeTripId === item.id}
                    onClick={() => onSelectTrip(item)}
                  >
                    <span>{item.originLabel} → {item.destinationLabel}</span>
                    <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m4.5 3 3 3-3 3" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          </ShortcutSection>
        )}
      </div>
      <div className="travel-panel-body" id="travel-view-compare" role="tabpanel" aria-labelledby="travel-tab-compare" hidden={activeTab !== "compare"}>
        {activeTab === "compare" && onSelectTrip && onAddCandidate && onToggleSaveCurrent && onRemoveCandidate && onLoadComparePreset && onClearCandidates && (
          <TravelComparePanel
            candidates={candidates}
            rows={candidateRows}
            year={year}
            labelNetwork={labelNetwork}
            origin={origin}
            destination={destination}
            busLoading={busStatus === "loading"}
            activeTripId={activeTripId}
            onSelectCandidate={onSelectTrip}
            onAddCandidate={onAddCandidate}
            onAddCurrent={onToggleSaveCurrent}
            onRemoveCandidate={onRemoveCandidate}
            onLoadPreset={onLoadComparePreset}
            onClearCandidates={onClearCandidates}
          />
        )}
      </div>
      <div className="travel-panel-body travel-basis" id="travel-view-basis" role="tabpanel" aria-labelledby="travel-tab-basis" hidden={activeTab !== "basis"}>
        {activeTab === "basis" && <TravelBasis network={network} route={route}
          showReference={showReference} onShowReference={onShowReference} />}
      </div>
    </section>
  );
}

function TravelBasis({ network, route, showReference, onShowReference }: {
  network: TravelNetwork;
  route: TravelRoute | null;
  showReference: boolean;
  onShowReference: (show: boolean) => void;
}) {
  const rows = usedBasis(route, network).map(item => basisRow(item, network));
  // 서울 노선정보조회 형상은 공공누리 제1유형이라 이 형상을 그린 경로에는 출처를 화면에 남긴다.
  const busShape = route?.legs.some(leg => leg.kind === "access" && leg.bus?.some(ride => ride.shape === "line"));

  return <>
    {rows.length > 0 && <section className="travel-used" aria-label="이 경로가 쓴 값">
      {BASIS_GROUPS.map(({ status, id, title }) => {
        const group = rows.filter(row => row.status === status);
        return group.length > 0 && (
          <div key={status} className="travel-basis-group" data-status={status}>
            <h4 id={`travel-basis-${id}`}>{title}</h4>
            <ul className="travel-basis-list" aria-labelledby={`travel-basis-${id}`}>
              {group.map(row => <li key={row.key}><span title={row.name}>{row.name}</span><b>{row.value}</b></li>)}
            </ul>
          </div>
        );
      })}
    </section>}
    <IncludedLines network={network} route={route} />
    <label className="travel-reference-toggle">
      <input type="checkbox" checked={showReference} onChange={event => onShowReference(event.target.checked)} />
      착공 전 노선도 지도에 표시
    </label>
    {busShape && <p className="travel-credit">버스 도로 형상: 서울특별시_노선정보조회(공공누리 제1유형) · 경기도_기반정보 관리</p>}
    <a className="travel-basis-doc" href={BASIS_DOC_URL} target="_blank" rel="noreferrer">계산 방법과 출처<span className="sr-only"> (새 탭)</span></a>
  </>;
}

/**
 * 연도마다 달라지는 것은 장래선뿐이라 2026년 이후 더해진 노선을 개통 목표 연도별로 먼저 두고,
 * 지금 운행 중인 노선은 한 줄로 줄인다. 계산에 넣지 않는 노선은 맨 아래에 따로 둔다.
 */
function IncludedLines({ network, route }: { network: TravelNetwork; route: TravelRoute | null }) {
  const open = FUTURE_LINES.lines.filter(line => isLineOpen(line, network.year));
  const used = futureServicesUsed(route, network);
  const byYear = new Map<number | null, FutureLine[]>();
  for (const line of open.filter(candidate => candidate.routing.enabled)) {
    const key = line.opening.year ?? line.opening.reportedYear ?? null;
    byYear.set(key, [...byYear.get(key) ?? [], line]);
  }
  const unrouted = open.filter(line => !line.routing.enabled);

  return (
    <details className="travel-included">
      <summary>{network.year}년 반영 노선</summary>
      <dl>
        {[...byYear].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity)).map(([opening, lines]) => {
          // 같은 해 노선이 모두 지연 위험이면 한 번만 적는다.
          const shared = lines.every(line => line.delayRisk);
          return (
            <div key={opening ?? "unknown"}>
              <dt>
                {opening ?? "미정"}
                {shared && <small className="travel-delay-risk" title={lines.map(line => `${line.shortName}: ${line.delayRisk!.note}`).join("\n")}> 지연 위험</small>}
              </dt>
              <dd><LineNames lines={lines} used={used} risk={!shared} /></dd>
            </div>
          );
        })}
        <div>
          <dt>운행 중</dt>
          <dd>1~8호선 외 {network.regionalLines.length}개 노선</dd>
        </div>
        {unrouted.length > 0 && <div data-unrouted="">
          <dt>계산 제외</dt>
          <dd><LineNames lines={unrouted} used={used} risk /></dd>
        </div>}
      </dl>
    </details>
  );
}

function LineNames({ lines, used, risk }: { lines: FutureLine[]; used: string[]; risk: boolean }) {
  // 이름 사이 공백은 span 밖에 두어야 줄바꿈된다.
  return lines.map((line, i) => (
    <Fragment key={line.id}>
      <span className="travel-line-name" style={{ "--leg-color": line.color } as CSSProperties}
        data-used={used.includes(line.id) ? "" : undefined}
        title={line.routing.enabled ? describeOpening(line).label : `${describeOpening(line).label} · ${line.routing.reason}`}>
        {line.shortName}
        {risk && line.delayRisk && <small className="travel-delay-risk" title={line.delayRisk.note}> 지연 위험</small>}
      </span>
      {i < lines.length - 1 && " "}
    </Fragment>
  ));
}
