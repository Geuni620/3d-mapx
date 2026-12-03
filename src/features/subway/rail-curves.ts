import type { SubwayCoordinate } from "./osm-subway-network";

type Point=readonly [number,number];
const rad=Math.PI/180;
const radius=6371008.8;

export function calculateCoordinateDistanceMeters(a:Point,b:Point) {
  const dLat=(b[1]-a[1])*rad,dLon=(b[0]-a[0])*rad;
  const h=Math.sin(dLat/2)**2+Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin(dLon/2)**2;
  return radius*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
}

export interface RailCurve {
  points:SubwayCoordinate[];
  /** 시간표가 사용하는 원본 누적거리. 곡선을 넣어도 기존 정차 거리의 의미가 유지된다. */
  measures:number[];
  sourceIndices:number[];
}

function between(a:Point,b:Point,t:number):SubwayCoordinate {
  return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
}

/** 양쪽 직선에 접하는 2차 베지어. 실제 노선의 끝·분기 및 별도로 지정한 정차점은 고정한다. */
export function createRailCurve(path:ReadonlyArray<Point>,locked?:ReadonlySet<string>):RailCurve {
  const points:SubwayCoordinate[]=[],measures:number[]=[],sourceIndices:number[]=[];
  const distances=[0];
  for(let i=1;i<path.length;i++) distances.push(distances[i-1]+calculateCoordinateDistanceMeters(path[i-1],path[i]));
  function add(p:SubwayCoordinate,d:number) {
    if(measures.length && d<=measures[measures.length-1]) return;
    points.push(p);measures.push(d);
  }
  for(let i=0;i<path.length;i++) {
    const center=path[i],previous=path[i-1],next=path[i+1];
    if(previous && next && !locked?.has(center.join(","))) {
      const east=Math.cos(center[1]*rad);
      const incoming=Math.atan2((center[0]-previous[0])*east,center[1]-previous[1]);
      const outgoing=Math.atan2((next[0]-center[0])*east,next[1]-center[1]);
      const angle=Math.abs(Math.atan2(Math.sin(outgoing-incoming),Math.cos(outgoing-incoming)));
      const left=distances[i]-distances[i-1],right=distances[i+1]-distances[i];
      const sine=Math.sin(angle/2);
      const trim=Math.min(80,left*.40,right*.40,12/Math.max(sine,.001));
      if(angle>2.5*rad && angle<155*rad && trim*sine>.24) {
        const start=between(center,previous,trim/left),end=between(center,next,trim/right);
        const count=2*Math.max(2,Math.ceil(angle/(14*rad)),Math.ceil(trim/22));
        for(let j=0;j<=count;j++){
          const t=j/count;
          add(between(between(start,center,t),between(center,end,t),t),distances[i]+trim*(2*t-1));
          if(j===count/2) sourceIndices[i]=points.length-1;
        }
        continue;
      }
    }
    add([center[0],center[1]],distances[i]);sourceIndices[i]=points.length-1;
  }
  return {points,measures,sourceIndices};
}
