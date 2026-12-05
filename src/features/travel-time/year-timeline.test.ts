import { expect, it } from "vitest";
import { FUTURE_LINES } from "./travel-time-data";
import { timelineFrame, openingLines } from "./year-timeline";
import { prefix } from "./opening-lines";
import { readTravelUrl, writeTravelUrl } from "./travel-url";
import { TIME_BANDS } from "./travel-bands";

it("프레임 생략이나 같은 시각 재조회에 관계없이 같은 연도를 표시한다", () => {
  expect([0,2400,6800,12000].map(t => timelineFrame(t).year)).toEqual([2026,2030,2040,2040]);
  expect(timelineFrame(12000).done).toBe(true);
  expect(timelineFrame(6900)).toEqual(timelineFrame(6900));
});
it("새로 계산에 반영된 노선만 한 차례 그린다", () => {
  const first = openingLines(FUTURE_LINES.lines,2026,2030), second = openingLines(FUTURE_LINES.lines,2030,2040);
  expect(first.length).toBeGreaterThan(0);
  expect(second.length).toBeGreaterThan(0);
  expect(second.every(l => l.routing.enabled && !first.includes(l))).toBe(true);
  expect(prefix({path:[[0,0],[1,0],[3,0]],distances:[0,1,3],length:3},.5)).toEqual([[0,0],[1,0],[1.5,0]]);
});
it("타임라인 단독 링크로 열고 소요시간 모드를 닫으면 재생 요청도 지운다", () => {
  expect(readTravelUrl("?timeline=play").active).toBe(true);
  expect(writeTravelUrl("https://map.test/?timeline=play", {active:false,origin:null,destination:null,year:2040,band:TIME_BANDS[0]})).toBe("https://map.test/");
});
