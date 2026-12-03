import raw from "./data/station-canopy-footprints.json?raw";

type Canopy = GeoJSON.Feature<GeoJSON.Polygon, {
  osm:string; exit:string; ref:string; stations:string[]; basis:"node"|"position-width"; height?:number;
}>;

const canopies: GeoJSON.FeatureCollection<GeoJSON.Polygon,Canopy["properties"]> = JSON.parse(raw);
export const canopyByEntrance = new Map(canopies.features.map(f=>[f.properties.exit,f]));

export function canopiesForEntrances(facilities: {properties:{kind:string; osm:string}}[]) {
  const features: Canopy[] = [];
  for (const f of facilities) {
    if (f.properties.kind!=="entrance") continue;
    const canopy=canopyByEntrance.get(f.properties.osm);
    if (canopy) features.push(canopy);
  }
  return {type:"FeatureCollection" as const, features};
}
