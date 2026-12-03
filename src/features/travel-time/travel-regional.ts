export * from "./regional-lines";

/** 공표 시간표에서 구운 역→역 차내시간·시간대별 배차. scripts/generate-regional-timing.py */
export interface RegionalTiming {
  lineId: string;
  source: { title: string; url: string; dataDate: string; files: { name: string; sha256: string }[]; satFromHoliday: boolean };
  hours: [first: number, last: number];
  days: ("DAY" | "SAT" | "END")[];
  runs: [from: string, to: string, seconds: number, dwellSeconds: number, samples: number, hourlyProfile: [number, number, number]][];
  profiles: number[][];
  continuations: [string, string, string][];
  unmatchedStations: string[];
}

const timingFiles = import.meta.glob<string>("./data/regional-timing/*.json", { query: "?raw", import: "default", eager: true });

export const REGIONAL_TIMINGS: Record<string, RegionalTiming> = Object.fromEntries(
  Object.values(timingFiles).map(raw => {
    const timing = JSON.parse(raw) as RegionalTiming;
    return [timing.lineId, timing];
  }),
);

/** 서울교통공사 환승역거리 CSV가 노선을 부르는 이름 */
export const REGIONAL_CSV_NAMES: Record<string, string> = {
  L9: "9호선",
  GJ: "경의중앙선",
  GC: "경춘선",
  SB: "수인분당선",
  SH: "서해선",
  AREX: "공항철도",
  SBD: "신분당선",
  GTXA: "GTX-A",
  UI: "우이신설선",
  SL: "신림선",
  GOLD: "김포골드라인",
};
