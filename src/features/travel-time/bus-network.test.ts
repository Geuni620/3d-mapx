import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { BusNetwork, type PackedBusNetwork } from "./bus-network";
import { getBusNetwork, loadBusNetwork } from "./load-bus-network";
import { BUS_HEADWAYS } from "./travel-time-parameters";
import type { Coordinate } from "./travel-time-data";

const encoded = execFileSync("python3", ["scripts/test-bus-parser.py"], { encoding: "utf8" });
const raw = JSON.parse(encoded) as PackedBusNetwork;
const point = (x: number): Coordinate => [x, 37.5];
const line = new BusNetwork({ ...raw, patterns: raw.patterns.filter(p => p[1] === 1) });
const loop = new BusNetwork({ ...raw, patterns: raw.patterns.filter(p => p[1] === 2) });

describe("공식 파일과 같은 XLSX → 정류장 사전 → 버스 승차", () => {
  it("순번으로 정렬하고 선행 0, 경유 좌표, 승하차 가능한 정류장 수를 보존한다", () => {
    const ride = line.search(point(127), false, "DAY", 8)(point(127.04))!.ride;
    expect(ride).toMatchObject({ routeName: "0017", board: { id: "101", arsId: "01001" }, alight: { id: "103" },
      stopCount: 1, path: [point(127), point(127.02), point(127.04)], headwayMinutes: 12, waitSeconds: 360 });
    expect(line.search(point(127.02), false, "DAY", 8)(point(127.04))).toBeNull();
    expect(line.search(point(127), false, "DAY", 8)(point(127.02))).toBeNull();
  });

  it("상류·회차점 너머는 승차 한 번으로 갈 수 없고 역방향 검색도 실제 운행 순서를 반환한다", () => {
    expect(line.search(point(127.04), false, "DAY", 8)(point(127))).toBeNull();
    expect(line.search(point(127), false, "DAY", 8)(point(127.06))).toBeNull();
    expect(line.search(point(127.06), true, "DAY", 8)(point(127.04))!.ride)
      .toMatchObject({ board: { id: "103" }, alight: { id: "104" } });
  });

  it("순환의 재방문 정류장은 하차할 수 있고 종점에서 다음 바퀴로 자동 연결하지 않는다", () => {
    expect(loop.search(point(127.06), false, "DAY", 8)(point(127.04))!.ride.path)
      .toEqual([point(127.06), point(127), point(127.04)]);
    expect(loop.search(point(127), false, "DAY", 8)(point(127.06))).toBeNull();
  });

  it("배차 누락 시 유형·요일 대기를 대용하고 운행일이나 시간대 밖에서는 제외한다", () => {
    expect(line.search(point(127), false, "SAT", 13)(point(127.04))!.ride)
      .toMatchObject({ headwayMinutes: null, waitSeconds: BUS_HEADWAYS.SAT[0].value * 30 });
    expect(line.search(point(127), false, "END", 13)(point(127.04))).toBeNull();
    expect(line.search(point(127), false, "DAY", 23)(point(127.04))).toBeNull();
  });
});

it("첫 호출까지 망을 비워 두고 요청을 공유하며 다운로드 실패 후 재시도한다", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(new Uint8Array(gzipSync(encoded))));
  try {
    expect(getBusNetwork()).toBeUndefined();
    const pending = loadBusNetwork();
    expect(loadBusNetwork()).toBe(pending);
    await expect(pending).rejects.toThrow();
    expect(getBusNetwork()).toBeUndefined();
    const loaded = await loadBusNetwork();
    expect(loaded).toBe(getBusNetwork());
    expect(await loadBusNetwork()).toBe(loaded);
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally { fetch.mockRestore(); }
});
