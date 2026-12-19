import { describe, expect, it } from "vitest";
import line2Timetable from "../subway/data/line-2-timetable.json";
import alignments from "../atlas/data/rail-alignments.json";
import ui from "./data/regional/ui.json";
import { BASE_GRAPH, FUTURE_LINES } from "./travel-time-data";

const stationIndex = (id: string) => BASE_GRAPH.stations.findIndex(station => station.id === id);
const findRun = (from: string, to: string) =>
  BASE_GRAPH.runs.find(([, a, b]) => a === stationIndex(from) && b === stationIndex(to));

function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

describe("역→역 소요시간 그래프 생성 규칙", () => {
  it("1~8호선 OSM 역을 모두 담고 2호선 본선 순환을 포함한다", () => {
    expect(new Set(BASE_GRAPH.stations.map(station => station.line))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8]));
    expect(findRun("2:시청", "2:충정로")).toBeDefined();
    expect(findRun("2:을지로입구", "2:시청")).toBeDefined();
    expect(findRun("4:오남", "4:진접")).toBeDefined();
    expect(findRun("8:별내", "8:다산")).toBeDefined();
  });

  it("차내시간은 공표 시간표 역간 시간의 중앙값이다", () => {
    // 2호선 외선 시청→충정로 표본을 시간표에서 직접 다시 모은다.
    const names = line2Timetable.stations["outer-loop"];
    const samples: number[] = [];
    for (const [, , pattern] of Object.values(line2Timetable.days).flat() as [string, number, number][]) {
      const [direction, first, ...intervals] = line2Timetable.patterns[pattern] as [string, number, ...number[]];
      if (direction !== "outer-loop") continue;
      for (let i = 0; i < intervals.length; i += 2) {
        const from = names[(first + i / 2) % names.length];
        const to = names[(first + i / 2 + 1) % names.length];
        if (from === "시청" && to === "충정로") samples.push(intervals[i]);
      }
    }
    const run = findRun("2:시청", "2:충정로")!;
    expect(samples.length).toBeGreaterThan(100);
    expect(run[3]).toBe(Math.round(median(samples)));
    expect(run[5]).toBe(samples.length);
  });

  it("배차 프로필은 시간대별 출발 열차 수이고 출근시간에 운행이 있다", () => {
    const [, , , , , , , , profiles] = findRun("4:오남", "4:진접")!;
    const weekday = BASE_GRAPH.profiles[profiles[0]];
    expect(weekday).toHaveLength(BASE_GRAPH.hours[1] - BASE_GRAPH.hours[0]);
    expect(weekday[8 - BASE_GRAPH.hours[0]]).toBeGreaterThan(0);
    expect(BASE_GRAPH.profiles.flat().every(count => Number.isInteger(count) && count >= 0)).toBe(true);
  });

  it("환승은 같은 역(이름·별칭) 안의 다른 호선끼리만 잇는다", () => {
    for (const [from, to] of BASE_GRAPH.transfers) {
      const a = BASE_GRAPH.stations[from];
      const b = BASE_GRAPH.stations[to];
      expect(a.complex).toBe(b.complex);
      expect(a.line).not.toBe(b.line);
    }
    expect(BASE_GRAPH.stations.find(station => station.id === "4:총신대입구")?.complex).toBe("이수");
  });

  it("환승거리는 서울교통공사 CSV에서 읽고, 없는 쌍만 가정값으로 남긴다", () => {
    const transfer = (from: string, to: string) =>
      BASE_GRAPH.transfers.find(([a, b]) => a === stationIndex(from) && b === stationIndex(to));
    expect(transfer("1:서울역", "4:서울역")?.slice(2)).toEqual([159, "csv"]);
    // 1호선 신도림→2호선은 CSV에 2호선→1호선 방향만 있다.
    expect(transfer("1:신도림", "2:신도림")?.slice(2)).toEqual([81, "csv-reverse"]);
    // 코레일 운영 금정역은 서울교통공사 자료에 없다.
    expect(transfer("1:금정", "4:금정")?.slice(2)).toEqual([null, null]);
    expect(BASE_GRAPH.sameLineTransfers).toContainEqual([stationIndex("2:성수"), 23]);
  });
});

describe("장래 노선 데이터", () => {
  it("착공 노선만 반영 대상이고 출처를 갖는다", () => {
    for (const line of FUTURE_LINES.lines) {
      expect(line.included).toBe(line.stage === "착공");
      expect(line.sources.length).toBeGreaterThan(0);
    }
  });

  it("경로 계산 역은 좌표가 있고 역간 거리가 양수다", () => {
    for (const line of FUTURE_LINES.lines) {
      if (!line.routing.enabled) continue;
      expect(line.routing.segments.length).toBe(line.routing.order.length - 1);
      for (const segment of line.routing.segments) {
        expect(segment.meters).toBeGreaterThan(0);
        expect(segment.approxMeters).toBeLessThanOrEqual(segment.meters + 1);
      }
    }
    const gtxb = FUTURE_LINES.lines.find(line => line.id === "GTXB")!;
    expect(gtxb.routing.enabled && gtxb.routing.excluded.map(item => item.reason)).toEqual(["좌표 미확보"]);
  });

  it("GTX-B·C는 국토부 노선도의 정차역을 기존 역 좌표로 잇고, 과천 정차역은 정부과천청사다", () => {
    const gtxb = FUTURE_LINES.lines.find(line => line.id === "GTXB")!;
    const gtxc = FUTURE_LINES.lines.find(line => line.id === "GTXC")!;
    if (!gtxb.routing.enabled || !gtxc.routing.enabled) throw new Error("GTX-B·C 계산망이 비활성 상태입니다.");
    expect(gtxb.routing.order).toEqual(["인천대입구", "인천시청", "부평", "부천종합운동장", "신도림", "여의도", "용산",
      "서울역", "청량리", "상봉", "별내", "평내호평", "마석"].map(name => "GTXB:" + name));
    expect(gtxc.routing.order).toEqual(["덕정", "의정부", "창동", "광운대", "청량리", "왕십리", "삼성", "양재",
      "정부과천청사", "인덕원", "금정", "의왕", "수원"].map(name => "GTXC:" + name));
    expect(gtxc.routing.excluded).toEqual([{ station: "GTXC:상록수", reason: expect.stringContaining("지선 선형 미확보") }]);
    expect(gtxc.stations.some(station => station.name === "과천정보타운")).toBe(false);
    const gwacheon = gtxc.stations.find(station => station.id === "GTXC:정부과천청사")!;
    expect(gwacheon.coordinate).toEqual(BASE_GRAPH.stations[stationIndex("4:정부과천청사")].coordinate);
    expect(gwacheon.transferTo).toEqual(["4:정부과천청사"]);
    expect(gwacheon.sources?.every(source => source.org === "국토교통부" && source.tier === "1차")).toBe(true);
    // 인천대입구–용산은 OSM 공사 선형 위에 있어 개략 구간이 없다.
    const west = gtxb.routing.segments.slice(0, gtxb.routing.order.indexOf("GTXB:서울역"));
    expect(west.every(segment => segment.approxMeters === 0)).toBe(true);
  });

  it("고덕(941)은 5호선 좌표를 사용해 940과 942 사이에 정차한다", () => {
    const line = FUTURE_LINES.lines.find(candidate => candidate.id === "L9EXT")!;
    const godeok = line.stations.find(station => station.id === "L9EXT:941")!;
    expect(godeok.coordinate).toEqual(BASE_GRAPH.stations[stationIndex("5:고덕")].coordinate);
    expect(godeok.transferTo).toEqual(["5:고덕"]);
    expect(godeok.basis).toBeTruthy();
    expect(godeok.sources?.some(source => source.org === "강동구" && source.tier === "1차")).toBe(true);
    expect(line.routing.enabled && line.routing.order).toEqual([
      "L9:중앙보훈병원", "L9EXT:939", "L9EXT:940", "L9EXT:941", "L9EXT:942",
    ]);
    expect(line.routing.enabled && line.routing.snapOffsets[godeok.id]).toBeLessThanOrEqual(1200);
  });

  it("신안산선 신독산은 1호선 독산과 분리된 비환승 신설역으로 구로디지털단지와 석수 사이에 놓인다", () => {
    const sinan = FUTURE_LINES.lines.find(line => line.id === "SINAN")!;
    if (!sinan.routing.enabled) throw new Error("신안산선 계산망이 비활성 상태입니다.");
    expect(sinan.stations.some(station => station.id === "SINAN:독산")).toBe(false);
    const sindoksan = sinan.stations.find(station => station.id === "SINAN:신독산")!;
    expect(sindoksan.kind).toBe("신설");
    expect(sindoksan.transferTo).toEqual([]);
    expect(sindoksan.sources?.some(source => source.org === "넥스트레인" && source.tier === "1차")).toBe(true);
    const index = sinan.routing.order.indexOf("SINAN:신독산");
    expect(index).toBeGreaterThan(0);
    expect(sinan.routing.order[index - 1]).toBe("SINAN:구로디지털단지");
    expect(sinan.routing.order[index + 1]).toBe("SINAN:석수");
    expect(sinan.routing.snapOffsets["SINAN:신독산"]).toBeLessThanOrEqual(50);
  });

  it("옥정–포천은 OSM 선형, 우이신설 연장은 좌표를 확인한 두 기존 역만 표시한다", () => {
    const pocheon = FUTURE_LINES.lines.find(line => line.id === "okjeong-pocheon")!;
    expect(pocheon.routing).toMatchObject({ enabled: false, reason: "정거장 좌표 미확보" });
    expect(pocheon.geometry).toEqual(alignments["okjeong-pocheon"].map(way => way.path));
    expect(pocheon.stations).toEqual([]);
    const banghak = FUTURE_LINES.lines.find(line => line.id === "ui-banghak")!;
    expect(banghak.routing.enabled).toBe(false);
    expect(banghak.geometry).toEqual([]);
    expect(banghak.stations.map(s => [s.name, s.coordinate])).toEqual([
      ["솔밭공원", ui.stations.find(s => s.id === "UI:솔밭공원")!.coordinate],
      ["방학", BASE_GRAPH.stations[stationIndex("1:방학")].coordinate],
    ]);
    for (const station of banghak.stations) expect(station.sources?.[0].tier).toBe("1차");
    const changneung = FUTURE_LINES.pending.displayOnlyStations.find(s => s.id === "gtxa-changneung")!;
    expect(changneung.opening).toMatchObject({ year: 2030, confidence: "B" });
    expect(changneung.sources.map(s => s.org)).toEqual(["LH", "국토교통부"]);
  });
});
