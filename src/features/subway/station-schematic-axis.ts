import raw from "./data/schematic-station-axes.json";

type Coord = [number, number];
interface Reference { longitude: number; latitude: number }
type CurvePoints = ReadonlyArray<readonly number[]>;
interface Axis { bearing: number; points?: CurvePoints }
const axes: Record<string, Axis | undefined> = raw.stations;
export const schematicAxisFor = (stationId: string) => axes[stationId];
export const schematicCurveStep = raw.stepMeters;
const radians = Math.PI / 180;

/** 양방향 선로의 공통 곡선을 원래 역점 기준 동·북 미터로 보간한다. */
export function schematicCurveFrame(points: CurvePoints, along: number) {
  const u = along / schematicCurveStep + (points.length - 1) / 2;
  const i = Math.max(0, Math.min(points.length - 2, Math.floor(u)));
  const a = points[i], b = points[i + 1], t = u - i;
  const previous = points[Math.max(0, i - 1)], next = points[Math.min(points.length - 1, i + 2)];
  const h0 = Math.atan2(b[0] - previous[0], b[1] - previous[1]);
  const h1 = Math.atan2(next[0] - a[0], next[1] - a[1]);
  const turn = Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0));
  return { east: a[0] + t * (b[0] - a[0]), north: a[1] + t * (b[1] - a[1]),
    heading: h0 + turn * Math.max(0, Math.min(1, t)) };
}

export function schematicCurvePoint(station: Reference, frame: ReturnType<typeof schematicCurveFrame>, lateral = 0): Coord {
  return [
    station.longitude + (frame.east + lateral * Math.cos(frame.heading)) / (111320 * Math.cos(station.latitude * radians)),
    station.latitude + (frame.north - lateral * Math.sin(frame.heading)) / 111320,
  ];
}
