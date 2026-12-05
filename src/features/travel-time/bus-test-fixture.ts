import { readFileSync } from "node:fs";
import { vi } from "vitest";
import { loadBusNetwork } from "./load-bus-network";

export function busFile() {
  return readFileSync("src/features/travel-time/data/bus-network.json.gz");
}

export function busShapeFile() {
  return readFileSync("src/features/travel-time/data/bus-shapes.json.gz");
}

export async function loadTestBuses() {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new Uint8Array(busFile())));
  try { return await loadBusNetwork(); }
  finally { fetch.mockRestore(); }
}
