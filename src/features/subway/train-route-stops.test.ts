import { expect, it } from "vitest";
import { getScheduledSubwayTrips, getSubwayTripJourney, getSubwayTripLegs } from "./subway-timetable";
import { getSubwayServiceMidnight } from "./line-2-timetable";
import { getTripRouteStops } from "./train-route-stops";

const time = Date.parse("2026-12-01T18:15:00+09:00");
const trips = getScheduledSubwayTrips(time);
const midnight = getSubwayServiceMidnight(time);

it("인천행 카드에 실제 정차 순서와 해당 열차의 기종점을 표시한다", () => {
  const trip = trips.find(t => t[0] === 1 && getSubwayTripJourney(t).destination === "인천")!;
  const stops = getTripRouteStops(trip, midnight);
  const names = stops.map(stop => stop.station);
  expect(names[0]).toBe(getSubwayTripJourney(trip).origin);
  expect(names.at(-1)).toBe("인천");
  expect(names.at(-2)).toBe("동인천");
  expect(stops.at(-1)?.arrivalMs).toBe(midnight + trip[2] * 1000);
});

it("급행 통과역을 제외하면서도 통과 소요시간은 종착 시각에 반영한다", () => {
  const trip = trips.find(t => t[0] === 1 && getSubwayTripLegs(t).some(leg => leg[3]))!;
  const stops = getTripRouteStops(trip, midnight);
  expect(stops).toHaveLength(1 + getSubwayTripLegs(trip).filter(leg => !leg[3]).length);
  expect(stops.at(-1)?.arrivalMs).toBe(midnight + trip[2] * 1000);
});

it("다른 호선도 선택된 운행 패턴의 방향대로 정차역을 연결한다", () => {
  const trip = trips.find(t => t[0] === 4 && getSubwayTripJourney(t).destination === "불암산")!;
  const names = getTripRouteStops(trip, midnight).map(stop => stop.station);
  expect(names.at(-1)).toBe("불암산");
  expect(names.indexOf("한성대입구")).toBe(names.indexOf("혜화") + 1);
});
