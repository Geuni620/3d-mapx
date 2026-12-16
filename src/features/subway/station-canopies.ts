import raw from "./data/station-canopy-footprints.json?raw";

type Canopy = GeoJSON.Feature<GeoJSON.Polygon, {
  osm:string; exit:string; ref:string; stations:string[]; basis:"node"|"position-width"; height?:number;
}>;

const canopies: GeoJSON.FeatureCollection<GeoJSON.Polygon,Canopy["properties"]> = JSON.parse(raw);
export const canopyByEntrance = new Map(canopies.features.map(f=>[f.properties.exit,f]));
