import { SEOUL_SUBWAY_OSM_NETWORK, type SubwayCoordinate } from "./osm-subway-network";
import { createElevatedSubwayRoute } from "./subway-elevation";

export const TRACK_BED_DEPTH = .12;
const dangsan = "osm-node-6033312681";
type Surface = { rings: number[][][]; rail: number };
let bridgeRoutes: NonNullable<ReturnType<typeof createElevatedSubwayRoute>>[] | undefined;

/** 당산철교의 10m 고정점은 역의 수평 상판과 만난다. 접속부는 차량과 같은 경사에서 잘라 그린다. */
export function railSurfaces(id: string, rings: number[][][], rail: number, bearing: number): Surface[] {
  if (id !== dangsan) return [{ rings, rail }];
  bridgeRoutes ??= SEOUL_SUBWAY_OSM_NETWORK.serviceRoutes
    .filter(r => r.direction === "outer-loop" || r.direction === "inner-loop")
    .map(r => createElevatedSubwayRoute(2, r.path, true)!);
  const [lon, lat] = rings[0][0];
  const radians = Math.PI / 180;
  const east = 111320 * Math.cos(lat * radians) * Math.sin(bearing);
  const north = 111320 * Math.cos(bearing);
  const along = ([x,y]: number[]) => (x-lon)*east + (y-lat)*north;
  function clip(ring: number[][], at: number, sign: number) {
    const result: number[][] = [];
    let a=ring.at(-1)!;
    for (const b of ring) {
      const u=(along(a)-at)*sign, v=(along(b)-at)*sign;
      if ((u<0)!==(v<0)) {
        const t=u/(u-v);
        result.push([a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1])]);
      }
      if (v>=0) result.push(b);
      a=b;
    }
    return result;
  }
  const positions=rings[0].map(along), start=Math.min(...positions), end=Math.max(...positions);
  const surfaces: Surface[]=[];
  for(let x=start;x<end;x+=3) {
    const sections=rings.map(r=>clip(clip(r.slice(0,-1),x,1),x+3,-1)).filter(r=>r.length>=3);
    if(!sections.length) continue;
    const ring=sections[0];
    const center:SubwayCoordinate=[ring.reduce((s,p)=>s+p[0],0)/ring.length,ring.reduce((s,p)=>s+p[1],0)/ring.length];
    const nearest=bridgeRoutes.map(route=>({route, projection:route.project(center)}))
      .sort((a,b)=>a.projection.offsetMeters-b.projection.offsetMeters)[0];
    surfaces.push({rings:sections.map(r=>[...r,r[0]]),rail:nearest.route.elevationAt(nearest.projection.distanceMeters)});
  }
  return surfaces;
}
