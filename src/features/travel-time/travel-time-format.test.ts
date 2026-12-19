import { describe, expect, it } from "vitest";
import { FUTURE_LINES } from "./travel-time-data";
import { minutesText, partMinutes, yearChange, yearSwitchSummary } from "./travel-time-format";
import type { TravelYear } from "./travel-years";

describe("소요시간 분 표시", () => {
  it("10분 미만도 소수점 없이 정수 분으로 보인다", () => {
    expect(minutesText(210)).toBe("4");
    expect(minutesText(438)).toBe("7");
    expect(minutesText(150)).toBe("3");
    expect(minutesText(12.3 * 60)).toBe("12");
  });

  it("0분으로 반올림되는 짧은 구간은 <1로, 실제 0초는 0으로 보인다", () => {
    expect(minutesText(20)).toBe("<1");
    expect(minutesText(0)).toBe("0");
  });

  it("구성 요소의 분 합은 반올림한 합계와 같다", () => {
    // 각자 반올림하면 4+4+4 = 12분이지만 합계는 11분(10.5분 → 11분)이다.
    const seconds = [3.5 * 60, 3.5 * 60, 3.5 * 60];
    expect(partMinutes(seconds)).toEqual([4, 4, 3]);
    // 각자 반올림하면 0+0+0+0 = 0분이지만 합계는 1분이다.
    expect(partMinutes([20, 20, 20, 20])).toEqual([1, 0, 0, 0]);
    const parts = [130, 2333, 75, 610, 47];
    expect(partMinutes(parts).reduce((sum, value) => sum + value, 0))
      .toBe(Math.round(parts.reduce((sum, value) => sum + value, 0) / 60));
  });
});

// 엔진과 무관하게 문구 규칙만 본다. 노선 이름과 초 단위 시간은 임의 값이다.
function yearRoute(year: number, totalSeconds: number | null, rides: [string, number][] = []) {
  const services = new Map(([
    ["4", "4호선", false],
    ["GTXB", "GTX-B", true],
    ["GTXC", "GTX-C", true],
    ["LINK", "GTX-A 삼성 연결", true],
  ] as const).filter(([id]) => year > 2026 || id === "4").map(([id, label, future]) => [id, { id, label, color: "", future }]));
  const route = totalSeconds === null ? null : {
    totalSeconds,
    legs: rides.map(([service, seconds]) => ({ kind: "ride", service, services: [service], seconds })),
  };
  return { year, route, network: { year, services } } as unknown as Parameters<typeof yearChange>[0];
}

describe("연도 비교 한 줄", () => {
  const base = yearRoute(2026, 3240, [["4", 3000]]);

  it("2026을 고르면 비교 기준으로 보인다", () => {
    expect(yearChange(base, base, "walk")).toEqual({ lead: "비교 기준", note: "현재 운행 노선" });
  });

  it("줄어든 시간 옆에 2026 경로에 없던 장래 노선을 원인으로 보인다", () => {
    const change = yearChange(yearRoute(2035, 1800, [["4", 300], ["GTXC", 900]]), base, "walk");
    expect(change.value).toMatch(/^−\d+분$/);
    expect(change.note).toBe("GTX-C 개통");
    expect(change.noteFull).toBeUndefined();
  });

  it("원인 노선이 여럿이면 가장 오래 탄 노선 하나와 나머지 수를 보이고 전체 이름은 따로 둔다", () => {
    const change = yearChange(yearRoute(2035, 2000, [["GTXB", 600], ["LINK", 300], ["GTXC", 900]]), base, "walk");
    expect(change.note).toBe("GTX-C 외 2개 노선 개통");
    expect(change.noteFull).toBe("GTX-C·GTX-B·GTX-A 삼성 연결 개통");
  });

  it("분 차이는 연도 탭의 반올림한 분끼리 뺀다", () => {
    // 54.4분 → 54분, 54.6분 → 55분. 차이를 먼저 반올림하면 0분이 되어 탭과 어긋난다.
    const change = yearChange(yearRoute(2035, 54.4 * 60, [["GTXB", 600]]), yearRoute(2026, 54.6 * 60), "walk");
    expect(change.value).toBe("−1분");
  });

  it("장래 노선으로 1분 미만 줄면 변화 없음 대신 1분 미만 단축으로 보인다", () => {
    const change = yearChange(yearRoute(2035, 3225, [["GTXB", 600]]), base, "walk");
    expect(change).toEqual({ lead: "2026 대비", value: "1분 미만 단축", note: "GTX-B 개통" });
  });

  it("변화가 없으면 경로 탐색으로 확인한 이유를 보인다", () => {
    const same = yearRoute(2040, 3240, [["4", 3000]]);
    expect(yearChange(same, base, "walk").note).toBe("개통 노선을 타도 빠르지 않음");
    expect(yearChange(same, base, "car-only").note).toBe("철도 개통과 무관");
    const noOpening = { ...same, network: base.network };
    expect(yearChange(noOpening, base, "walk").note).toBe("계산에 넣은 개통 노선 없음");
    for (const mode of ["walk", "car-only"]) expect(yearChange(same, base, mode).value).toBe("변화 없음");
  });

  it("2026에 경로가 없던 구간은 연결해 준 노선을 보인다", () => {
    const change = yearChange(yearRoute(2030, 1800, [["GTXB", 900]]), yearRoute(2026, null), "walk");
    expect(change).toEqual({ lead: "2026에는", value: "경로 없음", note: "GTX-B 개통" });
  });

  it("늘어난 경우에는 원인을 단정하지 않고 차이만 보인다", () => {
    const change = yearChange(yearRoute(2030, 3400, [["GTXB", 900]]), base, "walk");
    expect(change).toEqual({ lead: "2026 대비", value: "+3분" });
  });
});

describe("연도 전환 일시 요약 문구", () => {
  const typed = (year: TravelYear, totalSeconds: number | null, rides: [string, number][] = []) =>
    ({ ...yearRoute(year, totalSeconds, rides), year });
  const base2026 = typed(2026, 3000, [["4", 3000]]);

  it("2026은 현재 운행 노선 기준, 승용차 단독은 철도 개통과 무관함을 보인다", () => {
    expect(yearSwitchSummary(FUTURE_LINES.lines, base2026, null, base2026, "walk"))
      .toEqual({ year: 2026, detail: "현재 운행 노선 기준" });
    expect(yearSwitchSummary(FUTURE_LINES.lines, typed(2030, 2400), base2026, base2026, "car-only"))
      .toEqual({ year: 2030, detail: "승용차 단독은 철도 개통과 무관" });
  });

  it("단축이 없어도 2030·2035·2040을 서로 구분되는 문구로 안내한다", () => {
    const y2030 = typed(2030, 3000, [["4", 3000]]);
    const y2035 = typed(2035, 3000, [["4", 3000]]);
    const y2040 = typed(2040, 3000, [["4", 3000]]);
    expect(yearSwitchSummary(FUTURE_LINES.lines, y2030, base2026, base2026, "walk"))
      .toEqual({ year: 2030, detail: "신설 8개 노선 반영 · 기존 경로 유지" });
    expect(yearSwitchSummary(FUTURE_LINES.lines, y2035, y2030, base2026, "walk"))
      .toEqual({ year: 2035, detail: "GTX-B·GTX-C 반영 · 기존 경로 유지" });
    expect(yearSwitchSummary(FUTURE_LINES.lines, y2040, y2035, base2026, "walk"))
      .toEqual({ year: 2040, detail: "2035년과 동일 계산망 · 위례선 표시 추가" });
  });

  it("단축된 경우 반영 노선과 감소 분을 보여 주고, 이후 추가 노선이 없으면 유지 문구로 구분한다", () => {
    const y2030 = typed(2030, 3000, [["4", 3000]]);
    const y2035 = typed(2035, 1800, [["4", 300], ["GTXC", 900]]);
    const y2040 = typed(2040, 1800, [["4", 300], ["GTXC", 900]]);
    expect(yearSwitchSummary(FUTURE_LINES.lines, y2035, y2030, base2026, "walk"))
      .toEqual({ year: 2035, detail: "GTX-C 반영 · 2026 대비 −20분" });
    expect(yearSwitchSummary(FUTURE_LINES.lines, y2040, y2035, base2026, "walk"))
      .toEqual({ year: 2040, detail: "2035년과 동일 계산망 · 2026 대비 −20분" });
  });
});
