import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BASE_GRAPH, FUTURE_LINES, type FutureLine } from "./travel-time-data";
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
import {
  FUTURE_SERVICE,
  DOCK_SOURCE,
  FUTURE_SERVICE_OVERRIDES,
  TRAVEL_PARAMETERS,
  WALK_SENSITIVITY,
  type ParameterStatus,
  type TravelParameter,
} from "./travel-time-parameters";
import { describeOpening, isLineOpen, TRAVEL_YEARS, type TravelYear } from "./travel-years";
import { REGIONAL_CSV_NAMES } from "./travel-regional";
import { TravelPlaceSearch } from "./travel-place-search";
import { usedBasis, type UsedNote } from "./travel-basis-used";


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

function RegionalLineBasis({ network, id }: { network: TravelNetwork; id: string }) {
  const line = network.regionalLines.find(item => item.id === id)!;
  const basis = network.regionalParameters.get(id)!;
  return (
    <li className="travel-basis-line" style={{ "--leg-color": line.color } as CSSProperties}>
      <div className="travel-basis-head">
        <span className="travel-line-dot" aria-hidden="true" />
        <span>{line.name}</span>
        <StatusBadge status={basis.status} />
      </div>
      <p>
        선형·역: <a href={`https://www.openstreetmap.org/relation/${line.osm.routeMasterIds[0]}`} target="_blank" rel="noreferrer">
          OSM route_master {line.osm.routeMasterIds.join(", ")}</a> ({line.osm.fetchedAt} 수집, 계통 {line.services.length}개 · 역 {line.stations.length}개)
        {line.operator ? ` · 운영 ${line.operator}` : ""}
      </p>
      {basis.kind === "timetable" ? (
        <p>
          탑승 시간·배차: <a href={basis.timing.source.url} target="_blank" rel="noreferrer">{basis.timing.source.title}</a> (기준일 {basis.timing.source.dataDate})
          {" "}— 역간 시간 중앙값, 시간대별 출발 열차 수{basis.timing.source.satFromHoliday ? " · 토요일은 휴일 시간표" : ""}
        </p>
      ) : basis.groups.map(group => [group.timing, group.speed, group.headway].filter((row): row is TravelParameter => Boolean(row)).map(row => (
        <p key={`${group.label}-${row.label}`}>
          {row.label} <b>{row.value}{row.unit === "분" ? "" : " "}{row.unit}</b> · {statusText(row.status)}
          {row.sourceLabel ? <> · {row.sourceUrl ? <a href={row.sourceUrl} target="_blank" rel="noreferrer">{row.sourceLabel}</a> : row.sourceLabel}</> : null}
          {row.note ? ` — ${row.note}` : ""}
        </p>
      )))}
      <p>환승: {REGIONAL_CSV_NAMES[id] ? "1~8호선과는 서울교통공사 환승역거리, 그 밖은 150초(앱 추정)" : "150초(앱 추정)"}</p>
    </li>
  );
}

// 1~8호선은 노선마다 같은 시간표 자료를 쓰므로 탄 노선을 한 행에 모은다.
function TimetableRow({ labels }: { labels: string[] }) {
  return (
    <li>
      <div className="travel-basis-head">
        <span>{labels.join("·")} 탑승 시간·배차</span>
        <b>공표 시간표</b>
        <StatusBadge status="출처" />
      </div>
      <p>
        <a href={BASE_GRAPH.source} target="_blank" rel="noreferrer">서울교통공사 운행시각표 {BASE_GRAPH.edition}</a>
        {" "}— 역간 시간 중앙값, 시간대별 배차간격
      </p>
    </li>
  );
}

function StatusBadge({ status }: { status: ParameterStatus | "보도 기준" | "개통연도 미정" | "목표" }) {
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

function ParameterRow({ parameter }: { parameter: TravelParameter }) {
  return (
    <li>
      <div className="travel-basis-head">
        <span>{parameter.label}</span>
        <b>{parameter.value}{parameter.unit === "초" || parameter.unit === "분" ? "" : " "}{parameter.unit}</b>
        <StatusBadge status={parameter.status} />
      </div>
      {(parameter.sourceLabel || parameter.note) && (
        <p>
          {parameter.sourceUrl ? <a href={parameter.sourceUrl} target="_blank" rel="noreferrer">{parameter.sourceLabel}</a> : parameter.sourceLabel}
          {parameter.sourceLabel && parameter.note ? " · " : ""}{parameter.note}
          {parameter.checkedAt && ` (확인 ${parameter.checkedAt})`}
        </p>
      )}
    </li>
  );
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

function EvidenceLinks({ sources }: { sources: FutureLine["sources"] }) {
  return <p className="travel-basis-sources">
    {sources.map(source => (
      <a key={source.url + source.title} href={source.url} title={source.title} target="_blank" rel="noreferrer">
        {source.org} {source.date}<small>{source.tier}</small>
      </a>
    ))}
  </p>;
}

function FutureLineBasis({ line, open }: { line: FutureLine; open: boolean }) {
  const opening = describeOpening(line);
  return (
    <li className="travel-basis-line" style={{ "--leg-color": line.color } as CSSProperties}>
      <div className="travel-basis-head">
        <span className="travel-line-dot" aria-hidden="true" />
        <span>{line.name}</span>
        <StatusBadge status={opening.badge} />
        <DelayRiskBadge risk={line.delayRisk} />
      </div>
      <p>
        {line.stage} · {line.approval.kind}{line.approval.notice ? ` ${line.approval.notice}` : ""}{line.approval.date ? ` (${line.approval.date})` : ""}
        {line.approval.note ? ` — ${line.approval.note}` : ""}
      </p>
      <p>{opening.label} · {line.opening.kind}{open ? "" : " · 이 연도 미반영"}</p>
      {line.statusNote && <p>{line.statusNote}</p>}
      {line.delayRisk && <p>{line.delayRisk.note}</p>}
      {!line.routing.enabled && <p>경로 계산 제외: {line.routing.reason}</p>}
      {line.routing.enabled && line.routing.excluded.length > 0 && (
        <p>계산 제외 역: {line.routing.excluded.map(item => `${item.station.split(":").at(-1)}(${item.reason})`).join(", ")}</p>
      )}
      {line.conflicts.length > 0 && <p className="travel-basis-conflict">일정·자료 메모 · {line.conflicts.join(" / ")}</p>}
      <EvidenceLinks sources={line.sources} />
    </li>
  );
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
  const { year, band } = network;
  const openLines = FUTURE_LINES.lines.filter(line => isLineOpen(line, year));
  const usedFuture = futureServicesUsed(route, network);
  const parameters = Object.values(TRAVEL_PARAMETERS) as TravelParameter[];
  // 출처값 override의 speed는 개통 노선의 futureSpeeds에도 그대로 들어가므로 이름(행 key) 기준으로 한 번만 남긴다.
  const futureParameters = [...new Map([
    FUTURE_SERVICE.gtx.speed,
    FUTURE_SERVICE.gtx.headway as TravelParameter,
    network.assumptions.metroSpeed,
    network.assumptions.metroHeadway,
    ...Object.values(FUTURE_SERVICE_OVERRIDES).flatMap(override => [override.speed, override.timing?.parameter].filter((row): row is TravelParameter => Boolean(row))),
    ...[...network.futureSpeeds.values()].filter(speed => speed.status !== "가정값"),
  ].map(parameter => [parameter.label, parameter] as const)).values()];
  // 경로가 쓴 값은 맨 위에 한 번만 보이고, 접힌 목록에서는 뺀다.
  const used = usedBasis(route, network);
  const usedLabels = new Set(used.flatMap(item => item.kind === "parameter" ? [item.parameter.label] : []));
  const usedRegional = new Set(used.flatMap(item => item.kind === "regional" ? [item.line] : []));
  const usedNotes = new Set(used.flatMap(item => item.kind === "note" ? [item.note] : []));
  const notes: Record<UsedNote, ReactNode> = {
    dock: <p key="dock">따릉이는 대여·반납이 가능한 것으로 가정합니다. <a href={DOCK_SOURCE.sourceUrl} target="_blank" rel="noreferrer">{DOCK_SOURCE.sourceLabel}</a> (확인 {DOCK_SOURCE.checkedAt})</p>,
    street: <p key="street">2026·2030·2035·2040년 비교에는 현재 도로망을 사용합니다. 보행·승용차는 연결된 도로 거리로 시간을 추정합니다. 단지와 역의 대표점에서 도로까지는 짧은 연결선으로 표시합니다.
      {" "}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap 기여자 · ODbL</a></p>,
    bus: <p key="bus">버스는 모든 비교 연도에 현재 노선을 사용합니다. 공식 도로 형상이 정류장 순서와 맞는 구간은 도로를 따라 표시합니다.
      그 밖의 구간은 정류장을 직선으로 잇습니다. 보행·대기·탑승 시간은 앱 추정이며, 탑승 거리는 정류장 사이 거리로 계산합니다.
      {" "}<a href="https://data.seoul.go.kr/dataList/OA-1095/S/1/datasetView.do" target="_blank" rel="noreferrer">서울 열린데이터광장</a>
      {" · "}<a href="https://gbis.go.kr/" target="_blank" rel="noreferrer">경기버스정보</a></p>,
    "bus-shape": <p key="bus-shape">도로 형상 출처는 공공데이터포털의{" "}
      <a href="https://www.data.go.kr/data/15000193/openapi.do" target="_blank" rel="noreferrer">서울특별시_노선정보조회 (getRoutePath, 15000193)</a>
      {" "}(이용허락 제1유형 · 출처표시)와{" "}
      <a href="https://www.data.go.kr/data/15080658/openapi.do" target="_blank" rel="noreferrer">경기도_기반정보 관리 (15080658)</a>입니다.</p>,
  };
  const restFuture = futureParameters.filter(parameter => !usedLabels.has(parameter.label));

  return <>
    {used.length > 0 && <section className="travel-used" aria-label="이 경로가 쓴 값">
      <h4>이 경로가 쓴 값</h4>
      <ul className="travel-basis-list">
        {used.map(item => {
          switch (item.kind) {
            case "parameter": return <ParameterRow key={item.parameter.label} parameter={item.parameter} />;
            case "regional": return <RegionalLineBasis key={item.line} network={network} id={item.line} />;
            case "timetable": return <TimetableRow key="timetable" labels={item.services.map(service => network.services.get(service)!.label)} />;
            case "note": return null;
          }
        })}
      </ul>
      {used.flatMap(item => item.kind === "note" ? [notes[item.note]] : [])}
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

    <details>
      <summary>계산식과 기준값</summary>
      <p className="travel-formula">지하철 경유 = 출발지 접근 + 진입 + 대기 + 탑승 + 환승 + 진출 + 도착지 이동</p>
      {!usedNotes.has("dock") && notes.dock}
      {!usedNotes.has("street") && notes.street}
      <p>제5차 국가철도망 구축계획 공청회안의 계획기간은 2026~2035년입니다. 각 연도에는 앱에 개통 근거와 경로 자료가 있는 사업을 반영합니다.
        {" "}<a href="https://www.korea.kr/news/policyNewsView.do?newsId=148977224" target="_blank" rel="noreferrer">국토교통부 · 2026.12.04</a></p>
      {!usedNotes.has("bus") && notes.bus}
      {!usedNotes.has("bus-shape") && notes["bus-shape"]}
      <p>
        경로는 연도별 그래프(역·승강장·구간)에서 총 시간이 가장 짧은 것을 고릅니다. 기존선 탑승 시간은
        서울교통공사 운행시각표({BASE_GRAPH.edition}) 역간 시간의 중앙값, 대기는 선택한 시간대 배차간격의 절반입니다.
        장래선 탑승 시간은 선형 길이 ÷ 표정속도입니다.
      </p>
      <ul className="travel-basis-list">
        {parameters.filter(parameter => !usedLabels.has(parameter.label)).map(parameter => <ParameterRow key={parameter.label} parameter={parameter} />)}
      </ul>
      {restFuture.length > 0 && <>
        <h4>장래선 운행 가정 <small>{band.label}</small></h4>
        <ul className="travel-basis-list">
          {restFuture.map(parameter => <ParameterRow key={parameter.label} parameter={parameter} />)}
        </ul>
      </>}
    </details>
    <details>
      <summary>현재 노선의 자료와 출처</summary>
      <p>1~8호선은 서울교통공사 운행시각표({BASE_GRAPH.edition})를 사용합니다. 광역·도시철도의 자료는 노선별로 확인할 수 있습니다.</p>
      <ul className="travel-basis-list">
        {network.regionalLines.filter(line => !usedRegional.has(line.id)).map(line => <RegionalLineBasis key={line.id} network={network} id={line.id} />)}
      </ul>
      <h4>보행속도 민감도 (참고)</h4>
      <ul className="travel-basis-list">
        {WALK_SENSITIVITY.map(item => (
          <li key={item.value}><div className="travel-basis-head"><span>{item.sourceLabel}</span><b>{item.value} m/s</b><StatusBadge status={item.status} /></div></li>
        ))}
      </ul>
    </details>
    <details>
      <summary>장래 노선 반영 기준</summary>
      <p>
        실시계획(철도)·사업계획(도시철도) 승인·고시 이후 단계인 <b>착공</b> 사업을 대상으로 합니다.
        2030·2035년은 각 시점까지의 목표·보도 연도를 적용합니다. 2040년은 개통연도 미정인 대상 사업도 포함하는 시나리오입니다.
        착공 전 단계의 노선은 계산에 넣지 않으며, 선택하면 지도에만 표시합니다.
        {" "}2029년 말 목표 노선은 개통이 지연되면 2030년 반영 대상에서 빠질 수 있습니다.
      </p>
      {FUTURE_LINES.pending.displayOnlyStations.map(station => (
        <div key={station.id}>
          <p><b>{station.name}</b> {station.opening.year}년 {station.opening.kind} · 경로 계산 미반영. {station.note}</p>
          <EvidenceLinks sources={station.sources} />
        </div>
      ))}
      <ul className="travel-basis-list">
        {FUTURE_LINES.lines.filter(line => line.included).map(line => (
          <FutureLineBasis key={line.id} line={line} open={isLineOpen(line, year)} />
        ))}
      </ul>
      <h4>위치 미확정</h4>
      <p>{FUTURE_LINES.pending.noCoordinates.join(", ")} — 좌표를 확보하지 못해 지도와 계산에서 뺐습니다.</p>
      <h4>자료</h4>
      <p>
        <a href={BASE_GRAPH.source} target="_blank" rel="noreferrer">서울교통공사 운행시각표 {BASE_GRAPH.edition}</a> ·
        {" "}노선·역 좌표 © OpenStreetMap contributors (ODbL) · 장래 노선 공식 출처 검토 {FUTURE_LINES.sourceGenerated} (선형은 OSM 매핑·개략, 공식 선형 아님)
      </p>
    </details>
  </>;
}
