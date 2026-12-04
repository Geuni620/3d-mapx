export type ServiceDay = "DAY" | "SAT" | "END";

const HOUR = 3_600_000;
export const SERVICE_DAY_MS = 24 * HOUR;
export const SERVICE_START_MS = 3 * HOUR;

// 한국천문연구원 월력자료와 공휴일에 관한 법률(2026-05-11 시행). 임시 운영시간표는 별도다.
// https://astro.kasi.re.kr/kor/life/post/calendarData?year=2026
// https://astro.kasi.re.kr/kor/life/post/calendarData?year=2027
const holidays = new Set([
  "2026-01-01",
  "2026-02-16",
  "2026-02-17",
  "2026-02-18",
  "2026-03-01",
  "2026-03-02",
  "2026-05-01",
  "2026-05-05",
  "2026-05-24",
  "2026-05-25",
  "2026-06-03",
  "2026-06-06",
  "2026-07-17",
  "2026-08-15",
  "2026-08-17",
  "2026-09-24",
  "2026-09-25",
  "2026-09-26",
  "2026-10-03",
  "2026-10-05",
  "2026-10-09",
  "2026-12-25",
  "2027-01-01",
  "2027-02-06",
  "2027-02-07",
  "2027-02-08",
  "2027-02-09",
  "2027-03-01",
  "2027-05-01",
  "2027-05-03",
  "2027-05-05",
  "2027-05-13",
  "2027-06-06",
  "2027-07-17",
  "2027-07-19",
  "2027-08-15",
  "2027-08-16",
  "2027-09-14",
  "2027-09-15",
  "2027-09-16",
  "2027-10-03",
  "2027-10-04",
  "2027-10-09",
  "2027-10-11",
  "2027-12-25",
  "2027-12-27",
]);

export function getSubwayServiceMidnight(timestampMs: number) {
  return Math.floor((timestampMs + 9 * HOUR - SERVICE_START_MS) / SERVICE_DAY_MS) * SERVICE_DAY_MS - 9 * HOUR;
}

export function getLine2ServiceDay(timestampMs: number): ServiceDay {
  const localDate = new Date(getSubwayServiceMidnight(timestampMs) + 9 * HOUR);
  if (localDate.getUTCDay() === 0 || holidays.has(localDate.toISOString().slice(0, 10)))
    return "END";
  return localDate.getUTCDay() === 6 ? "SAT" : "DAY";
}
