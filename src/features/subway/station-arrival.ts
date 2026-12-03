import type { CapitalStation } from "./capital-network";
import { operatingLineById } from "./capital-network";
import type { StationPlacement } from "./station-map-placements";

const runIn=72,runOut=72;
export const ARRIVAL_CYCLE=28;
export function stationArrival(seconds:number) {
  const t=((seconds%ARRIVAL_CYCLE)+ARRIVAL_CYCLE)%ARRIVAL_CYCLE;
  const clamp=(v:number)=>Math.max(0,Math.min(1,v));
  if(t<6) {
    const left=1-t/6;
    return {phase:"arriving" as const,offset:-runIn*left*left,speed:2*runIn*left/6,doors:0,boardingTime:0};
  }
  if(t<22) {
    const at=t-6;
    return {phase:"stopped" as const,offset:0,speed:0,doors:Math.min(clamp((at-.65)/1.05),clamp((14.7-at)/1.15)),boardingTime:at};
  }
  const gone=(t-22)/6;
  return {phase:"departing" as const,offset:runOut*gone*gone,speed:2*runOut*gone/6,doors:0,boardingTime:16};
}

/** 지도에 표시한 같은 호선의 선분을 승차 장면의 가로·세로 미터 좌표로 옮긴다. */
export function stationApproach(s:CapitalStation,berth:StationPlacement) {
  const angle=berth.rotation*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
  const east=111320*Math.cos(berth.anchor[1]*Math.PI/180);
  const radius=90,step=2;
  type XY=[number,number];
  const local=(p:number[]):XY=>{
    const x=(p[0]-berth.anchor[0])*east,z=(berth.anchor[1]-p[1])*111320;
    return [x*cos-z*sin,x*sin+z*cos];
  };
  const segments:[XY,XY][]=[];
  for(const path of operatingLineById.get(s.line)!.paths) {
    let a=local(path[0]);
    for(let i=1;i<path.length;i++){
      const b=local(path[i]);
      if(Math.min(a[0],b[0])<=radius && Math.max(a[0],b[0])>=-radius &&
        Math.min(a[1],b[1])<50 && Math.max(a[1],b[1])> -50 && Math.abs(b[0]-a[0])>.01) segments.push([a,b]);
      a=b;
    }
  }
  const centerZ=-1.50,table=new Float64Array(2*radius/step+1).fill(centerZ);
  for(const sign of [-1,1]) {
    let last=centerZ;
    for(let d=step;d<=radius;d+=step){
      const x=d*sign;
      let best=Infinity,z=last;
      for(const [a,b] of segments) {
        const f=(x-a[0])/(b[0]-a[0]);
        if(f<0 || f>1) continue;
        const lateral=a[1]+f*(b[1]-a[1]);
        const diff=Math.abs(lateral-last);
        if(diff<best && diff<12) {best=diff;z=lateral;}
      }
      last=z;
      // 정차 중에는 대차 양쪽이 모두 승강장과 평행하게 놓인다.
      const blend=Math.max(0,Math.min(1,(d-12)/24));
      table[(x+radius)/step]=centerZ+(z-centerZ)*blend*blend*(3-2*blend);
    }
  }
  function lateral(x:number) {
    const i=Math.max(0,Math.min(table.length-1,(x+radius)/step)),j=Math.floor(i);
    return table[j]+(table[Math.min(j+1,table.length-1)]-table[j])*(i-j);
  }
  return (offset:number)=>{
    const yaw=-Math.atan2(lateral(offset+6.9)-lateral(offset-6.9),13.8);
    return {x:offset-centerZ*Math.sin(yaw),z:lateral(offset)-centerZ*Math.cos(yaw),yaw};
  };
}
