// 버스 차로 자료 조각(public/ground-tiles/bus-lanes/<x>-<y>.json.gz)의 형식. 만드는 스크립트와 읽는 워커가 같은 코드를 쓴다.
// 조각은 바닥 자료와 같은 웹 메르카토르 14단계 타일 한 칸이고, 그 칸을 지나는 노선 토막마다 차로를 따라가는 선을 싣는다.
// 선의 점마다 노선 모양을 따라온 거리(버스의 위치를 정하는 값)를 함께 적어, 그 거리로 차로 위의 자리를 바로 찾는다.
// 스크립트가 Node에서 이 파일을 그대로 불러 쓰므로 다른 모듈을 들이지 않는다.

export const LANE_TILE_ZOOM = 14;
/** 토막마다 조각 경계 밖으로 더 싣는 길이(m, 노선을 따라 잰 거리). 경계 근처의 버스는 양쪽 조각 어디서나 제 자리를 찾는다. */
export const LANE_OVERLAP = 40;
/** 어떤 버스 노선 모양으로 만든 자료인지. 버스망이 바뀌면 노선 번호와 거리가 달라지므로 읽는 쪽이 이 값을 견준다. */
export interface LaneSource { network: string; shapes: number; vertices: number }
/** 조각 한 변을 나눈 칸 수. 서울 위도에서 한 칸이 약 3cm다. */
const UNITS = 65536;
/** 거리를 적는 단위(m). */
const STAMP = 0.1;
const SCALE = 2 ** LANE_TILE_ZOOM;
/** 버스의 방향을 잴 때 앞뒤로 보는 거리(m). 그 사이에 자리가 거의 움직이지 않으면 다음 값으로 넓혀 본다. */
const AHEAD = [2.5, 8, 24];
/** 앞뒤 자리가 이보다(m) 가까우면 그 방향을 믿지 않는다. 받은 노선 모양이 제자리에서 맴도는 곳에서 버스가 빙빙 돌지 않게 한다. */
const FIRM = 1.2;
const here: [number, number] = [0, 0], behind: [number, number] = [0, 0], ahead: [number, number] = [0, 0];

/**
 * 노선 토막 하나: 노선 번호(버스망의 patternIndex), 첫 점의 거리, 거리의 차이들, 좌표의 차이들, 앞지르기 표시(값, 이어진 점 수, …).
 * 앞지르기 표시는 2판부터 싣는다. 없는 자료(1판)는 앞지를 수 있는 곳이 없는 것으로 읽는다.
 */
type PackedStretch = [pattern: number, start: number, stamps: number[], coords: number[], pass?: number[]];
export interface PackedLaneTile { v: 1 | 2; p: PackedStretch[] }

/**
 * stamps는 점마다의 거리(m), points는 0~1의 웹 메르카토르 좌표 [x0, y0, …]다.
 * pass는 점마다 그 점부터 다음 점까지 앞지르기를 시작해도 되는 쪽이다(1 왼쪽, -1 오른쪽, 0 없음).
 */
export function packStretch(x: number, y: number, pattern: number, stamps: ArrayLike<number>, points: ArrayLike<number>, pass: ArrayLike<number>): PackedStretch {
  const steps: number[] = [], coords: number[] = [], runs: number[] = [], start = Math.round(stamps[0] / STAMP);
  let ps = start, pu = 0, pv = 0;
  for (let i = 0; i < stamps.length; i++) {
    const s = Math.round(stamps[i] / STAMP), u = Math.round((points[i * 2] * SCALE - x) * UNITS), v = Math.round((points[i * 2 + 1] * SCALE - y) * UNITS);
    if (i) steps.push(s - ps);
    coords.push(u - pu, v - pv);
    // 표시는 길게 이어지므로 값과 이어진 점 수로 적는다.
    if (runs.length && runs[runs.length - 2] === pass[i]) runs[runs.length - 1]++; else runs.push(pass[i], 1);
    ps = s; pu = u; pv = v;
  }
  return [pattern, start, steps, coords, runs];
}

/** 풀어 놓은 조각. 토막 k의 점은 starts[k]부터 starts[k + 1] - 1까지다. */
export interface LaneTile {
  patterns: Int32Array; starts: Uint32Array;
  /** 점마다의 거리(m)와 자리. 자리는 받은 원점과 축척으로 옮긴 좌표다. */
  stamps: Float32Array; points: Float32Array;
  /** 점마다 그 점부터 다음 점까지 앞지르기를 시작해도 되는 쪽(1 왼쪽, -1 오른쪽, 0 없음). */
  pass: Int8Array;
}

/** 차로 위의 자리와 방향, 그 자리에서 앞지르기를 시작해도 되는 쪽. */
export interface LanePose { x: number; y: number; dx: number; dy: number; pass: number }

/** 좌표는 (웹 메르카토르 좌표 - origin) / meter로 옮겨 적는다. 버스 레이어가 쓰는 좌표와 맞추려는 것이다. */
export function unpackLaneTile(x: number, y: number, tile: PackedLaneTile, originX: number, originY: number, meter: number): LaneTile {
  let total = 0;
  for (const stretch of tile.p) total += stretch[3].length / 2;
  const out: LaneTile = { patterns: new Int32Array(tile.p.length), starts: new Uint32Array(tile.p.length + 1), stamps: new Float32Array(total), points: new Float32Array(total * 2), pass: new Int8Array(total) };
  let at = 0;
  tile.p.forEach(([pattern, start, steps, coords, runs = []], k) => {
    out.patterns[k] = pattern; out.starts[k] = at;
    for (let r = 0, to = at; r + 1 < runs.length; r += 2) { out.pass.fill(runs[r], to, to + runs[r + 1]); to += runs[r + 1]; }
    let s = start, u = 0, v = 0;
    for (let i = 0; i * 2 < coords.length; i++) {
      if (i) s += steps[i - 1];
      u += coords[i * 2]; v += coords[i * 2 + 1];
      out.stamps[at] = s * STAMP;
      out.points[at * 2] = ((x + u / UNITS) / SCALE - originX) / meter; out.points[at * 2 + 1] = ((y + v / UNITS) / SCALE - originY) / meter;
      at++;
    }
  });
  out.starts[tile.p.length] = at;
  return out;
}

/** 토막 k가 노선 위 거리 distance(m)를 덮는지. */
export function stretchCovers(tile: LaneTile, k: number, distance: number) {
  const first = tile.starts[k], last = tile.starts[k + 1] - 1;
  return last > first && distance >= tile.stamps[first] && distance <= tile.stamps[last];
}

/**
 * 토막 k에서 노선 모양을 distance(m)만큼 따라온 자리를 out에 적는다. 토막이 그 거리를 덮지 않으면 false다.
 * 방향은 그 자리 앞뒤로 조금 떨어진 두 점을 이은 쪽이다. 꺾이는 점에서 방향이 한 번에 돌지 않는다.
 */
export function stretchPoint(tile: LaneTile, k: number, distance: number, out: LanePose) {
  const first = tile.starts[k], last = tile.starts[k + 1] - 1, { stamps, points } = tile;
  if (!stretchCovers(tile, k, distance)) return false;
  const at = (d: number, into: [number, number]) => {
    let low = first, high = last;
    while (high - low > 1) { const mid = (low + high) >>> 1; if (stamps[mid] <= d) low = mid; else high = mid; }
    const span = stamps[high] - stamps[low], t = span > 0 ? Math.min(1, Math.max(0, (d - stamps[low]) / span)) : 0;
    into[0] = points[low * 2] + (points[high * 2] - points[low * 2]) * t; into[1] = points[low * 2 + 1] + (points[high * 2 + 1] - points[low * 2 + 1]) * t;
    return low;
  };
  const low = at(distance, here);
  let dx = 0, dy = 0, length = 0;
  for (const reach of AHEAD) {
    at(Math.max(stamps[first], distance - reach), behind); at(Math.min(stamps[last], distance + reach), ahead);
    dx = ahead[0] - behind[0]; dy = ahead[1] - behind[1]; length = Math.hypot(dx, dy);
    if (length >= FIRM) break;
  }
  // 넓혀 봐도 앞뒤 자리가 한 점에 모이면(종점처럼 버스가 서 있는 곳) 그 구간이 놓인 방향을 쓴다.
  if (length < 1e-3) { dx = points[low * 2 + 2] - points[low * 2]; dy = points[low * 2 + 3] - points[low * 2 + 1]; length = Math.hypot(dx, dy); }
  if (length < 1e-6) return false;
  out.x = here[0]; out.y = here[1]; out.dx = dx / length; out.dy = dy / length; out.pass = tile.pass[low];
  return true;
}
