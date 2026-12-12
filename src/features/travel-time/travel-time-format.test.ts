import { describe, expect, it } from "vitest";
import { minutesText, partMinutes } from "./travel-time-format";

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
