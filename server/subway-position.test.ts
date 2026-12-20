import { describe, expect, it, vi } from "vitest";
import { GET } from "../api/subway/position.ts";
import { LINE_2_POSITION_PATH } from "../shared/subway-position.ts";
import { createSubwayPositionHandler } from "./subway-position.ts";

const url = new URL(`${LINE_2_POSITION_PATH}?line=${encodeURIComponent("2호선")}`, "http://localhost");
const kst = (time: string) => Date.parse(`2026-12-01T${time}+09:00`);
const empty = () => Response.json({ errorMessage: { code: "INFO-000" }, realtimePositionList: [] });

describe("2호선 실시간 중계", () => {
  it("키가 없으면 상류 호출 없이 시간표 폴백 상태를 돌려준다", async () => {
    const fetchUpstream = vi.fn<typeof fetch>();
    const handle = createSubwayPositionHandler({ fetchUpstream });
    expect(await (await handle(url, "GET")).json()).toEqual({ status: "unavailable", reason: "unconfigured" });
    expect(fetchUpstream).not.toHaveBeenCalled();
  });

  it("동시 요청과 85초 캐시를 공유하고 01:00~05:30에는 상류 호출을 쉬어 간다", async () => {
    let time = kst("00:58:00");
    const fetchUpstream = vi.fn<typeof fetch>(async () => empty());
    const handle = createSubwayPositionHandler({ apiKey: "fixture", now: () => time, fetchUpstream });
    const first = await Promise.all([handle(url, "GET"), handle(url, "GET")]);
    expect(await first[0].json()).toEqual({ status: "ok", trains: [] });
    expect(first[1].headers.get("cache-control")).toBe("no-store");
    time += 84_999;
    await handle(url, "GET");
    expect(fetchUpstream).toHaveBeenCalledTimes(1);
    time++;
    await handle(url, "GET");
    expect(fetchUpstream).toHaveBeenCalledTimes(2);
    time = kst("01:00:00");
    expect(await (await handle(url, "GET")).json()).toEqual({ status: "unavailable", reason: "off-hours" });
    time = kst("05:29:59");
    await handle(url, "GET");
    expect(fetchUpstream).toHaveBeenCalledTimes(2);
    time = kst("05:30:00");
    await handle(url, "GET");
    expect(fetchUpstream).toHaveBeenCalledTimes(3);
  });

  it.each(["INFO-200", "ERROR-337"])("%s 오류와 정상 빈 배열을 구분하고 상류 메시지를 노출하지 않는다", async (code) => {
    const payload = code === "ERROR-337" ? { code, message: "fixture key in an upstream URL" } : { errorMessage: { code } };
    const fetchUpstream = vi.fn<typeof fetch>(async () => Response.json(payload, { status: code === "ERROR-337" ? 429 : 200 }));
    const handle = createSubwayPositionHandler({ apiKey: "fixture", now: () => kst("18:00:00"), fetchUpstream });
    expect(await (await handle(url, "GET")).json()).toEqual({ status: "unavailable", reason: "upstream", code });
    await handle(url, "GET");
    expect(fetchUpstream).toHaveBeenCalledTimes(1);
  });

  it("Vercel GET 어댑터는 SEOUL_SUBWAY_API_KEY가 없으면 200과 unconfigured 상태를 돌려준다", async () => {
    const previous = process.env.SEOUL_SUBWAY_API_KEY;
    delete process.env.SEOUL_SUBWAY_API_KEY;
    try {
      const response = await GET(new Request(url));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: "unavailable", reason: "unconfigured" });
    } finally {
      if (previous === undefined) delete process.env.SEOUL_SUBWAY_API_KEY;
      else process.env.SEOUL_SUBWAY_API_KEY = previous;
    }
  });
});
