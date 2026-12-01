import { LINE_2_POSITION_PATH, type SubwayPosition, type SubwayPositionResult } from "../shared/subway-position.ts";

const CACHE_MS = 85_000;
const DAILY_LIMIT = 900;
const KST_OFFSET_MS = 9 * 3_600_000;
const DAY_MS = 24 * 3_600_000;
const UPSTREAM_TIMEOUT_MS = 5_000;

export function createSubwayPositionHandler({
  apiKey,
  fetchUpstream = fetch,
  now = Date.now,
}: {
  apiKey?: string;
  fetchUpstream?: typeof fetch;
  now?: () => number;
}) {
  let day = NaN;
  let calls = 0;
  let cached: { until: number; result: SubwayPositionResult } | undefined;
  let inFlight: Promise<SubwayPositionResult> | undefined;

  async function readUpstream(key: string): Promise<SubwayPositionResult> {
    const url = `http://swopenapi.seoul.go.kr/api/subway/${encodeURIComponent(key)}/json/realtimePosition/0/200/${encodeURIComponent("2호선")}`;
    const signal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
    try {
      const response = await fetchUpstream(url, { signal, redirect: "error" });
      if (!response.ok) return { status: "unavailable", reason: "upstream" };
      const payload = await response.json() as {
        errorMessage?: { code?: unknown };
        RESULT?: { CODE?: unknown };
        realtimePositionList?: unknown;
      } | null;
      const code = payload?.errorMessage?.code ?? payload?.RESULT?.CODE;
      if (code !== "INFO-000") {
        // 상류 메시지에 요청 URL이 들어올 수 있으므로 정형화된 코드만 전달한다.
        return { status: "unavailable", reason: "upstream",
          code: typeof code === "string" && /^(INFO|ERROR)-\d{3}$/.test(code) ? code : undefined };
      }
      if (!Array.isArray(payload?.realtimePositionList)) return { status: "unavailable", reason: "upstream" };
      const trains = payload.realtimePositionList.filter(isPosition).map(
        ({ trainNo, statnId, statnNm, statnTnm, updnLine, trainSttus, recptnDt }) =>
          ({ trainNo, statnId, statnNm, statnTnm, updnLine, trainSttus, recptnDt }),
      );
      if (!trains.length && payload.realtimePositionList.length) return { status: "unavailable", reason: "upstream" };
      return { status: "ok", trains };
    } catch {
      return { status: "unavailable", reason: signal.aborted ? "timeout" : "upstream" };
    }
  }

  async function getPositions(): Promise<SubwayPositionResult> {
    if (!apiKey) return { status: "unavailable", reason: "unconfigured" };
    const time = now();
    const kst = time + KST_OFFSET_MS;
    const minute = Math.floor(kst / 60_000) % 1440;
    if (minute >= 60 && minute < 330) return { status: "unavailable", reason: "off-hours" };
    const today = Math.floor(kst / DAY_MS);
    if (today !== day) {
      day = today;
      calls = 0;
    }
    if (inFlight) return inFlight;
    if (cached && time < cached.until) return cached.result;
    if (calls >= DAILY_LIMIT) return { status: "unavailable", reason: "quota" };
    calls++;
    // 여러 브라우저가 동시에 새로고침해도 상류 요청 한 건을 공유한다.
    inFlight = readUpstream(apiKey).then(result => {
      cached = { until: time + CACHE_MS, result };
      return result;
    }).finally(() => { inFlight = undefined; });
    return inFlight;
  }

  return async (url: URL, method: string) => {
    if (url.pathname !== LINE_2_POSITION_PATH || url.searchParams.get("line") !== "2호선") {
      return Response.json({ status: "invalid-route" }, { status: 404 });
    }
    if (method !== "GET") {
      return Response.json({ status: "invalid-method" }, { status: 405, headers: { Allow: "GET" } });
    }
    return Response.json(await getPositions(), { headers: { "Cache-Control": "no-store" } });
  };
}

function isPosition(value: unknown): value is SubwayPosition {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return ["trainNo", "statnId", "statnNm", "statnTnm", "recptnDt"].every(field => typeof row[field] === "string")
    && (row.updnLine === "0" || row.updnLine === "1")
    && (row.trainSttus === "0" || row.trainSttus === "1" || row.trainSttus === "2" || row.trainSttus === "3");
}
