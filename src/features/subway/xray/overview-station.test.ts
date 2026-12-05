import { expect, it } from "vitest";
import { closeTrainFraming } from "./xray-camera";
import { MercatorCoordinate } from "maplibre-gl";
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

it("근접 시점에서 화면비와 편성 길이에 따라 투영 폭을 화면의 40%에 맞춘다", () => {
  const meter = MercatorCoordinate.fromLngLat([127,37.5]).meterInMercatorCoordinateUnits();
  for (const [width,height,length] of [[1280,800,195],[390,844,117],[1920,1080,78]]) {
    const focal = height * 1.5;
    const framing = closeTrainFraming(width,focal,512,meter,length,89);
    const angle = framing.angle * Math.PI / 180;
    const z = length / 2 * Math.cos(angle) * Math.sin(89*Math.PI/180);
    const half = focal * length / 2 * Math.sin(angle);
    expect((half/(framing.distance-z) + half/(framing.distance+z))/width).toBeCloseTo(.4,3);
  }
});
