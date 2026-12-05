import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import { BusNetwork, type PackedBusNetwork, type PackedBusShapes } from "./bus-network";
import { busFile, busShapeFile } from "./bus-test-fixture";
import { loadBusNetwork, loadBusShapes } from "./load-bus-network";
import { haversineMeters } from "./travel-distance";
import type { Coordinate } from "./travel-time-data";

const service = [8, 0, 1439] as [number, number, number];
const stops: PackedBusNetwork["stops"] = [
  [101, "기점", "", 12700000, 3750000], [102, "중간", "", 12702000, 3750000], [103, "종점", "", 12704000, 3750000],
];
const network: PackedBusNetwork = { version: 1, stops, patterns: [
  [0, 1, "01", "순환", [service], [3, 7, 11]],
  [0, 1, "01", "순환", [service], [11, 7, 3]],
] };
const shapes: PackedBusShapes = { version: 1, networkPatterns: 2, networkSha256: "", shapes: [
  [0, [12700000, 3750000, 1000, -100, 1000, 101, 1050, 125, 950, -125], [0, 2, 4]],
] };
const start: Coordinate = [127.02, 37.5], end: Coordinate = [127.04, 37.5];
const path = [[127.02, 37.50001], [127.0305, 37.50126], [127.04, 37.50001]];

it("델타 좌표를 복원하고 두 정류장의 앵커를 포함하는 구간만 운행 순서로 자른다", () => {
  const buses = new BusNetwork(network);
  const search = buses.search(start, false, "DAY", 8);
  const before = search(end)!;
  buses.attachShapes(shapes);
  const after = search(end)!;
  expect(after).toEqual({ ...before, ride: { ...before.ride, shape: "line", path } });
  expect(buses.search(end, true, "DAY", 8)(start)!.ride.path).toEqual(path);
  expect(haversineMeters(after.ride.board.coordinate, after.ride.path[0])).toBeLessThan(2);
  expect(haversineMeters(after.ride.alight.coordinate, after.ride.path.at(-1)!)).toBeLessThan(2);
});

it("노선 ID가 같아도 형상이 없는 반대 방향 패턴은 정류장으로 잇는다", () => {
  const buses = new BusNetwork(network);
  buses.attachShapes(shapes);
  expect(buses.search(end, false, "DAY", 8)(start)!.ride).toMatchObject({ shape: "stops", path: [end, start] });
});

it("망의 패턴 수가 다르면 경고하고 기존 정류장 경로를 반환한다", () => {
  const buses = new BusNetwork(network);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(buses.attachShapes({ ...shapes, networkPatterns: 3 })).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    expect(buses.search(start, false, "DAY", 8)(end)!.ride).toMatchObject({ shape: "stops", path: [start, end] });
  } finally { warn.mockRestore(); }
});

it("서로 다른 두 정류장의 형상이 한 점으로 접힌 구간도 지도에 선으로 남긴다", () => {
  const buses = new BusNetwork(network);
  buses.attachShapes({ ...shapes, shapes: [[0, [12700000, 3750000, 2000, 0, 0, 0], [0, 1, 2]]] });
  expect(buses.search(start, false, "DAY", 8)(end)!.ride).toMatchObject({ shape: "stops", path: [start, end] });
});

it("형상만 내려받지 못해도 버스망은 쓰고 요청을 공유하며 다음 진입에서 재시도한다", async () => {
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(network))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json(shapes));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const buses = await loadBusNetwork();
    expect(fetch).toHaveBeenCalledTimes(1);
    const pending = loadBusShapes();
    expect(loadBusShapes()).toBe(pending);
    expect(await pending).toBe(false);
    expect(buses.search(start, false, "DAY", 8)(end)!.ride.shape).toBe("stops");
    expect(await loadBusShapes()).toBe(true);
    expect(buses.search(start, false, "DAY", 8)(end)!.ride.path).toEqual(path);
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally { fetch.mockRestore(); warn.mockRestore(); }
});

it("커밋된 형상의 SHA-256·패턴 순서·앵커가 실제 서울·경기 버스망과 맞는다", () => {
  const bytes = busFile();
  const raw: PackedBusNetwork = JSON.parse(gunzipSync(bytes).toString());
  const packed: PackedBusShapes = JSON.parse(gunzipSync(busShapeFile()).toString());
  expect(packed.networkSha256).toBe(createHash("sha256").update(bytes).digest("hex"));
  expect(packed.networkPatterns).toBe(raw.patterns.length);
  expect(new Set(packed.shapes.map(([id]) => raw.patterns[id][0]))).toEqual(new Set([0, 1]));
  let previous = -1;
  for (const [id, coords, anchors] of packed.shapes) {
    expect(id).toBeGreaterThan(previous);
    previous = id;
    const calls = raw.patterns[id][5];
    expect(anchors).toHaveLength(calls.length);
    expect(coords.length % 2).toBe(0);
    expect(anchors[0]).toBe(0);
    expect(anchors.at(-1)).toBe(coords.length / 2 - 1);
    let x = 0, y = 0, stop = 0, far = 0, maxGap = 0;
    for (let i = 0; i < coords.length; i += 2) {
      x += coords[i];
      y += coords[i + 1];
      while (stop < calls.length && anchors[stop] === i / 2) {
        const [, , , sx, sy] = raw.stops[calls[stop++] >> 2];
        const gap = haversineMeters([x / 1e5, y / 1e5], [sx / 1e5, sy / 1e5]);
        maxGap = Math.max(maxGap, gap);
        // 1e-5도 양자화로 생길 수 있는 1m 미만 오차를 허용한다.
        if (gap > 81) far++;
      }
    }
    expect(stop).toBe(calls.length);
    expect(maxGap).toBeLessThanOrEqual(321);
    expect(far).toBeLessThanOrEqual(calls.length * 0.1);
  }
});
