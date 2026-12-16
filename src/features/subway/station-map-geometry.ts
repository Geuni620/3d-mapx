import { capitalStations, operatingLineById, type CapitalStation } from "./capital-network";
import { stationFacilities, facilityStationIds } from "./station-facilities";
import { stationMapLevel } from "./station-map-level";
import { publicEntrance, publicMetrics, registeredPlatforms } from "./station-public-metrics";
import { canopyByEntrance } from "./station-canopies";
import { siteForStation } from "./station-sites";
import { photosForStation } from "./station-photographs";
import { platformSides, schematicPlatformSize } from "./station-platform-span";
import { schematicAxisFor, schematicCurveFrame, schematicCurvePoint, schematicCurveStep } from "./station-schematic-axis";
import shellIndex from "./data/elevated-station-shells.json";
import wallRings from "./data/elevated-station-walls.json?raw";
import { elevatedTracksFor, platformDisplayRings } from "./elevated-platform-tracks";
import { railSurfaces, TRACK_BED_DEPTH } from "./station-rail-surface";

type Coord=[number,number];
export type MapBounds=[number,number,number,number];
type Solid=GeoJSON.Feature<GeoJSON.Polygon,{station:string;part:string;base:number;top:number;color:string;facility?:string}>;
export type StationSolids=GeoJSON.FeatureCollection<GeoJSON.Polygon,Solid["properties"]>;
export const STATION_VOLUME_ZOOM=14.3;
export const STATION_DETAIL_ZOOM=17;
export { stationById } from "./capital-network";
const cells=new Map<string,CapitalStation[]>();
const cell=(n:number)=>Math.floor(n*100);
for (const s of capitalStations) {
  const key=cell(s.longitude)+"/"+cell(s.latitude);
  const bucket=cells.get(key) ?? [];
  bucket.push(s);cells.set(key,bucket);
}

export function mapStationsIn(bounds:MapBounds) {
  const [w,s,e,n]=bounds;
  const found:CapitalStation[]=[];
  for(let x=cell(Math.max(w,125));x<=cell(Math.min(e,130));x++) {
    for(let y=cell(Math.max(s,35));y<=cell(Math.min(n,39));y++) {
      for(const station of cells.get(x+"/"+y) ?? []) {
        if(station.longitude>=w && station.longitude<=e && station.latitude>=s && station.latitude<=n) found.push(station);
      }
    }
  }
  return found;
}

const directions=new Map<string,number>();
/** 검토된 도식 역은 같은 호선 승강장 구간 전체의 축을 쓰고, 나머지는 해당 호선의 가장 가까운 선분을 쓴다. */
export function stationBearing(s:CapitalStation) {
  const schematic = schematicAxisFor(s.id);
  if (schematic) return schematic.bearing;
  const cached=directions.get(s.id);
  if(cached!==undefined) return cached;
  const east=111320*Math.cos(s.latitude*Math.PI/180);
  let nearest=Infinity, bearing=0;
  for(const line of operatingLineById.get(s.line)?.paths ?? []) {
    for(let i=1;i<line.length;i++) {
      const a=line[i-1],b=line[i];
      const ax=(a[0]-s.longitude)*east, ay=(a[1]-s.latitude)*111320;
      const dx=(b[0]-a[0])*east,dy=(b[1]-a[1])*111320;
      const len=dx*dx+dy*dy;
      if(len<.04) continue;
      const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/len));
      const d=(ax+t*dx)**2+(ay+t*dy)**2;
      if(d<nearest) {nearest=d;bearing=Math.atan2(dx,dy)*180/Math.PI;}
    }
  }
  directions.set(s.id,bearing);return bearing;
}

const built=new Map<string,Solid[]>();
const shellOwners = new Map(shellIndex.map(shell => [shell.osm, shell.station]));
const shellWalls: Record<string, number[][][][]> = JSON.parse(wallRings);
export function solidsForStation(s:CapitalStation,detailed:boolean) {
  const key=s.id+":"+Number(detailed);
  const cached=built.get(key);
  if(cached) return cached;
  const result:Solid[]=[];
  const a=stationBearing(s)*Math.PI/180, sin=Math.sin(a),cos=Math.cos(a);
  const east=111320*Math.cos(s.latitude*Math.PI/180);
  const metrics=publicMetrics.stations[s.id], register=registeredPlatforms.stations[s.id];
  const site=siteForStation.get(s.id);
  const facilities=stationFacilities(s.id);
  const mappedTracks=elevatedTracksFor(s.id);
  const platforms=facilities.filter(f=>f.properties.kind==="platform" && f.geometry.type==="Polygon");
  const buildings=facilities.filter(f=>f.properties.kind==="building" && f.geometry.type==="Polygon");
  const point:Coord=[s.longitude,s.latitude];
  const curve = !platforms.length && schematicAxisFor(s.id)?.points;
  let platformOffset = 0;
  const lineColor=operatingLineById.get(s.line)!.color;
  const level=stationMapLevel(s.id);
  let facility:string|undefined;
  let lift=0;
  function add(part:string,rings:number[][][],base:number,top:number,color:string) {
    const bottom=Math.max(0,base+lift),upper=top+lift;
    if(upper<=bottom) return;
    const surfaces = mappedTracks && (part==="rail" || part==="approach-deck" || part==="track-deck")
      ? railSurfaces(s.id,rings,level.rail,a) : [{rings,rail:level.rail}];
    for (const surface of surfaces) {
      const adjustment=surface.rail-level.rail;
      result.push({type:"Feature",geometry:{type:"Polygon",coordinates:surface.rings},properties:{
        station:s.id,part,base:Math.max(0,bottom+adjustment),top:upper+adjustment,color,facility}});
    }
  }
  function rect(part:string,x:number,z:number,w:number,d:number,base:number,top:number,color:string,at=point) {
    const ring:Coord[]=[];
    if (curve && at === point) {
      const from = x - w / 2, to = x + w / 2, slices = [from];
      for (let i = Math.floor(from / schematicCurveStep) + 1; i * schematicCurveStep < to; i++) slices.push(i * schematicCurveStep);
      slices.push(to);
      const frames = slices.map(u => schematicCurveFrame(curve, u));
      for (const frame of frames) ring.push(schematicCurvePoint(s, frame, platformOffset + z - d / 2));
      for (const frame of frames.reverse()) ring.push(schematicCurvePoint(s, frame, platformOffset + z + d / 2));
    } else for(const [i,j] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      const u=x+i*w/2,v=z+j*d/2;
      ring.push([at[0]+(sin*u+cos*v)/east,at[1]+(cos*u-sin*v)/111320]);
    }
    ring.push(ring[0]);add(part,[ring],base,top,color);
  }
  const shellModel=site && ["building","elevated","viaduct"].includes(site.kind);
  for(const b of buildings) if(b.geometry.type==="Polygon") {
    const h=b.properties.height ?? (b.properties.levels ? b.properties.levels*3.5 : 5.2);
    const osm=b.properties.osm, owner=shellOwners.get(osm);
    if (owner) {
      // 환승하는 지하 노선에서도 공용 역사 외피는 같은 높이·통과구를 쓴다.
      const { rail } = stationMapLevel(owner);
      const underside = Math.max(rail + 6, h - .36);
      add("station-roof:"+osm,b.geometry.coordinates,underside,underside+.36,"#94a5ab");
      for (const [i, rings] of shellWalls[osm].entries()) {
        add("station-wall:"+osm+":"+i,rings,Math.max(0,rail-.45),underside,"#89999b");
      }
    } else {
      add("building:"+osm,b.geometry.coordinates,level.elevated ? Math.max(0,level.rail-.45) : 0,
        level.elevated ? Math.max(h,level.top+4) : h,"#8b9898");
    }
  }
  for(const p of platforms) if(p.geometry.type==="Polygon") {
    add("platform:"+p.properties.osm,platformDisplayRings(p.properties.osm,p.geometry.coordinates),
      Math.max(0,level.top-1.25),level.top,"#afc1ba");
  }
  // 지하 여객층은 지표에서 열린 절개 모형으로 읽는다. 미등록 수평 외곽·층고는 대표 비례다.
  if(!shellModel && (level.elevated || !buildings.length || !platforms.length)) {
    let { length, width } = schematicPlatformSize(s, metrics?.platformArea);
    if(platforms.length) {
      let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
      for(const p of platforms) if(p.geometry.type==="Polygon") for(const [lng,lat] of p.geometry.coordinates[0]) {
        const dx=(lng-s.longitude)*east,dy=(lat-s.latitude)*111320;
        const x=dx*sin+dy*cos,z=dx*cos-dy*sin;
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);
      }
      if(Number.isFinite(minX)) {
        const x=(minX+maxX)/2,z=(minZ+maxZ)/2;
        point[0]+=(sin*x+cos*z)/east;point[1]+=(cos*x-sin*z)/111320;
        length=Math.max(12,maxX-minX);width=Math.max(6,maxZ-minZ);
      }
    }
    const side=level.layout==="상대식";
    const span=width+(side ? 7 : 4);
    // 외곽 미등록 역에서는 표시 선로가 승강장 한가운데를 관통하지 않게 승차면을 차체 옆에 둔다.
    if(!platforms.length) {
      const lateral=side ? 1.50-3.5 : 1.50+width/2;
      platformOffset = lateral;
      point[0]+=cos*lateral/east;point[1]-=sin*lateral/111320;
    }
    if(level.elevated) {
      const beamBottom=Math.max(.35,level.rail-1.7);
      const pairs=Math.max(3,Math.min(12,Math.ceil(length/22)));
      for(let i=0;i<pairs;i++) {
        const x=length*((i+.5)/pairs-.5);
        for(const z of [-span*.26,span*.26]) {
          rect("viaduct-foot",x,z,2.4,2.2,0,.65,"#74807e");
          rect("viaduct-pier",x,z,1.65,1.65,.65,beamBottom,"#b3b8b0");
        }
        rect("pier-cap",x,0,2.30,span*.85,beamBottom,Math.max(beamBottom+.15,level.rail-.47),"#99a69f");
      }
      const bed=level.rail-TRACK_BED_DEPTH;
      rect("track-deck",0,0,length+6,span,Math.max(.1,bed-.56),bed,"#6b797e");
      if (mappedTracks) {
        for (const rings of mappedTracks.approaches) add("approach-deck",rings,bed-.985,bed,"#7a8c94");
        if (detailed) for (const rings of mappedTracks.rails) add("rail",rings,bed,level.rail,"#b7c0bc");
      }
      for(const sign of [-1,1]) {
        const x=sign*(length/2+15);
        if (!mappedTracks) rect("approach-deck",x,0,25,7.6,bed-1.00,bed,"#7a8c94");
        rect("approach-pier",sign*(length/2+22),0,2.05,2.80,0,beamBottom,"#adafa4");
        rect("approach-cap",sign*(length/2+22),0,2.35,7.25,beamBottom,level.rail-.52,"#8c9a98");
        for(const flank of [-1,1]) rect("approach-girder",x,flank*3.15,25,.37,level.rail-1.61,level.rail-.96,"#51666e");
      }
      if(detailed && !mappedTracks) for(const z of [-2.1,-.66,.66,2.1]) rect("rail",0,z,length+6,.12,bed,level.rail,"#aab3b1");
    }
    lift=level.top-1.75;
    if(!platforms.length) {
      rect("foundation",0,0,length+1.1,span+.8,0,.65,"#465660");
      for(const z of side ? [-(width/4+3.5),width/4+3.5] : [0]) {
        rect("platform",0,z,length,side ? width/2 : width,.65,1.75,"#c4c6bb");
      }
    }
    const hallLength=length*.53;
    const half=span/2;
    const hallWidth=metrics?.hallArea ? Math.min(span*1.25,metrics.hallArea/length) : span*.70;
    if(level.elevated) {
      // 고가역 대합실 일부는 승강장 아래에 오며 지상은 교각 사이로 열려 있다.
      const y=level.rail*.47-lift;
      rect("hall",0,0,hallLength,hallWidth,y-.38,y+.30,"#afbab9");
      rect("hall-wall",0,-hallWidth/2,hallLength,.32,y+.30,Math.min(y+3.1,level.rail-lift-.7),"#839ca0");
    } else rect("hall",0,-span*.20,hallLength,hallWidth,5.55,6.32,"#b5bbc1");
    rect("rear-wall",0,-half,length,.55,1.25,5.50,"#637a83");
    rect("line-band",0,-half+.16,length,.61,3.60,4.02,lineColor);
    const finish=photosForStation(s.id).find(p=>p.platform?.roof)?.platform;
    if(level.elevated && finish?.roof!=="open") {
      // 고가 승강장은 앞쪽 한 면을 절개해 교각 위의 역사 외피와 승객층을 함께 보인다.
      const bays=detailed ? Math.max(5,Math.min(20,Math.round(length/8))) : 6;
      const bay=length*.94/bays;
      for(let row=0;row<4;row++) {
        const rise=Math.sin((row+.5)*Math.PI/4)*.50;
        rect("elevated-canopy",0,span*(-.47+(row+.5)*.74/4),length*.96,span*.74/4+.04,6.72+rise,7.05+rise,
          row===2 && finish?.roof==="skylight"?"#aacdd0":"#98a9b1");
      }
      rect("elevated-eave",0,-span*.47,length*.97,.44,6.36,7.0,"#6a7f8b");
      rect("elevated-sill",0,half-.35,length*.94,.41,2.05,2.53,"#a4b1b3");
      rect("elevated-header",0,half-.35,length*.94,.40,5.06,5.43,lineColor);
      for(let j=0;j<=bays;j++) {
        const x=length*(-.47)+j*bay;
        rect("elevated-roof-post",x,-span*.45,.42,.45,1.75,6.85,"#a6b3b4");
        rect("elevated-frame",x,half-.36,.28,.32,2.38,5.13,"#b7c3be");
        if(j<bays && (j<2 || j>bays-4)) {
          rect("elevated-window",x+bay*.50,half-.37,bay-.29,.13,2.54,4.97,"#66868b");
          rect("elevated-window-rail",x+bay*.50,half-.26,bay,.10,3.62,3.72,"#a1b4b4");
        }
        if(detailed) rect("elevated-roof-rib",x,-span*.10,.25,span*.74,6.52,6.82,"#758b98");
      }
    } else if(finish?.roof==="arch" || finish?.roof==="skylight") {
      for(let i=0;i<7;i++) {
        const rise=Math.sin(Math.PI*(i+.5)/7)*1.20;
        rect("roof",-length*.27,span*(-.54+(i+.5)*.62/7),length*.37,span*.62/7+.05,9.24+rise,9.72+rise,
          i===3 && finish.roof==="skylight"?"#a9ced2":"#a3b4bf");
      }
    } else if(finish?.roof!=="open") {
      rect("roof",-length*.27,-span*.23,length*.37,span*.62,9.30,9.88,"#92a6b2");
    }
    const columns=detailed ? 6 : 4;
    for(let i=0;i<columns;i++) {
      const x=length*(-.44+.88*i/(columns-1));
      for(const z of [-half+.80,half-.8]) {
        const h=!level.elevated && x< -length*.09 && z<0 ? 9.31 : 5.56;
        rect("column",x,z,1.05,1.05,1.23,h,"#aab8b9");
      }
    }
    rect("beam",0,half-.8,length,.72,5.04,5.57,"#83959b");
    rect("platform-fascia",0,half-.38,length,.17,5.18,5.43,lineColor);
    rect("beam",0,-half+.80,length,.78,5.06,5.60,"#83959b");
    if(!level.elevated) rect("roof-beam",-length*.27,-span*.17,length*.38,.65,8.90,9.31,"#778b94");
    if(detailed) {
      for(let i=0;i<5 && !level.elevated && !["open","arch","skylight"].includes(finish?.roof??"");i++) {
        const x=-length*.44+length*.085*i;
        rect("roof-rib",x,-span*.22,.46,span*.64,9.87,10.06,"#899aa3");
      }
      for(const z of level.elevated ? [] : [-half+.35,span*.13]) {
        rect("gallery-rail",0,z,hallLength,.14,7.24,7.43,"#a7c4ca");
        for(let i=0;i<5;i++) rect("baluster",hallLength*(-.48+.24*i),z,.17,.17,6.31,7.31,"#7e9299");
      }
      const stairBottom=level.elevated ? Math.max(-lift+.28,level.rail*.47-lift+.30) : 1.75;
      const stairTop=level.elevated ? 1.75 : 6.32;
      if(stairTop>stairBottom) {
        const steps=Math.ceil((stairTop-stairBottom)/.23), begin=-hallLength*.5;
        const stairPlatforms=mappedTracks ? platforms.flatMap(p=>p.geometry.type==="Polygon" ? [
          platformDisplayRings(p.properties.osm,p.geometry.coordinates)[0].map(([lng,lat]):Coord=>{
            const dx=(lng-point[0])*east,dy=(lat-point[1])*111320;
            return [dx*sin+dy*cos,dx*cos-dy*sin];
          })
        ] : []) : [];
        for(let i=0;i<steps;i++) {
          const surface=stairBottom+(i+1)*(stairTop-stairBottom)/steps;
          const x=begin-(steps-i)*.32;
          let z=-span*.21, stairWidth=2.35;
          if(stairPlatforms.length) {
            const section=stairPlatforms.map(ring=>platformSides(ring,x))
              .filter(sides=>sides.length>=2 && sides[1]-sides[0]>.6).sort((left,right)=>left[0]-right[0])[0];
            if(!section) continue;
            z=(section[0]+section[1])/2;
            stairWidth=Math.min(stairWidth,section[1]-section[0]-.35);
          }
          rect("stair",x,z,.33,stairWidth,surface-.32,surface,"#aeb6ab");
        }
      }
      // 대표 단면의 한쪽을 열어 문틀, 지지 기둥, 상부 층의 두께가 보이게 한다.
      if(register?.allScreens && !platforms.length) {
        const z=side ? -3.5 : -width/2+.2;
        const bay=Math.min(3,length/12);
        for(let i=0;i<6;i++) {
          const x=length*.12+i*bay;
          rect("door-frame",x,z,.16,.25,1.75,3.95,"#53656c");
          rect("door-glass",x+bay/2,z,bay-.18,.10,1.9,3.64,"#90afb4");
        }
        rect("door-header",length*.12+3*bay,z,6*bay,.32,3.72,4.03,lineColor);
      }
    }
  }
  lift=0;
  if(detailed) for(const f of facilities) {
    if(f.geometry.type!=="Point" || f.properties.kind!=="entrance" || !facilityStationIds(f).includes(s.id)) continue;
    const at:Coord=[f.geometry.coordinates[0],f.geometry.coordinates[1]];
    facility=f.properties.osm;
    const fact=publicEntrance(facilityStationIds(f),f.properties.ref);
    const w=fact?.width ?? 3.1, d=4.8;
    rect("entrance-base:"+f.properties.osm,0,0,d,w+.38,0,.38,"#adae9f",at);
    const canopy=canopyByEntrance.get(f.properties.osm);
    if(canopy || fact?.type!=="미설치") for(const x of [-1.9,1.9]) for(const z of [-w/2,w/2]) rect("entrance-post",x,z,.18,.18,.36,2.83,"#a9b8bc",at);
    if(canopy) {
      const top=canopy.properties.height ?? 3.09;
      add("canopy:"+canopy.properties.osm,canopy.geometry.coordinates,Math.max(0,top-.27),top,"#8db0b6");
    }
    else if(fact?.type!=="미설치") rect("entrance-cap",0,0,d+.15,w+.60,2.8,3.08,"#8ca6ae",at);
    rect("entrance-sill",0,-w/2,d,.19,.36,1.05,"#859599",at);
    rect("entrance-sill",0,w/2,d,.19,.36,1.05,"#859599",at);
  }
  if(built.size>=128) built.delete(built.keys().next().value!);
  built.set(key,result);
  return result;
}
