import structures from "./data/station-structures.json";
import layouts from "./data/line-nine-platform-layouts.json";
import { registeredPlatforms } from "./station-public-metrics";

const surveyed:Record<string,{floor:string;layout:string;depth:number|null;railDepth:number|null}|undefined>=structures;
export const nineLayouts:Record<string,{layout:string;code:string}|undefined>=layouts;
export function stationMapLevel(id:string) {
  const s=surveyed[id], levels=registeredPlatforms.stations[id]?.levels;
  const floor=levels?.length===1 ? levels[0] : undefined;
  const actual=s?.depth!=null ? -s.depth : undefined;
  const elevated=actual!==undefined ? (actual>=4 || (s?.floor==="고가" && actual>0)) : floor!==undefined && floor>1;
  const top=actual!==undefined && actual>0 ? actual : elevated ? (floor!-1)*3.5 : 1.75;
  const rail=actual!==undefined && actual>0 && s?.railDepth!=null ? -s.railDepth : Math.max(.1,top-1.1);
  return {top,rail,elevated,actual,floor,layout:s?.layout || nineLayouts[id]?.layout};
}
