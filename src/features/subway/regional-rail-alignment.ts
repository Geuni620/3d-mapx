import type { RegionalLine,RegionalRun } from "../travel-time/regional-lines";
import { calculateCoordinateDistanceMeters, createRailCurve } from "./rail-curves";
import type { SubwayCoordinate as Coord } from "./osm-subway-network";

interface Arm {point:Coord;east:number;north:number}
interface Alignment {center:Coord;east:number;north:number}

// 양방향 원본의 정차점은 선두차 쪽이거나 반대편 선로에 있을 수 있다.
// 호선별 축은 인접 역으로 향하는 선분으로 정하고, 두 방향의 횡방향 차이만 평균한다.
export function regionalStationAxes(line:RegionalLine) {
  const arms=new Map<string,Arm[]>();
  for(const run of line.runs) for(const reverse of [false,true]) {
    if(run.path.length<2) continue;
    const id=reverse?run.to:run.from;
    const start=reverse?run.path.length-1:0,step=reverse?-1:1;
    const point=run.path[start],scale=111320*Math.cos(point[1]*Math.PI/180);
    for(let i=start+step;i>=0 && i<run.path.length;i+=step) {
      const e=(run.path[i][0]-point[0])*scale,n=(run.path[i][1]-point[1])*111320;
      const length=Math.hypot(e,n);
      if(length<35 && i!==0 && i!==run.path.length-1) continue;
      if(length>1) {
        const rows=arms.get(id)??[];rows.push({point,east:e/length,north:n/length});arms.set(id,rows);
      }
      break;
    }
  }
  const axes=new Map<string,Alignment>();
  for(const s of line.stations) {
    const usable=(arms.get(s.id)??[]).filter(a=>calculateCoordinateDistanceMeters(a.point,s.coordinate)<230);
    if(!usable.length) continue;
    let xx=0,xy=0;
    for(const {east,north} of usable){xx+=north*north-east*east;xy+=2*east*north;}
    const angle=Math.atan2(xy,xx)/2,east=Math.sin(angle),north=Math.cos(angle);
    const scale=111320*Math.cos(s.coordinate[1]*Math.PI/180);
    const offset=usable.reduce((v,a)=>v+(a.point[0]-s.coordinate[0])*scale*north-(a.point[1]-s.coordinate[1])*111320*east,0)/usable.length;
    axes.set(s.id,{east,north,center:[s.coordinate[0]+offset*north/scale,s.coordinate[1]-offset*east/111320]});
  }
  return axes;
}

function alignEnd(path:Coord[],axis:Alignment|undefined,straight:number) {
  if(!axis || path.length<2 || straight<2 || calculateCoordinateDistanceMeters(path[0],axis.center)>230) return path;
  const scale=111320*Math.cos(axis.center[1]*Math.PI/180);
  let i=1;
  while(i<path.length-1 && calculateCoordinateDistanceMeters(path[i],path[0])<straight+15) i++;
  const e=(path[i][0]-axis.center[0])*scale,n=(path[i][1]-axis.center[1])*111320;
  const along=e*axis.east+n*axis.north;
  // 갈라지는 지선에는 다른 방향의 공통 접선을 억지로 적용하지 않는다.
  if(Math.abs(along)<Math.hypot(e,n)*.70 || Math.abs(along)<straight*1.08) return [axis.center,...path.slice(1)];
  const k=Math.sign(along)*straight;
  const end:Coord=[axis.center[0]+k*axis.east/scale,axis.center[1]+k*axis.north/111320];
  return [axis.center,end,...path.slice(i)];
}

export function regionalDisplayPath(run:RegionalRun,axes:ReturnType<typeof regionalStationAxes>) {
  const straight=Math.min(58,run.meters*.15);
  const start=alignEnd(run.path,axes.get(run.from),straight);
  const joined=alignEnd([...start].reverse(),axes.get(run.to),straight).reverse();
  return createRailCurve(joined).points;
}
