import type { Coordinate } from "./travel-time-data";

export type StreetMode = "walk" | "bike" | "car";
export interface StreetRequest { key: string; mode: StreetMode; from: Coordinate; to: Coordinate }
export type StreetPaths = Record<string, Coordinate[] | null>;

export function streetKey(mode: StreetMode, from: Coordinate, to: Coordinate) {
  return [mode, ...from, ...to].join("/");
}

export async function streetFile(name: string) {
  const response = await fetch(import.meta.env.BASE_URL + "street-network/" + name);
  if (!response.ok) throw new Error("도로 자료를 읽을 수 없습니다.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 31 || bytes[1] !== 139) return bytes.buffer;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
