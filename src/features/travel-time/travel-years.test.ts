import { describe, expect, it } from "vitest";
import { FUTURE_LINES, type FutureLine } from "./travel-time-data";
import { describeOpening, isLineOpen, parseTravelYear, TRAVEL_YEARS } from "./travel-years";

const line = (patch: Partial<Pick<FutureLine, "included">> & { opening: Partial<FutureLine["opening"]> }) => ({
  included: patch.included ?? true,
  opening: { year: null, kind: "", confidence: "B" as const, ...patch.opening },
});
const byId = (id: string) => FUTURE_LINES.lines.find(item => item.id === id)!;

describe("연도별 노선 반영 기준", () => {
  it("2026은 현재 기준망 그대로다", () => {
    expect(FUTURE_LINES.lines.some(item => isLineOpen(item, 2026))).toBe(false);
  });

  it("2030은 목표·보도 연도가 2030 이하인 착공 노선만 넣는다", () => {
    expect(isLineOpen(line({ opening: { year: 2028 } }), 2030)).toBe(true);
    expect(isLineOpen(line({ opening: { reportedYear: 2029, confidence: "C" } }), 2030)).toBe(true);
    expect(isLineOpen(line({ opening: { year: 2031 } }), 2030)).toBe(false);
    expect(isLineOpen(line({ opening: { confidence: "미정" } }), 2030)).toBe(false);
  });

  it("2040은 반영 대상 전부, 개통연도 미정도 넣는다", () => {
    expect(isLineOpen(line({ opening: { confidence: "미정" } }), 2040)).toBe(true);
    expect(isLineOpen(line({ opening: { year: 2031 } }), 2040)).toBe(true);
  });

  it("기본계획·예타 단계는 어느 해에도 반영하지 않는다", () => {
    const unapproved = FUTURE_LINES.lines.filter(item => item.stage !== "착공");
    expect(unapproved.map(item => item.id).sort()).toEqual(["BYEOLNAE_EXT", "GHN", "GOYANG_EP", "SONGPA_HANAM", "WISIN"]);
    for (const item of unapproved) {
      expect(item.included).toBe(false);
      expect(item.routing.enabled).toBe(false);
      expect(isLineOpen(item, 2030)).toBe(false);
      expect(isLineOpen(item, 2040)).toBe(false);
    }
    expect(isLineOpen(line({ included: false, opening: { year: 2028 } }), 2040)).toBe(false);
  });

  it("GTX-B는 2031 잠정이라 2035부터, 동북선은 2030부터 들어간다", () => {
    expect([isLineOpen(byId("GTXB"), 2030), isLineOpen(byId("GTXB"), 2040)]).toEqual([false, true]);
    expect([isLineOpen(byId("DONGBUK"), 2030), isLineOpen(byId("DONGBUK"), 2040)]).toEqual([true, true]);
  });

  it("공식 목표·보도 연도·미정은 배지로 구분한다", () => {
    expect(describeOpening(byId("GTXB")).badge).toBe("목표");
    expect(describeOpening(byId("GTXC"))).toEqual({ label: "2031 개통 목표", badge: "목표" });
    expect(describeOpening(byId("DOBONG_OKJEONG"))).toEqual({ label: "보도 2029", badge: "보도 기준" });
    expect(describeOpening(byId("ui-banghak"))).toEqual({ label: "2032 준공 목표", badge: "목표" });
    expect(describeOpening(byId("WIRYE_TRAM")).badge).toBe("개통연도 미정");
  });

  it("2035년까지 일정이 있는 사업과 개통연도 미정인 사업을 구분한다", () => {
    for (const id of ["WIRYE_TRAM", "okjeong-pocheon", "ui-banghak", "GTXC", "DAEJANG"]) {
      expect(TRAVEL_YEARS.map(year => isLineOpen(byId(id), year)), id).toEqual([false, false, id !== "WIRYE_TRAM", true]);
    }
    expect(byId("okjeong-pocheon").opening).toMatchObject({ year: null, reportedYear: 2031, confidence: "C" });
    for (const id of ["INDONG", "GTXC", "DAEJANG"]) {
      expect(byId(id).opening.confidence).toBe("B");
      expect(byId(id).opening.reportedYear).toBeUndefined();
    }
  });

  it("지연 위험 네 노선은 2030 경로에 남고 위험 배지를 별도로 갖는다", () => {
    const ids = ["WOLPAN", "SBD_HOMAESIL", "INDONG", "DOBONG_OKJEONG"];
    expect(FUTURE_LINES.lines.filter(entry => entry.delayRisk).map(entry => entry.id).sort()).toEqual(ids.toSorted());
    for (const id of ids) {
      expect(isLineOpen(byId(id), 2030), id).toBe(true);
      expect(byId(id).delayRisk?.note).toBeTruthy();
      expect(byId(id).delayRisk?.label).toContain("지연 위험");
    }
  });

  it("URL 연도는 슬라이더 눈금만 받는다", () => {
    expect(parseTravelYear("2040")).toBe(2040);
    expect(parseTravelYear("2035")).toBe(2035);
    expect(parseTravelYear("2050")).toBeNull();
    expect(parseTravelYear(null)).toBeNull();
  });
});
