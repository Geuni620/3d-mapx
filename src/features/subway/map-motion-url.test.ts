import { describe, expect, it } from "vitest";
import { readTrains, trainsUrl } from "./map-motion-url";

describe("열차 운행 주소 표현", () => {
  it("열차는 기본으로 켜고 trains=0일 때만 끈다", () => {
    expect(readTrains("")).toBe(true);
    expect(readTrains("?vehicles=1")).toBe(true);
    expect(readTrains("?trains=0")).toBe(false);
    expect(readTrains("?vehicles=1&trains=0")).toBe(false);
  });

  it("끄면 trains=0을 남기고 다시 켜면 지운다. 다른 값은 건드리지 않는다", () => {
    const off = trainsUrl("http://localhost/?vehicles=1&station=a", false);
    expect(off.searchParams.get("trains")).toBe("0");
    expect(off.searchParams.get("vehicles")).toBe("1");
    expect(trainsUrl(off.href, true).search).toBe("?vehicles=1&station=a");
  });
});
