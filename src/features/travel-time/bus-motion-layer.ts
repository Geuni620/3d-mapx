import {
  BufferAttribute, BufferGeometry, Camera, Color, DataTexture, DirectionalLight, FloatType, Frustum, HemisphereLight,
  LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, Points, RGBAFormat, RingGeometry,
  Scene, ShaderMaterial, Sphere, Vector3, type WebGLRenderer,
} from "three";
import { MercatorCoordinate, type CustomLayerInterface, type Map as MapLibreMap, type PointLike } from "maplibre-gl";
import type { MapTheme } from "../../app/seoul-daylight";
import { acquireMapRenderer, renderWithMapRenderer } from "../../app/shared-map-renderer";
import type { LanePose } from "../ground-spike/bus-lane-codec";
import { busLanesSettling, onBusLanes, settleOnBusLane, setBusLaneSource } from "../ground-spike/ground-bus-lanes";
import { getGroundState } from "../ground-spike/ground-state";
import { createBusFleet } from "./bus-model";
import { busDimensions } from "./bus-body-types";
import { departures, motionMeter, motionOrigin, sampleBusPose, scheduledRoutesInBounds, visitActiveBuses, visitScheduledBuses, type BusPaths, type BusPose, type MotionRoute } from "./bus-motion";
import type { ServiceDay } from "./travel-time-data";
import fragmentShader from "./bus-dots.frag.glsl?raw";
import vertexShader from "./bus-dots.vert.glsl?raw";

export const BUS_LAYER = "scheduled-road-buses";
const DETAIL_ZOOM = 15;
const LABEL_MIN_ZOOM = 15.2;
/** 바닥이 깔리거나 걷힐 때 버스를 차로와 받은 자리 사이에서 옮기는 시간(ms). */
const LANE_BLEND_MS = 420;
/** 화면 가운데에서 이 거리(m) 안의 버스만 차로로 옮긴다. 바깥 LANE_RANGE_FADE(m) 구간에서 서서히 풀어 경계에서 버스가 튀지 않게 한다. */
const LANE_RANGE = 2600, LANE_RANGE_FADE = 500;

function localBounds(map: MapLibreMap, click?: {x:number;y:number}) {
  const view = map.getBounds();
  const corners = click ? [[-10,-10],[10,-10],[-10,10],[10,10]].map(([x,y])=>
    map.unproject([click.x+x,click.y+y] as PointLike)) : [view.getNorthWest(),view.getSouthEast()];
  const source = corners.map(c=>MercatorCoordinate.fromLngLat(c));
  const x = source.map(p=>(p.x-motionOrigin.x)/motionMeter);
  const y = source.map(p=>(p.y-motionOrigin.y)/motionMeter);
  return {west:Math.min(...x)-20,east:Math.max(...x)+20,north:Math.min(...y)-20,south:Math.max(...y)+20};
}

function pointGeometry(data:BusPaths, day:ServiceDay, theme:MapTheme) {
  const slots:number[]=[], schedule:number[]=[], limits:number[]=[], colors:number[]=[];
  for (const route of data.routes) {
    const runs=departures(route,day);
    if (!runs) continue;
    const color=new Color(route.color[theme]).convertLinearToSRGB();
    for (let slot=0;slot<runs.slots;slot++) {
      slots.push(route.first,route.last,slot);
      schedule.push(runs.start,runs.end,runs.interval,route.patternIndex);
      limits.push(route.speed,route.from,route.to);
      colors.push(color.r,color.g,color.b);
    }
  }
  const geometry=new BufferGeometry();
  for (const [key,values,size] of [["position",slots,3],["service",schedule,4],["limits",limits,3],["tint",colors,3]] as const)
    geometry.setAttribute(key,new BufferAttribute(Float32Array.from(values),size));
  return geometry;
}

type Vehicle = {route:MotionRoute;pose:BusPose;color:string;trip:number};
type FrameTime = {seconds:number;day:ServiceDay};
export type BusPick = {route:MotionRoute;trip:number};
export interface BusProjectedLabel {
  id: string;
  pick: BusPick;
  x: number;
  y: number;
  depth: number;
  routeName: string;
  destination?: string;
  color: string;
  state: "idle" | "hover" | "selected";
}
export function createBusLayer(
  map:MapLibreMap,
  data:BusPaths,
  theme:MapTheme,
  time:()=>FrameTime,
  playing:()=>boolean,
  onLabels?: (items: readonly BusProjectedLabel[], width: number, height: number) => void,
) {
  const scene=new Scene(), camera=new Camera();
  const world=new Matrix4().makeScale(motionMeter,-motionMeter,motionMeter).setPosition(motionOrigin.x,motionOrigin.y,0);
  const texture=new DataTexture(data.vertices,data.width,data.height,RGBAFormat,FloatType);
  texture.needsUpdate=true;
  const uniforms={paths:{value:texture},rowWidth:{value:data.width},seconds:{value:0},zoom:{value:0},ratio:{value:1},
    activePattern:{value:-1},activeTrip:{value:-1}};
  const pointsInk=new ShaderMaterial({vertexShader,fragmentShader,uniforms,transparent:true,depthWrite:false});
  const dots=new Points(new BufferGeometry(),pointsInk);
  dots.frustumCulled=false;
  const roadsGeometry=new BufferGeometry();
  roadsGeometry.setAttribute("position",new BufferAttribute(data.roads,3));
  const roadsInk=new LineBasicMaterial({color:theme==="dark"?"#78aaa6":"#386c70",transparent:true,opacity:.10,depthWrite:false});
  const roads=new LineSegments(roadsGeometry,roadsInk);
  roads.scale.y=-1;
  roads.frustumCulled=false;
  const night=theme==="dark";
  const sky=new HemisphereLight(night ? 0xe1edf6 : 0xffffff,0x8d959a,night ? 1.45 : 1.7);
  sky.position.set(0,0,1);
  const sun=new DirectionalLight(night ? 0xffe7c8 : 0xfff5d9,night ? 1.35 : 1.65);
  sun.position.set(-4,-7,10);
  scene.add(roads,dots,sky,sun);
  const halo=new Mesh(new RingGeometry(.79,1,40),new MeshBasicMaterial({color:night ? "#ffde83" : "#613f08",depthWrite:false}));
  halo.frustumCulled=false;
  halo.visible=false;
  scene.add(halo);
  const fleet=createBusFleet(scene,night);
  const frustum=new Frustum(), vehicleBounds=new Sphere();
  const localCamera=new Camera(), translation=new Matrix4();
  let renderer:WebGLRenderer|undefined, releaseRenderer:(()=>void)|undefined, last:FrameTime|undefined, dotDay:ServiceDay|undefined;
  const visible:Vehicle[]=[];
  const labels:BusProjectedLabel[]=[];
  const labelVec=new Vector3();
  let hoveredVehicle:BusPick|null=null;
  let selectedVehicle:BusPick|null=null;
  let scale=1, detailed=false;
  let view: {bounds:MotionRoute["bounds"]; day:ServiceDay; schedules:ReturnType<typeof scheduledRoutesInBounds>; x:number; y:number} | undefined;
  const invalidateView=()=>{view=undefined;};
  const lane:LanePose={x:0,y:0,dx:0,dy:0,pass:0};
  let stopLaneListener:(()=>void)|undefined;
  /** 버스를 차로로 옮긴 정도(0~1)와 마지막으로 그린 때. 바닥이 깔리거나 걷힐 때 버스가 한 번에 튀지 않게 서서히 옮긴다. */
  let laneBlend=0, blendedAt=0;
  const layer:CustomLayerInterface={
    id:BUS_LAYER,type:"custom",renderingMode:"3d",
    onAdd(loadedMap,gl) {
      const shared=acquireMapRenderer(loadedMap,gl);
      renderer=shared.renderer;
      releaseRenderer=shared.release;
      map.on("move",invalidateView);
      map.on("resize",invalidateView);
      // 차로 자료는 뒤늦게 도착한다. 시각이 멈춰 있어도 그때 버스를 다시 그린다.
      stopLaneListener=onBusLanes(()=>map.triggerRepaint());
      setBusLaneSource(data.shapeSource);
    },
    render(gl,input) {
      if (!renderer || document.hidden) return;
      last=time();
      const zoom=map.getZoom();
      detailed=zoom>=DETAIL_ZOOM;
      scale=Math.max(1,2**(16.5-zoom));
      visible.length=0;
      halo.visible=false;
      dots.visible=!detailed;
      roads.visible=zoom<=13 && data.roads.length>0;
      camera.projectionMatrix.fromArray(input.defaultProjectionData.mainMatrix).multiply(world);
      if (detailed) {
        if (!view || view.day!==last.day) {
          const bounds=localBounds(map), center=MercatorCoordinate.fromLngLat(map.getCenter());
          view={bounds,day:last.day,schedules:scheduledRoutesInBounds(data,last.day,bounds),
            x:(center.x-motionOrigin.x)/motionMeter, y:(center.y-motionOrigin.y)/motionMeter};
        }
        const {x,y,bounds,schedules}=view;
        // 세부 모형과 표지판은 카메라 주변 좌표로 올려 Float32 정점의 밀리미터 단위 손실을 줄인다.
        localCamera.projectionMatrix.copy(camera.projectionMatrix).multiply(translation.makeTranslation(x,-y,0));
        frustum.setFromProjectionMatrix(camera.projectionMatrix);
        // 바닥 재질 시험(?ground=1)이 땅을 실제 차도와 보도로 깐 동안에는 버스를 차로 위로 옮겨 그린다.
        // 노선 모양은 길 가운데나 보도 쪽으로 몇 m씩 어긋나 있어 그대로 두면 버스가 보도나 중앙선 위를 달린다.
        const now=performance.now(), step=Math.min(50,now-blendedAt)/LANE_BLEND_MS;
        laneBlend=getGroundState() ? Math.min(1,laneBlend+step) : Math.max(0,laneBlend-step);
        blendedAt=now;
        const blend=laneBlend*laneBlend*(3-2*laneBlend);
        visitScheduledBuses(data,last.seconds,bounds,schedules,(route,sampled,trip,distance)=>{
          let pose=sampled;
          if (blend>0 && route.shaped) {
            // 멀리 있는 버스는 몇 m를 옮겨도 보이지 않는다. 가까운 버스만 옮겨 받아 둘 차로 자료를 줄인다.
            const near=Math.min(1,(LANE_RANGE-Math.hypot(sampled.x-x,sampled.y-y))/LANE_RANGE_FADE);
            if (near>0 && settleOnBusLane(route.patternIndex,distance,sampled,blend*near,lane)) pose={...lane};
          }
          const {length,width,roof}=busDimensions[route.body];
          vehicleBounds.center.set(pose.x,-pose.y,roof*scale/2);
          vehicleBounds.radius=(length+width+roof)*scale/2;
          if (!frustum.intersectsSphere(vehicleBounds)) return;
          const active=route.patternIndex===uniforms.activePattern.value;
          visible.push({route,pose,trip,color:uniforms.activePattern.value<0 || active ? route.color.light : "#87938f"});
          if (active && trip===uniforms.activeTrip.value) {
            halo.visible=true;
            halo.position.set(pose.x-x,y-pose.y,.08);
            halo.rotation.z=Math.atan2(-pose.dy,pose.dx);
            halo.scale.set((length/2+1)*scale,(width/2+1)*scale,1);
          }
        });
      } else if (dotDay!==last.day) {
        dots.geometry.dispose();
        dots.geometry=pointGeometry(data,last.day,theme);
        dotDay=last.day;
      }
      fleet.update(visible,scale,view?.x,view?.y);
      uniforms.seconds.value=last.seconds;
      uniforms.zoom.value=zoom;
      uniforms.ratio.value=gl.drawingBufferWidth / Math.max(1,map.getCanvas().clientWidth);
      const activeRenderer=renderer;
      renderWithMapRenderer(activeRenderer,gl,()=>{
        activeRenderer.render(scene,detailed ? localCamera : camera);
      });
      if (onLabels) {
        const {clientWidth:w,clientHeight:h}=map.getCanvas();
        labels.length=0;
        const pushProjected=(route:MotionRoute,pose:BusPose,trip:number,zHeight:number)=>{
          const isHovered=Boolean(hoveredVehicle && hoveredVehicle.route.patternIndex===route.patternIndex && hoveredVehicle.trip===trip);
          const isSelected=Boolean(selectedVehicle && selectedVehicle.route.patternIndex===route.patternIndex && selectedVehicle.trip===trip);
          labelVec.set(pose.x,-pose.y,zHeight).applyMatrix4(camera.projectionMatrix);
          labels.push({
            id:`${route.patternIndex}:${trip}`,
            pick:{route,trip},
            x:(labelVec.x+1)*w/2,
            y:(1-labelVec.y)*h/2,
            depth:labelVec.z,
            routeName:route.routeName,
            destination:route.destination ?? undefined,
            color:route.color[theme],
            state:isHovered ? "hover" : isSelected ? "selected" : "idle",
          });
        };
        if (detailed && zoom>=LABEL_MIN_ZOOM) {
          for (const vehicle of visible) {
            const roof=busDimensions[vehicle.route.body].roof;
            pushProjected(vehicle.route,vehicle.pose,vehicle.trip,(roof+.55)*scale);
          }
        } else {
          const focusList=[hoveredVehicle,selectedVehicle].filter((v): v is BusPick => Boolean(v));
          for (const focus of focusList) {
            const runs=departures(focus.route,last.day);
            if (!runs) continue;
            const dist=(last.seconds-runs.start-focus.trip*runs.interval)*focus.route.speed;
            if (dist<focus.route.from || dist>focus.route.to) continue;
            const pose=sampleBusPose(data.vertices,focus.route,dist);
            const zHeight=detailed ? (busDimensions[focus.route.body].roof+.55)*scale : 2;
            pushProjected(focus.route,pose,focus.trip,zHeight);
          }
        }
        onLabels(labels,w,h);
      }
      if (playing() || busLanesSettling() || (detailed && laneBlend>0 && laneBlend<1)) map.triggerRepaint();
    },
    onRemove() {
      map.off("move",invalidateView); map.off("resize",invalidateView);
      stopLaneListener?.(); stopLaneListener=undefined;
      halo.geometry.dispose(); halo.material.dispose();
      fleet.dispose(); texture.dispose(); dots.geometry.dispose(); pointsInk.dispose();
      roadsGeometry.dispose(); roadsInk.dispose(); releaseRenderer?.();
      releaseRenderer=undefined; renderer=undefined; last=undefined; visible.length=0;
    },
  };
  function pick(point:{x:number;y:number}, forHover = false):BusPick|null {
    if (!last) return null;
    const {clientWidth:w,clientHeight:h}=map.getCanvas();
    const vector=new Vector3();
    const project=(x:number,y:number,z:number)=>{
      vector.set(x,-y,z).applyMatrix4(camera.projectionMatrix);
      return {x:(vector.x+1)*w/2,y:(1-vector.y)*h/2,depth:vector.z};
    };
    let best:BusPick|null=null, score=Infinity;
    function consider(route:MotionRoute,pose:BusPose,trip:number) {
      const length=Math.hypot(pose.dx,pose.dy) || 1;
      const dimensions=busDimensions[route.body];
      const half=detailed ? scale*dimensions.length*.5 : 0, z=detailed ? dimensions.roof*.5*scale : 1;
      const dx=half*pose.dx/length, dy=half*pose.dy/length;
      const a=project(pose.x-dx,pose.y-dy,z), b=project(pose.x+dx,pose.y+dy,z);
      if (a.depth < -1 || a.depth > 1) return;
      const vx=b.x-a.x, vy=b.y-a.y;
      const t=Math.max(0,Math.min(1,((point.x-a.x)*vx+(point.y-a.y)*vy)/(vx*vx+vy*vy || 1)));
      const distance=Math.hypot(a.x+t*vx-point.x,a.y+t*vy-point.y);
      const roof=project(pose.x,pose.y,(dimensions.roof+.3)*scale);
      const flank=project(pose.x-scale*dimensions.width*.5*pose.dy/length,pose.y+scale*dimensions.width*.5*pose.dx/length,z);
      const isCurrentHover=forHover && hoveredVehicle?.route.patternIndex===route.patternIndex && hoveredVehicle?.trip===trip;
      const baseRadius=detailed ? Math.max(12,5+Math.hypot(roof.x-flank.x,roof.y-flank.y)) : 11;
      const radius=baseRadius+(isCurrentHover ? 6 : 0);
      if (distance<=radius && distance<score) {score=distance;best={route,trip};}
    }
    if (detailed) { for (const vehicle of visible) consider(vehicle.route,vehicle.pose,vehicle.trip); }
    else visitActiveBuses(data,last.seconds,last.day,localBounds(map,point),consider);
    return best;
  }
  return {layer,pick,hover(vehicle:BusPick|null) {
    const prev=hoveredVehicle;
    const same=prev?.route.patternIndex===vehicle?.route.patternIndex && prev?.trip===vehicle?.trip;
    if (same) return;
    hoveredVehicle=vehicle;
    map.triggerRepaint();
  },select(vehicle:BusPick|null) {
    selectedVehicle=vehicle;
    uniforms.activePattern.value=vehicle?.route.patternIndex ?? -1;
    uniforms.activeTrip.value=vehicle?.trip ?? -1;
    map.triggerRepaint();
  }};
}
