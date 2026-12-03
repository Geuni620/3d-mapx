import { describe, expect, it } from "vitest";
import { SEOUL_SUBWAY_OSM_NETWORK, type SubwayCoordinate } from "./osm-subway-network";
import { createElevatedSubwayRoute } from "./subway-elevation";
import { solidsForStation, stationById } from "./station-map-geometry";
import { stationFacilities } from "./station-facilities";
import { stationMapLevel } from "./station-map-level";
import { sampleSubwayRouteChordPose } from "./subway-route-sampler";
import { SUBWAY_TRAIN_BOGIE_OFFSET_METERS } from "./subway-train-dimensions";
import shellIndex from "./data/elevated-station-shells.json";
import pairedTracks from "./data/elevated-platform-tracks.json";

type Point = [number, number];
const side = (a:Point,b:Point,c:Point) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);

function inside(point:Point, ring:Point[]) {
  let yes=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const a=ring[j],b=ring[i];
    if ((a[1]>point[1]) !== (b[1]>point[1]) && point[0] < (b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0]) yes=!yes;
  }
  return yes;
}

function overlaps(rect:Point[], rings:Point[][]) {
  for(const ring of rings) for(let i=1;i<ring.length;i++) {
    const a=ring[i-1],b=ring[i];
    for(let j=0;j<4;j++) {
      const c=rect[j],d=rect[(j+1)%4];
      if(side(a,b,c)*side(a,b,d)<0 && side(c,d,a)*side(c,d,b)<0) return true;
    }
  }
  return rect.some(p=>inside(p,rings[0]) && !rings.slice(1).some(hole=>inside(p,hole))) || inside(rings[0][0],rect);
}

const loops = SEOUL_SUBWAY_OSM_NETWORK.serviceRoutes
  .filter(route => route.direction === "inner-loop" || route.direction === "outer-loop")
  .map(route => ({ direction: route.direction, sampler: createElevatedSubwayRoute(2, route.path, true)! }));

// 줌 15.9부터 열차가 나타나고, 줌 17에서 역사가 상세 형상으로 바뀐다.
const cases = Object.keys(pairedTracks.stations).flatMap(id => [
  { id, label: "단순", detailed: false },
  { id, label: "상세", detailed: true },
]);

describe("고가역의 열차 통과 공간",()=>{
  it.each(cases)("$id $label 형상에서 내·외선의 차체와 집전장치가 역사 양 끝을 통과한다", ({ id, detailed }) => {
    const station=stationById.get(id)!;
    const east=111320*Math.cos(station.latitude*Math.PI/180);
    const local=([lng,lat]:number[]):Point=>[(lng-station.longitude)*east,(lat-station.latitude)*111320];
    const stations=id==="osm-node-5933687362" ? [station,stationById.get("osm-node-6046634585")!] : [station];
    const features = stations.flatMap(s => solidsForStation(s, detailed));
    const solids=features.map(f=>({
      ...f.properties,rings:f.geometry.coordinates.map(r=>r.map(local)),
    }));
    const platformVertices = stationFacilities(id).flatMap(f =>
      f.properties.kind === "platform" && f.geometry.type === "Polygon" ? f.geometry.coordinates[0] : []);
    const solidVertices = new Map<string, number[]>();
    for (const feature of features) {
      for (const ring of feature.geometry.coordinates) {
        for (const point of ring) solidVertices.set(point.join(","), point);
      }
    }
    expect(platformVertices.length).toBeGreaterThan(0);
    expect(solidVertices.size).toBeGreaterThan(0);
    expect(loops).toHaveLength(2);
    for (const { direction, sampler } of loops) {
      const center = sampler.project([station.longitude, station.latitude]).distanceMeters;
      const project = (point: number[]) => {
        const distance = sampler.project(point as SubwayCoordinate).distanceMeters;
        // 순환선의 거리 원점을 걸치는 역사도 한 구간으로 검사한다.
        return distance - Math.round((distance - center) / sampler.totalDistanceMeters) * sampler.totalDistanceMeters;
      };
      const platform = platformVertices.map(project);
      const extent = Array.from(solidVertices.values(), project);
      // 승강장 전후 26 m 밖의 외벽이나 접속 상판도 실제 형상이 끝나는 곳까지 포함한다.
      const low = Math.min(Math.min(...platform) - 26, ...extent);
      const high = Math.max(Math.max(...platform) + 26, ...extent);
      expect(high - low).toBeGreaterThan(190);
      const collisions=new Set<string>();
      const steps = Math.ceil((high - low) / 1.5);
      for (let step = 0; step <= steps; step++) {
        const d = low + (high - low) * step / steps;
        const pose=sampleSubwayRouteChordPose(sampler,d,SUBWAY_TRAIN_BOGIE_OFFSET_METERS), [x,y]=local(pose.coordinate);
        const dx=Math.sin(pose.headingRadians),dy=Math.cos(pose.headingRadians),rail=sampler.elevationAt!(d);
        for(const [halfWidth,base,top] of [[1.55,.26,3.88],[.88,3.88,4.87]]) {
          const sweep:Point[]=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>
            [x+i*halfWidth*dy+j*.78*dx,y-i*halfWidth*dx+j*.78*dy]);
          for(const part of solids) if (part.top>rail+base && part.base<rail+top && overlaps(sweep,part.rings)) {
            collisions.add(part.part);
          }
        }
      }
      expect([...collisions],station.name+" "+direction).toEqual([]);
    }
  });

  it("건대입구의 동일 외곽을 두 호선에서 열린 외벽과 궤도 위 지붕으로 읽는다",()=>{
    for(const id of ["osm-node-5933687362","osm-node-6046634585"]) {
      const solids=solidsForStation(stationById.get(id)!,false);
      expect(solids.some(s=>s.properties.part==="building:way/628519406")).toBe(false);
      expect(solids.filter(s=>s.properties.part.startsWith("station-wall:way/628519406:")).length).toBeGreaterThan(1);
      const roof=solids.find(s=>s.properties.part==="station-roof:way/628519406");
      expect(roof!.properties.base-stationMapLevel("osm-node-5933687362").rail).toBeGreaterThan(5);
    }
  });

  it("기본 건물을 대체하는 모든 외곽은 같은 위치에 지붕과 실체 외벽을 가진다",()=>{
    for(const {osm,station,bounds} of shellIndex) {
      const level=stationMapLevel(station);
      expect(level.elevated,osm).toBe(true);
      const solids=solidsForStation(stationById.get(station)!,false);
      const roof=solids.find(f=>f.properties.part==="station-roof:"+osm)!;
      const walls=solids.filter(f=>f.properties.part.startsWith("station-wall:"+osm+":"));
      expect(walls.length,osm).toBeGreaterThan(0);
      expect(roof.properties.base,osm).toBeGreaterThan(level.rail+5);
      const ring=roof.geometry.coordinates[0],xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1]);
      expect([Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],osm).toEqual(bounds);
    }
  });
});
