import { expect, it } from "vitest";
import { overviewStation, overviewStations } from "./overview-station";
import { xrayEntry } from "./xray-state";

it("환승역마다 지하 데이터가 있는 서로 다른 노선을 같은 조망에 포함한다", () => {
  for (const station of overviewStations) {
    const view = overviewStation(station);
    expect(view.lines.length,station.name).toBeGreaterThanOrEqual(2);
    expect(view.lines.every(l=>l.elevation < 0)).toBe(true);
  }
});
it("지하 전체 보기 URL은 단일 편성 추적과 독립적으로 해석한다", () => {
  expect(xrayEntry(new URLSearchParams("xray=overview&station=id"))).toEqual({mode:"overview"});
});
