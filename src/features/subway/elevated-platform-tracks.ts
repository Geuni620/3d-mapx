import raw from "./data/elevated-platform-tracks.json?raw";

type Rings = number[][][];
interface StationTracks { rails: Rings[]; approaches: Rings[] }
const data: { stations: Record<string, StationTracks | undefined>; platforms: Record<string, Rings | undefined> } = JSON.parse(raw);

export const elevatedTracksFor = (station: string) => data.stations[station];
export const platformDisplayRings = (osm: string, source: Rings) => data.platforms[osm] ?? source;
