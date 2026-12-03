import raw from "./data/station-public-metrics.json?raw";
export { registeredPlatforms, platformLevelText } from "./registered-platforms";

export interface PublicEntrance {
  width: number | null;
  type: string;
  year: number | null;
  manager: string;
}

interface StationMetrics {
  totalArea?: number | null;
  levels?: string;
  exitCount?: number | null;
  hallArea?: number | null;
  platformArea?: number | null;
  entrances?: Record<string, PublicEntrance>;
}

export const publicMetrics: {
  asOf: string;
  sources: Record<"operations" | "areas" | "exits", {source:string; rows:number; sha256:string}>;
  stations: Record<string, StationMetrics | undefined>;
} = JSON.parse(raw);

export function publicEntrance(stations: string[], ref: string) {
  const rows = stations.flatMap(id => {
    const row = publicMetrics.stations[id]?.entrances?.[ref];
    return row ? [row] : [];
  });
  const first = rows[0];
  if (first && rows.every(row=>row.width===first.width && row.type===first.type && row.manager===first.manager && row.year===first.year)) return first;
}

