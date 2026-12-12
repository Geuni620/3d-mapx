import { useEffect, useRef, useState, type CSSProperties } from "react";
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

// 내부 분류 "가정값"(출처 미확인, 앱이 정한 값)은 경로 탭·엑스레이와 같은 말인 "앱 추정"으로 보인다.
function statusText(status: string) {
  return status === "가정값" ? "앱 추정" : status;
}

function limitNote(network: TravelNetwork) {
  const byKind = (status: string) => network.regionalLines
    .filter(line => network.regionalParameters.get(line.id)?.status === status)
    .map(line => line.shortName);
  const assumed = byKind("가정값");
  return [
    `기준망은 1~8호선과 수도권 광역·도시철도 ${network.regionalLines.length}개 노선입니다. GTX-A·에버라인을 뺀 노선은 공표 시간표로 역간 시간과 배차를 계산합니다.`,
    assumed.length ? `${assumed.join("·")}은 시간표가 없어 일부 값이 앱 추정입니다.` : "",
    "광역철도끼리 실측 거리가 없는 환승은 150초(앱 추정)를 사용합니다.",
  ].filter(Boolean).join(" ");
}

// 계산 근거의 한 행은 이름·값·상태 한 줄이다. 긴 이름은 말줄임하고 전체는 title로 준다.
function BasisRow({ name, value, status, color }: { name: string; value: string; status: ParameterStatus; color?: string }) {
  return (
    <li style={color ? { "--leg-color": color } as CSSProperties : undefined}>
      {color && <span className="travel-line-dot" aria-hidden="true" />}
      <span className="travel-basis-name" title={name}>{name}</span>
      <b>{value}</b>
      <StatusBadge status={status} />
    </li>
  );
}

function parameterValue(parameter: TravelParameter) {
  return `${parameter.value}${parameter.unit === "초" || parameter.unit === "분" ? "" : " "}${parameter.unit}`;
}

function UsedRow({ item, network }: { item: UsedBasisItem; network: TravelNetwork }) {
  switch (item.kind) {
    case "parameter":
      return <BasisRow name={item.parameter.label} value={parameterValue(item.parameter)} status={item.parameter.status} />;
    case "timetable":
      return <BasisRow name={`${item.services.map(service => network.services.get(service)!.label).join("·")} 탑승 시간·배차`}
        value="공표 시간표" status="출처" />;
    case "regional": {
      const line = network.regionalLines.find(entry => entry.id === item.line)!;
      const basis = network.regionalParameters.get(item.line)!;
      return <BasisRow name={line.name} value={basis.kind === "timetable" ? "공표 시간표" : "구간 소요시간"}
        status={basis.status} color={line.color} />;
    }
  }
}

function StatusBadge({ status }: { status: ParameterStatus }) {
  return <span className="travel-badge" data-status={status}>{statusText(status)}</span>;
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
  return (
    <div className="travel-year-segments" role="radiogroup" aria-label="계산 연도">
      {TRAVEL_YEARS.map(value => {
        const result = results?.find(item => item.year === value);
        return (
          <button key={value} type="button" role="radio" aria-checked={year === value} onClick={() => onYear(value)}>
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

function LegList({ route, network, start, end }: { route: TravelRoute; network: TravelNetwork; start:string; end:string }) {
  return (
    <ol className="travel-legs" aria-label="경로 구간">
      {route.legs.map((leg, index) => {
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
          return <li key={index} className="travel-leg" data-mode={mode} style={{ "--leg-color": `light-dark(${color.light}, ${color.dark})` } as CSSProperties}>
            <span className="travel-leg-chip"><TravelModeIcon mode={mode} />
              {ACCESS_MODE_LABELS[mode]} <EstimateBadge /></span>
            <div>
              {mode === "bus" ? leg.bus.map((ride, i) => <BusRideDetails key={i} ride={ride} minutes={partText} />) :
                <b>{leg.role === "access" ? `${start} → ${station}` : leg.role === "egress" ? `${station} → ${end}` : `${start} → ${end}`}
                  {mode === "car" && leg.role === "access" && " · 환승주차"}</b>}
              <small>{leg.streetMeters === undefined ? "예상 이동거리" : "도로망 기준 거리"} {leg.meters < 1000 ? `${Math.round(leg.meters)}m` : `${(leg.meters / 1000).toFixed(1)}km`}</small>
              {leg.parts.length > 0 && <details className="travel-leg-parts">
                <summary>세부 시간</summary>
                <ul>{leg.parts.map((part, i) => <li key={i}><span>{part.label}</span><span>{minutesText(part.seconds, minutes[i])}분</span></li>)}</ul>
              </details>}
            </div>
            <span className="travel-leg-time">{minutesText(leg.seconds)}분</span>
          </li>;
        }
        if (leg.kind === "transfer") return (
          <li key={index} className="travel-leg" data-kind="transfer">
            <span className="travel-leg-chip"><TravelModeIcon mode="transfer" />환승 {assumedTransfer(leg.rule) && <EstimateBadge />}</span>
            <div>
              <b>{leg.at} 환승</b>
              {!assumedTransfer(leg.rule) && <small>{TRANSFER_RULE_LABELS[leg.rule]}</small>}
            </div>
            <span className="travel-leg-time">{minutesText(leg.seconds)}분</span>
          </li>
        );
        const service = network.services.get(leg.service)!;
        return (
          <li key={index} className="travel-leg" data-kind="ride" style={{ "--leg-color": service.color } as CSSProperties}>
            <span className="travel-leg-chip"><TravelModeIcon mode="rail" /><span className="sr-only">지하철 </span>{service.label}
              {(leg.assumedRide || leg.assumedWait) && <EstimateBadge />}</span>
            <div>
              <b>{platformName(network, leg.fromPlatform)} 승차 → {platformName(network, leg.toPlatform)} 하차</b>
              <small>
                {leg.stops}개 역 이동 · 대기 {minutesText(leg.waitSeconds)}분
                {service.future && " · 장래선"}
                {leg.approxMeters > 0 && ` · 개략선형 ${(leg.approxMeters / 1000).toFixed(1)}km`}
              </small>
            </div>
            <span className="travel-leg-time">탑승 {minutesText(leg.seconds)}분</span>
          </li>
        );
      })}
    </ol>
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

function DelayRiskBadge({ risk }: { risk: FutureLine["delayRisk"] }) {
  return risk && <span className="travel-badge travel-delay-risk" title={risk.note}>{risk.label}</span>;
}

export function TravelTimePanel({
  results, year, onYear, playing, onPlay, band, onBand, origin, destination, onPreset, onSwap, onReset, onClose, picking,
  showReference, onShowReference, mode, onMode, busStatus, onRetryBus, onChoose, streetStatus,
}: {
  playing?: boolean;
  onChoose?: (endpoint:TravelEndpoint)=>void;
  streetStatus?: string;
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
}) {
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<"route" | "basis">("route");
  const current = results.find(item => item.year === year)!;
  const baseline = results[0];
  const labelNetwork = results.at(-1)!.network;
  const { route, network } = current;
  const total = route?.totalSeconds ?? 0;
  const stationPair = origin?.kind === "station" && destination?.kind === "station";
  const modeLabel = comparisonLabel(mode, stationPair);
  const missingStation = [origin, destination].some(endpoint => endpoint && routeFailure(endpoint, network));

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
        {onChoose && picking && <TravelPlaceSearch key={picking} network={labelNetwork} role={picking==="origin" ? "출발지" : "도착지"} choose={onChoose}/>}
        {origin && destination ? <div className="travel-journey">
          <h3><span>{endpointLabel(origin, labelNetwork)}</span><span aria-hidden="true">→</span><span>{endpointLabel(destination, labelNetwork)}</span></h3>
          <div>
            <button type="button" onClick={onSwap} aria-label="출발·도착 바꾸기">⇄</button>
            <button type="button" onClick={onReset}>다시 선택</button>
          </div>
        </div> : <div className="travel-od" data-picking={picking ?? undefined}>
          <p data-role="origin"><span aria-hidden="true" />
            <b>{endpointLabel(origin, labelNetwork) ?? "지도에서 출발지를 누르세요"}</b></p>
          <p data-role="destination"><span aria-hidden="true" />
            <b>{endpointLabel(destination, labelNetwork) ?? (origin ? "도착지를 누르세요" : "도착")}</b></p>
          <div className="travel-od-actions">
            <button type="button" onClick={onSwap} disabled={!origin || !destination} aria-label="출발·도착 바꾸기">⇅</button>
            <button type="button" onClick={onReset} disabled={!origin}>다시 선택</button>
          </div>
        </div>}
        {route ? (
          <div className="travel-total" aria-live="polite">
            <strong><AnimatedMinutes seconds={total} /><span>분</span></strong>

            <div>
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
        {onPlay && <button type="button" className="travel-play" aria-pressed={playing} onClick={onPlay}>
          <span aria-hidden="true">{playing ? "■" : "▶"}</span> {playing ? "연도 흐름 중지" : "연도 흐름 재생"}</button>}
        <YearSegments year={year} onYear={onYear} results={results} />
      </div>

      <div className="travel-tabs" role="tablist" aria-label="소요시간 상세">
        {(["route", "basis"] as const).map(id => (
          <button key={id} id={`travel-tab-${id}`} type="button" role="tab" tabIndex={id === tab ? 0 : -1}
            aria-selected={id === tab} aria-controls={`travel-view-${id}`} onClick={() => setTab(id)}
            onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? "route" : event.key === "End" ? "basis" : id === "route" ? "basis" : "route";
              setTab(next);
              document.getElementById(`travel-tab-${next}`)?.focus();
            }}>
            {id === "route" ? "경로" : "계산 근거"}
          </button>
        ))}
      </div>
      <div className="travel-panel-body" id="travel-view-route" role="tabpanel" aria-labelledby="travel-tab-route" hidden={tab !== "route"}>
        {route && <>
          <LegList route={route} network={network} start={endpointLabel(origin,labelNetwork) ?? "출발지"} end={endpointLabel(destination,labelNetwork) ?? "도착지"} />
          {streetStatus && <p className="travel-bus-status" role="status">{streetStatus}</p>}
        </>}
        {current.choices.length > 0 && <TravelModeComparison choices={current.choices} mode={mode} stationPair={stationPair} onMode={onMode} />}
        {route && <BreakdownDetails route={route} />}
        <details className="travel-examples" open={!origin && !destination}>
          <summary>예시 구간</summary>
          <div className="travel-presets" aria-label="예시 구간">
            {TRAVEL_PRESETS.map(preset => (
              <button key={preset.id} type="button"
                aria-pressed={origin?.kind === "station" && destination?.kind === "station" && origin.complex === preset.origin && destination.complex === preset.destination}
                onClick={() => onPreset(preset.origin, preset.destination)}>{preset.label}</button>
            ))}
          </div>
        </details>
      </div>
      <div className="travel-panel-body travel-basis" id="travel-view-basis" role="tabpanel" aria-labelledby="travel-tab-basis" hidden={tab !== "basis"}>
        {tab === "basis" && <TravelBasis network={network} route={route}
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
  const { year } = network;
  const openLines = FUTURE_LINES.lines.filter(line => isLineOpen(line, year));
  const usedFuture = futureServicesUsed(route, network);
  const used = usedBasis(route, network);
  // 서울 노선정보조회 형상은 공공누리 제1유형이라 이 형상을 그린 경로에는 출처를 화면에 남긴다.
  const busShape = route?.legs.some(leg => leg.kind === "access" && leg.bus?.some(ride => ride.shape === "line"));

  return <>
    {used.length > 0 && <section className="travel-used" aria-label="이 경로가 쓴 값">
      <h4>이 경로가 쓴 값</h4>
      <ul className="travel-basis-list">
        {used.map(item => <UsedRow key={item.kind === "parameter" ? item.parameter.label : item.kind === "regional" ? item.line : "timetable"}
          item={item} network={network} />)}
      </ul>
    </section>}
    <label className="travel-reference-toggle">
      <input type="checkbox" checked={showReference} onChange={event => onShowReference(event.target.checked)} />
      착공 전 노선도 지도에 표시
    </label>
    <details className="travel-included">
      <summary>{year}년 반영 노선</summary>
      <ul>
        {[1, 2, 3, 4, 5, 6, 7, 8].map(line => {
          const service = network.services.get(String(line))!;
          return <li key={line} style={{ "--leg-color": service.color } as CSSProperties}>{service.label}</li>;
        })}
        {network.regionalLines.map(line => {
          const basis = network.regionalParameters.get(line.id)!;
          return (
            <li key={line.id} style={{ "--leg-color": line.color } as CSSProperties}
              data-assumed={basis.status === "가정값" ? "" : undefined}
              title={basis.kind === "timetable" ? `공표 시간표 ${basis.timing.source.dataDate}` : `노선별 출처값 · ${statusText(basis.status)}`}>
              {line.shortName}
            </li>
          );
        })}
        {openLines.map(line => (
          <li key={line.id} style={{ "--leg-color": line.color } as CSSProperties}
            data-future="" data-unrouted={line.routing.enabled ? undefined : ""}
            data-used={usedFuture.includes(line.id) ? "" : undefined}
            title={line.routing.enabled ? describeOpening(line).label : `지도 표시만 — ${line.routing.reason}`}>
            {line.shortName} · {describeOpening(line).label}{line.routing.enabled ? "" : " (표시만)"}
            <DelayRiskBadge risk={line.delayRisk} />
          </li>
        ))}
      </ul>
      <p className="travel-limit">{limitNote(network)}</p>
    </details>
    {busShape && <p className="travel-credit">버스 도로 형상: 서울특별시_노선정보조회(공공누리 제1유형) · 경기도_기반정보 관리</p>}
    <a className="travel-basis-doc" href={BASIS_DOC_URL} target="_blank" rel="noreferrer">계산 방법과 출처 보기</a>
  </>;
}
