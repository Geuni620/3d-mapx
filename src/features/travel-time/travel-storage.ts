import type { TravelEndpoint } from "./travel-route";

export interface SavedTrip {
  id: string;
  origin: TravelEndpoint;
  destination: TravelEndpoint;
  originLabel: string;
  destinationLabel: string;
  updatedAt: number;
}

export interface SaveTripInput {
  origin: TravelEndpoint;
  destination: TravelEndpoint;
  originLabel: string;
  destinationLabel: string;
}

const RECENT_STORAGE_KEY = "3d-mapx:travel-recents:v1";
const CANDIDATE_STORAGE_KEY = "3d-mapx:travel-candidates:v1";
const MAX_RECENT_TRIPS = 6;
export const MAX_CANDIDATES = 4;

// 사생활 보호 모드나 테스트 환경에서는 localStorage 접근 자체가 예외를 던질 수 있다.
function getStorage(): Storage | undefined {
  try {
    return typeof window !== "undefined" ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}

export function endpointKey(endpoint: TravelEndpoint): string {
  if (endpoint.kind === "station") return `s:${endpoint.complex}`;
  return `p:${endpoint.coordinate[1].toFixed(5)}_${endpoint.coordinate[0].toFixed(5)}`;
}

export function tripKey(origin: TravelEndpoint, destination: TravelEndpoint): string {
  return `${endpointKey(origin)}->${endpointKey(destination)}`;
}

function isValidEndpoint(value: unknown): value is TravelEndpoint {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.kind === "station") {
    return typeof candidate.complex === "string" && candidate.complex.length > 0;
  }
  if (candidate.kind === "point") {
    if (!Array.isArray(candidate.coordinate) || candidate.coordinate.length !== 2) return false;
    const [lon, lat] = candidate.coordinate;
    if (typeof lon !== "number" || typeof lat !== "number") return false;
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) return false;
    return candidate.label === undefined || typeof candidate.label === "string";
  }
  return false;
}

function parseSavedTrips(raw: string | null, limit: number): SavedTrip[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: SavedTrip[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const entry = item as Record<string, unknown>;
      if (!isValidEndpoint(entry.origin) || !isValidEndpoint(entry.destination)) continue;
      if (typeof entry.originLabel !== "string" || typeof entry.destinationLabel !== "string") continue;
      if (typeof entry.updatedAt !== "number" || !Number.isFinite(entry.updatedAt)) continue;
      const id = tripKey(entry.origin, entry.destination);
      if (seen.has(id)) continue;
      seen.add(id);
      result.push({
        id,
        origin: entry.origin,
        destination: entry.destination,
        originLabel: entry.originLabel,
        destinationLabel: entry.destinationLabel,
        updatedAt: entry.updatedAt,
      });
      if (result.length >= limit) break;
    }
    return result;
  } catch {
    return [];
  }
}

function readRaw(key: string): string | null {
  try {
    return getStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeTrips(key: string, items: SavedTrip[]): SavedTrip[] {
  try {
    getStorage()?.setItem(key, JSON.stringify(items));
  } catch {
    // 저장소 쓰기가 막혀 있어도 메모리 상태는 그대로 반영한다.
  }
  return items;
}

export function loadRecentTrips(): SavedTrip[] {
  return parseSavedTrips(readRaw(RECENT_STORAGE_KEY), MAX_RECENT_TRIPS);
}

export function saveRecentTrip(input: SaveTripInput): SavedTrip[] {
  const id = tripKey(input.origin, input.destination);
  const rest = loadRecentTrips().filter(item => item.id !== id);
  const next: SavedTrip[] = [
    {
      id,
      origin: input.origin,
      destination: input.destination,
      originLabel: input.originLabel,
      destinationLabel: input.destinationLabel,
      updatedAt: Date.now(),
    },
    ...rest,
  ].slice(0, MAX_RECENT_TRIPS);
  return writeTrips(RECENT_STORAGE_KEY, next);
}

export function clearRecentTrips(): SavedTrip[] {
  try {
    getStorage()?.removeItem(RECENT_STORAGE_KEY);
  } catch {
    // 저장소 제거 실패 시에도 화면 목록은 비운다.
  }
  return [];
}

export function loadCandidates(): SavedTrip[] {
  return parseSavedTrips(readRaw(CANDIDATE_STORAGE_KEY), MAX_CANDIDATES);
}

export function addCandidate(input: SaveTripInput): SavedTrip[] {
  const id = tripKey(input.origin, input.destination);
  const current = loadCandidates();
  const existingIndex = current.findIndex(item => item.id === id);
  const entry: SavedTrip = {
    id,
    origin: input.origin,
    destination: input.destination,
    originLabel: input.originLabel,
    destinationLabel: input.destinationLabel,
    updatedAt: Date.now(),
  };
  if (existingIndex >= 0) {
    const next = current.map((item, index) => (index === existingIndex ? entry : item));
    return writeTrips(CANDIDATE_STORAGE_KEY, next);
  }
  if (current.length >= MAX_CANDIDATES) return current;
  return writeTrips(CANDIDATE_STORAGE_KEY, [...current, entry]);
}

export function removeCandidate(id: string): SavedTrip[] {
  const next = loadCandidates().filter(item => item.id !== id);
  return writeTrips(CANDIDATE_STORAGE_KEY, next);
}

export function replaceCandidates(inputs: SaveTripInput[]): SavedTrip[] {
  const seen = new Set<string>();
  const next: SavedTrip[] = [];
  const now = Date.now();
  for (const input of inputs) {
    const id = tripKey(input.origin, input.destination);
    if (seen.has(id)) continue;
    seen.add(id);
    next.push({
      id,
      origin: input.origin,
      destination: input.destination,
      originLabel: input.originLabel,
      destinationLabel: input.destinationLabel,
      updatedAt: now,
    });
    if (next.length >= MAX_CANDIDATES) break;
  }
  return writeTrips(CANDIDATE_STORAGE_KEY, next);
}
