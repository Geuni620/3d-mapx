import type { Coordinate, ServiceDay } from "./travel-time-data";
import { BUS_HEADWAYS, TRAVEL_PARAMETERS as P } from "./travel-time-parameters";
import { earthRadius, haversineMeters, radians, walkSeconds } from "./travel-distance";

export interface BusStop { id: string; name: string; arsId?: string; coordinate: Coordinate }
export interface BusDirection { path: Coordinate[]; stops: BusStop[]; approximate: boolean }
export interface BusRide {
  patternIndex?: number; boardIndex?: number; alightIndex?: number;
  routeId: string; routeName: string; routeType: string; region: "seoul" | "gyeonggi";
  board: BusStop; alight: BusStop; stopCount: number; path: Coordinate[]; shape: "stops" | "line";
  waitSeconds: number; rideSeconds: number; headwayMinutes: number | null;
}
export interface BusTrip { ride: BusRide; rideMeters: number; firstWalk: number; lastWalk: number }

type Service = [headway: number | null, firstMinute: number | null, lastMinute: number | null] | null;
export interface PackedBusNetwork {
  version: 1;
  stops: [id: number, name: string, arsId: string, longitudeE5: number, latitudeE5: number][];
  // 경유점 = 정류장 사전 색인 × 4 + 승차(1)·하차(2) 비트. 0인 지점도 거리에 포함한다.
  patterns: [region: 0 | 1, id: number, name: string, type: string, days: Service[], calls: number[]][];
}

export interface PackedBusShapes {
  version: 1;
  networkPatterns: number;
  networkSha256: string;
  shapes: [patternIndex: number, deltas: number[], anchors: number[]][];
}

interface Pattern {
  index: number;
  data: PackedBusNetwork["patterns"][number];
  cumulative: Float64Array;
  regional: boolean;
  speed: number;
  shape?: { coordinates: Int32Array; anchors: number[] };
}
interface Candidate {
  pattern: Pattern;
  start: number;
  end: number;
  walk: number;
  rideMeters: number;
  wait: number;
  headway: number | null;
  seconds: number;
}

const dayIndex = { DAY: 0, SAT: 1, END: 2 };
const cell = (degrees: number) => Math.floor(degrees * 100);
// 정수 격자 좌표는 지구의 경위도 범위에서 겹치지 않는다.
const gridKey = (x: number, y: number) => x * 20000 + y;

function roadSegment(shape: NonNullable<Pattern["shape"]>, board: number, alight: number) {
  const path: Coordinate[] = [];
  for (let i = shape.anchors[board]; i <= shape.anchors[alight]; i++) {
    path.push([shape.coordinates[i * 2] / 1e5, shape.coordinates[i * 2 + 1] / 1e5]);
  }
  // 인접 정류장들이 같은 도로 지점에 투영되면 탑승선이 사라지므로 정류장 선으로 돌린다.
  return path.some(([x, y]) => x !== path[0][0] || y !== path[0][1]) ? path : undefined;
}

function inService(service: NonNullable<Service>, hour: number) {
  const [, first, last] = service;
  if (first === null || last === null) return true;
  const minute = hour * 60;
  return last < first ? minute >= first || minute <= last : minute >= first && minute <= last;
}

export class BusNetwork {
  private stops: BusStop[];
  private grid = new Map<number, number[]>();
  private south = Infinity;
  private north = -Infinity;
  private visits: [Pattern, number][][];
  private patterns: Pattern[] = [];
  /** 붙인 도로 형상 파일의 신원. 이 형상으로 미리 만든 자료(버스 차로)가 지금 버스망과 짝이 맞는지 견주는 데 쓴다. */
  shapeSource?: { network: string; shapes: number; vertices: number };
  private nearbyCache = new WeakMap<Coordinate, { stop: number; walk: number }[]>();

  constructor(raw: PackedBusNetwork) {
    if (raw.version !== 1) throw new Error("지원하지 않는 버스망 형식입니다.");
    this.stops = raw.stops.map(([id, name, ars, x, y]) => ({
      id: String(id), name, arsId: ars || undefined, coordinate: [x / 1e5, y / 1e5],
    }));
    this.visits = this.stops.map(() => []);
    for (const data of raw.patterns) {
      const [, , , type, , calls] = data;
      const regional = ["광역", "광역급행", "직행좌석", "좌석", "공항"].includes(type);
      const speed = regional ? P.regionalBusSpeed : type === "간선" ? P.trunkBusSpeed
        : type === "순환" ? P.circularBusSpeed : P.busSpeed;
      const cumulative = new Float64Array(calls.length);
      const pattern: Pattern = { index: this.patterns.length, data, cumulative, regional, speed: speed.value };
      this.patterns.push(pattern);
      for (let i = 0; i < calls.length; i++) {
        const stop = calls[i] >> 2;
        if (calls[i] & 3) this.visits[stop].push([pattern, i]);
        if (i) cumulative[i] = cumulative[i - 1] +
          haversineMeters(this.stops[calls[i - 1] >> 2].coordinate, this.stops[stop].coordinate);
      }
    }
    this.stops.forEach(({ coordinate: [x, y] }, i) => {
      if (!this.visits[i].length) return;
      this.south = Math.min(this.south, y);
      this.north = Math.max(this.north, y);
      const key = gridKey(cell(x), cell(y));
      const bucket = this.grid.get(key);
      if (bucket) bucket.push(i);
      else this.grid.set(key, [i]);
    });
  }

  attachShapes(raw: PackedBusShapes) {
    if (raw.version !== 1 || raw.networkPatterns !== this.patterns.length) {
      console.warn("버스 형상과 버스망의 버전 또는 패턴 수가 달라 정류장 연결선을 사용합니다.");
      return false;
    }
    let vertices = 0;
    for (const shape of raw.shapes) vertices += shape[1].length / 2;
    this.shapeSource = { network: raw.networkSha256, shapes: raw.shapes.length, vertices };
    for (const [index, deltas, anchors] of raw.shapes) {
      const pattern = this.patterns[index];
      if (!pattern || anchors.length !== pattern.data[5].length) continue;
      // 전체 형상은 정수로 보관하고 검색에 선택된 구간만 경위도 쌍으로 펼친다.
      const coordinates = Int32Array.from(deltas);
      for (let i = 2; i < coordinates.length; i++) coordinates[i] += coordinates[i - 2];
      pattern.shape = { coordinates, anchors };
    }
    return true;
  }

  *vehiclePaths(rides?: readonly BusRide[]) {
    const selections = rides ? rides.flatMap(ride => {
      const pattern = this.patterns[ride.patternIndex ?? -1];
      return pattern ? [{ pattern, ride }] : [];
    }) : this.patterns.map(pattern => ({ pattern, ride: undefined }));
    for (const { pattern, ride } of selections) {
      const [region, , routeName, routeType, days, calls] = pattern.data;
      const shape = ride?.shape === "stops" ? undefined : pattern.shape;
      const coordinates = shape?.coordinates ?? Int32Array.from(calls.flatMap(call =>
        this.stops[call >> 2].coordinate.map(value => Math.round(value * 1e5))));
      const anchor = (i: number) => shape ? shape.anchors[i] : i;
      // 선택 여정의 하차 정류장과 이 방향 차량의 마지막 여객 정류장은 다를 수 있다.
      const lastCall = calls.findLast(call => (call & 2) !== 0) ?? calls.findLast(call => (call & 3) !== 0);
      const destination = lastCall === undefined ? null : this.stops[lastCall >> 2].name;
      yield { coordinates, animate: Boolean(shape || ride), shaped: Boolean(shape), origin: anchor(0), start: anchor(ride?.boardIndex ?? 0), end: anchor(ride?.alightIndex ?? calls.length - 1),
        days, patternIndex:pattern.index, routeName, destination, routeType, region: region ? "gyeonggi" as const : "seoul" as const,
        speed: pattern.speed, regional: pattern.regional };
    }
  }

  /** 승객의 탑승 구간과 관계없이 이 차량이 따르는 방향의 전체 운행 순서를 반환한다. */
  direction(patternIndex: number): BusDirection | null {
    const pattern=this.patterns[patternIndex];
    if (!pattern) return null;
    const calls=pattern.data[5];
    const stops=calls.filter(call=>call & 3).map(call=>this.stops[call >> 2]);
    const road=pattern.shape && roadSegment(pattern.shape,0,calls.length-1);
    return {path:road ?? calls.map(call=>this.stops[call >> 2].coordinate),stops,approximate:!road};
  }

  private nearby(point: Coordinate) {
    const cached = this.nearbyCache.get(point);
    if (cached) return cached;
    const result = [];
    const dy = P.busWalkRadius.value / earthRadius / radians;
    if (point[1] + dy < this.south || point[1] - dy > this.north) return [];
    const dx = dy / Math.cos((Math.abs(point[1]) + dy) * radians);
    for (let x = cell(point[0] - dx); x <= cell(point[0] + dx); x++) {
      for (let y = cell(point[1] - dy); y <= cell(point[1] + dy); y++) {
        for (const stop of this.grid.get(gridKey(x, y)) ?? []) {
          const walk = haversineMeters(point, this.stops[stop].coordinate);
          if (walk <= P.busWalkRadius.value) result.push({ stop, walk });
        }
      }
    }
    this.nearbyCache.set(point, result);
    return result;
  }

  /** 같은 한쪽 끝을 공유하는 모든 역에 대해 한 번만 순방향(접근) 또는 역방향(이그레스)으로 탐색한다. */
  search(point: Coordinate, reverse: boolean, day: ServiceDay, hour: number) {
    const best = new Map<number, Candidate>();
    const step = reverse ? -1 : 1;
    for (const { stop, walk } of this.nearby(point)) {
      for (const [pattern, i] of this.visits[stop]) {
        const [, , , , days, calls] = pattern.data;
        const service = days[dayIndex[day]];
        if (!(calls[i] & (reverse ? 2 : 1)) || !service || !inService(service, hour)) continue;
        const headway = service[0];
        const fallback = BUS_HEADWAYS[day][pattern.regional ? 1 : 0];
        const wait = (headway ?? fallback.value) * 60 * P.busWaitRatio.value;
        const base = walkSeconds(walk) + wait;
        for (let j = i + step; j >= 0 && j < calls.length; j += step) {
          if (!(calls[j] & (reverse ? 1 : 2))) continue;
          const target = calls[j] >> 2;
          if (target === stop) continue;
          const rideMeters = Math.abs(pattern.cumulative[j] - pattern.cumulative[i]);
          if (!rideMeters) continue;
          const seconds = base + rideMeters * 3.6 / pattern.speed;
          if (seconds < (best.get(target)?.seconds ?? Infinity)) {
            best.set(target, { pattern, start: Math.min(i, j), end: Math.max(i, j),
              walk, wait, rideMeters, seconds, headway });
          }
        }
      }
    }
    return (other: Coordinate): BusTrip | null => {
      if (!best.size || (point[0] === other[0] && point[1] === other[1])) return null;
      let winner: Candidate | undefined;
      let otherWalk = 0;
      let total = Infinity;
      for (const { stop, walk } of this.nearby(other)) {
        const candidate = best.get(stop);
        if (candidate && candidate.seconds + walkSeconds(walk) < total) {
          total = candidate.seconds + walkSeconds(walk);
          winner = candidate;
          otherWalk = walk;
        }
      }
      if (!winner) return null;
      const { pattern, start, end, wait, headway, rideMeters } = winner;
      const [region, id, name, type, , calls] = pattern.data;
      const segment = calls.slice(start, end + 1);
      const road = pattern.shape && roadSegment(pattern.shape, start, end);
      const ride: BusRide = {
        patternIndex: pattern.index, boardIndex: start, alightIndex: end,
        routeId: String(id), routeName: name, routeType: type, region: region ? "gyeonggi" : "seoul",
        board: this.stops[calls[start] >> 2], alight: this.stops[calls[end] >> 2],
        stopCount: segment.slice(1).filter(code => code & 3).length,
        path: road ?? segment.map(code => this.stops[code >> 2].coordinate),
        shape: road ? "line" : "stops",
        headwayMinutes: headway, waitSeconds: wait, rideSeconds: rideMeters * 3.6 / pattern.speed,
      };
      return { ride, rideMeters, firstWalk: reverse ? otherWalk : winner.walk, lastWalk: reverse ? winner.walk : otherWalk };
    };
  }
}
