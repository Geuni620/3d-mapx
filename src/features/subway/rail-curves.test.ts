import {describe,it,expect} from "vitest";
import {calculateCoordinateDistanceMeters,createRailCurve} from "./rail-curves";
import {createSubwayRouteSampler} from "./subway-route-sampler";
import {operatingLineById} from "./capital-network";
import {boardingFor} from "./station-map-placements";
import {stationArrival,stationApproach} from "./station-arrival";
import {getScheduledServiceFleet} from "./line-2-timetable";
import { Mesh, Vector3 } from "three";
import { MercatorCoordinate } from "maplibre-gl";
import { createSubwayTrainModel } from "./subway-train-model";
import { getSubwayCarElevation } from "./subway-elevation";
import berthJson from "./data/platform-berths.json?raw";
import type {SubwayCoordinate as Point} from "./osm-subway-network";

const bearing=(a:Point,b:Point)=>Math.atan2((b[0]-a[0])*Math.cos(a[1]*Math.PI/180),b[1]-a[1]);
const angle=(a:number,b:number)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)))*180/Math.PI;

describe("선로 곡선과 역사 정차",()=>{
  it("직각을 양쪽 직선에 접하는 곡선으로 바꾸고 시간표 거리·분기점·직선은 보존한다",()=>{
    const path:Point[]=[[127,37],[127.001,37],[127.001,37.001]];
    const c=createRailCurve(path),sampler=createSubwayRouteSampler(path,{closed:false,curve:c})!;
    expect(c.points.length).toBeGreaterThan(5);
    expect(c.points[0]).toEqual(path[0]);expect(c.points.at(-1)).toEqual(path[2]);
    expect(c.measures.at(-1)).toBeCloseTo(calculateCoordinateDistanceMeters(path[0],path[1])+calculateCoordinateDistanceMeters(path[1],path[2]),6);
    for(let i=1;i<c.points.length-1;i++){
      expect(angle(bearing(c.points[i-1],c.points[i]),bearing(c.points[i],c.points[i+1]))).toBeLessThan(12);
      expect(sampler.sample(c.measures[i]).coordinate).toEqual(c.points[i]);
    }
    const displacement=calculateCoordinateDistanceMeters(path[1],c.points[c.sourceIndices[1]]);
    expect(displacement).toBeGreaterThan(1);expect(displacement).toBeLessThan(6.1);
    expect(createRailCurve(path,new Set([path[1].join(",")])).points).toEqual(path);
    expect(createRailCurve([path[0],path[0],path[1]]).points).toEqual(path.slice(0,2));
    expect(createRailCurve([]).points).toEqual([]);
  });
  it("성남역 남·북 인접 구간의 선형이 같은 정차점을 통과하고 승차 장면의 차량 중심선에 맞는다",()=>{
    const line=operatingLineById.get("GTXA")!,station=line.stations.find(s=>s.id==="GTXA:성남")!;
    const center:Point=[station.longitude,station.latitude];
    const arms=line.paths.flatMap(path=>calculateCoordinateDistanceMeters(path[0],center)<.01 ? [path] :
      calculateCoordinateDistanceMeters(path[path.length-1],center)<.01 ? [[...path].reverse()] : []);
    expect(arms).toHaveLength(2);
    expect(angle(bearing(arms[0][1],center),bearing(center,arms[1][1]))).toBeCloseTo(0,2);
    const berth=boardingFor(station),a=berth.rotation*Math.PI/180;
    const rail:Point=[berth.anchor[0]-1.50*Math.sin(a)/(111320*Math.cos(center[1]*Math.PI/180)),
      berth.anchor[1]+1.50*Math.cos(a)/111320];
    const east=111320*Math.cos(center[1]*Math.PI/180),dx=(rail[0]-center[0])*east,dy=(rail[1]-center[1])*111320;
    expect(Math.abs(dx*Math.sin(a)-dy*Math.cos(a))).toBeLessThan(.02);
    expect(dx*Math.cos(a)+dy*Math.sin(a)+berth.noseDistance!).toBeCloseTo(38,2);
    const pose=stationApproach(station,berth)(0);
    expect(pose.x).toBeCloseTo(0);expect(pose.z).toBeCloseTo(0);expect(pose.yaw).toBeCloseTo(0);
  });
  it("진입과 출발에는 문이 닫히고 정차와 승하차가 끝날 때까지 위치가 유지된다",()=>{
    let prev=-Infinity;
    for(let t=0;t<28;t+=.05){
      const v=stationArrival(t);
      expect(v.offset).toBeGreaterThanOrEqual(prev);prev=v.offset;
      if(v.phase==="stopped"){expect(v.speed).toBe(0);expect(v.offset).toBe(0);}
      else expect(v.doors).toBe(0);
    }
    expect(stationArrival(6).doors).toBe(0);
    expect(stationArrival(9).doors).toBe(1);
    expect(stationArrival(21.9).doors).toBe(0);
    expect(stationArrival(33)).toEqual(stationArrival(5));
  });
  it("구의역 양방향 정차에서 10량 모형의 최전방 꼭짓점이 OSM 승강장 끝 횡단면에 닿는다", () => {
    const fleet = getScheduledServiceFleet(Date.parse("2026-11-23T08:00:00+09:00"));
    const model = createSubwayTrainModel({ lineColor: "#00a84d", carCount: 10 });
    const spans = JSON.parse(berthJson).paths;
    for (const [direction, route, nominal, osm] of [
      ["outer-loop", "line-2-service-2404374", "37481.30", "way/628519398"],
      ["inner-loop", "line-2-service-4729409", "11508.10", "way/628519397"],
    ] as const) {
      const train = fleet.find(v => v.direction === direction && v.scheduledStops.some(s => s.station === "구의" && s.arrivalMs && s.departureMs))!;
      const stop = train.scheduledStops.find(s => s.station === "구의" && s.arrivalMs && s.departureMs)!;
      const [, , source, rear, front] = spans[route][nominal] as [number, number, string, number[], number[]];
      expect(source).toBe(osm);
      const parked = train.getState(stop.arrivalMs!);
      expect(parked.speedMetersPerSecond).toBe(0);
      for (const [plane, forward] of [[front, true], [rear, false]] as const) {
        const anchor = MercatorCoordinate.fromLngLat([plane[0], plane[1]]);
        const unit = anchor.meterInMercatorCoordinateUnits();
        let extreme = -Infinity;
        const v = new Vector3();
        parked.carPoses.forEach((pose, i) => {
          const car = model.cars[i];
          const center = MercatorCoordinate.fromLngLat(pose.coordinate);
          car.position.set((center.x - anchor.x) / unit, (anchor.y - center.y) / unit, 0);
          car.rotation.set(getSubwayCarElevation(train.sampler, pose.distanceMeters).pitch, 0, -pose.headingRadians, "ZXY");
          car.scale.setScalar(center.meterInMercatorCoordinateUnits() / unit);
          car.updateMatrixWorld(true);
          car.traverse(child => {
            if (!(child instanceof Mesh)) return;
            const points = child.geometry.getAttribute("position");
            for (let j = 0; j < points.count; j++) {
              v.fromBufferAttribute(points, j).applyMatrix4(child.matrixWorld);
              const along = v.x * Math.sin(plane[2]) + v.y * Math.cos(plane[2]);
              extreme = Math.max(extreme, forward ? along : -along);
            }
          });
        });
        if (forward) expect(extreme).toBeCloseTo(0, 3);
        else expect(extreme).toBeLessThan(0);
      }
      expect(train.getMotion(stop.arrivalMs! - 1000).frontDistanceMeters).toBeLessThan(parked.frontDistanceMeters);
      expect(train.getMotion(stop.departureMs! - 1).frontDistanceMeters).toBe(parked.frontDistanceMeters);
    }
    model.dispose();
  });
});
