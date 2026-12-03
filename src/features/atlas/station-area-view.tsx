import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { loadStationExterior } from "../subway/jayang-exterior";
import type { StationArea } from "../subway/station-area";
import { buildAreaMesh } from "./station-area-mesh";
import { buildAreaSection } from "./station-area-section";

export default function StationAreaView({area,onMap}: {area:StationArea;onMap:()=>void}) {
  const host = useRef<HTMLDivElement>(null);
  const reset = useRef<() => void>(undefined);
  const focusSite = useRef<() => void>(undefined);
  const exterior = useRef<THREE.Group>(undefined);
  const [cutaway,setCutaway] = useState(false);
  const [siteReady,setSiteReady] = useState(false);
  const [status,setStatus] = useState("");
  const draw = useRef<() => void>(undefined);
  useEffect(() => {
    const mount = host.current;
    if (!mount) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({antialias:true}); }
    catch {setStatus("이 기기에서는 3D를 열 수 없습니다. 지도에서 위치를 볼 수 있습니다."); return;}
    let active = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
    const canvas = renderer.domElement;
    mount.append(canvas);
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label",area.station.name+" 역사 전체 배치. 드래그 또는 좌우 방향키로 회전");
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#e9eeec");
    scene.add(new THREE.HemisphereLight(0xfffaf0,0xa4b8b6,1.7));
    const sun = new THREE.DirectionalLight(0xfff1d8,2.2);
    sun.position.set(-90,130,80);
    scene.add(sun);
    const {group,shell,sitePin,dispose} = area.section ? buildAreaSection(area.section) : buildAreaMesh(area,()=>draw.current?.());
    scene.add(group);
    exterior.current = shell;
    const bounds = new THREE.Box3().setFromObject(group);
    // 파일을 읽는 중에도 출입구별 모형을 포함한 전체 범위를 유지한다.
    if (!area.section) {
      for (const [lng,lat] of [[area.bounds[0],area.bounds[1]],[area.bounds[2],area.bounds[3]]]) {
        const [x,n]=area.local([lng,lat]);
        bounds.expandByPoint(new THREE.Vector3(x,0,-n));
      }
    }
    const size=bounds.getSize(new THREE.Vector3());
    const span=Math.max(30,size.x,size.z);
    const step=span>500 ? 50 : span>120 ? 20 : 5;
    const divisions=Math.ceil(span*1.35/step);
    const grid = new THREE.GridHelper(divisions*step,divisions,0x97a9a4,0xabb9b5);
    grid.material.transparent=true;
    grid.material.opacity=area.section ? .20 : .52;
    grid.material.depthWrite=false;
    scene.add(grid);
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    sun.position.set(-span,span*1.6,span*.9);
    sun.castShadow=true;
    sun.shadow.mapSize.set(1024,1024);
    Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:.5,far:span*5});
    sun.shadow.normalBias=.085;
    const ground=new THREE.Mesh(new THREE.PlaneGeometry(span*2,span*2),new THREE.ShadowMaterial({opacity:.15,depthWrite:false}));
    ground.receiveShadow=true;
    ground.rotation.x=-Math.PI/2;ground.position.y=-.03;
    scene.add(ground);
    const camera = new THREE.PerspectiveCamera(36,1,.1,Math.max(5000,span*10));
    const controls = new OrbitControls(camera,canvas);
    controls.maxPolarAngle=Math.PI*.49;
    controls.minDistance=2;
    controls.maxDistance=span*6;
    const render = () => renderer.render(scene,camera);
    draw.current = render;
    controls.addEventListener("change",render);
    let touched=false;
    controls.addEventListener("start",()=>{touched=true;});
    function fit(box=bounds,dir=new THREE.Vector3(.72,.64,1).normalize()) {
      const center=box.getCenter(new THREE.Vector3());
      const right=new THREE.Vector3().crossVectors(camera.up,dir).normalize();
      const up=new THREE.Vector3().crossVectors(dir,right);
      const tangent=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
      let distance=17;
      for (const x of [box.min.x,box.max.x]) for (const y of [box.min.y,box.max.y]) for (const z of [box.min.z,box.max.z]) {
        const v=new THREE.Vector3(x,y,z).sub(center);
        distance=Math.max(distance,v.dot(dir)+Math.max(Math.abs(v.dot(up)),Math.abs(v.dot(right))/camera.aspect)/tangent);
      }
      controls.target.copy(center);
      camera.position.copy(center).addScaledVector(dir,distance*1.14);
      controls.update();
      render();
    }
    reset.current=()=>{touched=false;fit();};
    const rotate=(event:KeyboardEvent)=>{
      if (!["ArrowLeft","ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      touched=true;
      const delta=camera.position.clone().sub(controls.target).applyAxisAngle(camera.up,event.key==="ArrowLeft" ? -.16 : .16);
      camera.position.copy(controls.target).add(delta);
      controls.update();
    };
    canvas.addEventListener("keydown",rotate);
    const resize=()=>{
      if (!mount!.clientWidth || !mount!.clientHeight) return;
      renderer.setSize(mount!.clientWidth,mount!.clientHeight,false);
      camera.aspect=mount!.clientWidth/mount!.clientHeight;
      camera.updateProjectionMatrix();
      if (touched) render(); else fit();
    };
    const observer=new ResizeObserver(resize);
    observer.observe(mount);
    resize();
    let model: Awaited<ReturnType<typeof loadStationExterior>> | undefined;
    const site=area.site;
    if (site) void loadStationExterior(site.file).then(result=>{
      if (!active) {result.dispose(); return;}
      model=result;
      const [x,n]=area.local(site.anchor);
      result.scene.position.set(x,0,-n);
      result.scene.rotation.y=THREE.MathUtils.degToRad(90-site.bearing);
      shell.add(result.scene);
      if (sitePin) sitePin.visible=false;
      bounds.expandByObject(result.scene);
      focusSite.current=()=>{
        touched=true;
        shell.visible=true;setCutaway(false);
        const targetBox=new THREE.Box3().setFromObject(result.scene,true);
        const direction=new THREE.Vector3(1.0,.50,.92).normalize().applyQuaternion(result.scene.quaternion);
        fit(targetBox,direction);
      };
      setSiteReady(true);
      if (touched) render(); else fit();
    }).catch(()=>{if (active) setStatus("사진 기반 외관 파일을 불러오지 못했습니다.");});
    return ()=>{
      active=false;
      reset.current=undefined; focusSite.current=undefined; exterior.current=undefined; draw.current=undefined;
      observer.disconnect(); canvas.removeEventListener("keydown",rotate); controls.dispose();
      model?.dispose(); dispose(); grid.dispose(); ground.geometry.dispose(); ground.material.dispose();
      sun.shadow.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    };
  },[area]);
  const hasPlatform=area.section || area.polygons.some(f=>f.properties.kind==="platform");
  const hasShell=area.section || area.site || area.polygons.some(f=>f.properties.kind==="building") || area.canopies.length>0;
  return <section className="station-area-view" aria-label="역사 전체 3D">
    <div className="station-area-canvas" ref={host}/>
    <div className="station-area-title"><strong>{area.station.name} · {area.station.lineLabel}</strong>
      <span>{area.section ? "등록 면적·심도 단면" : area.physical ? "역사 전체 배치" : "공개 시설 위치"}</span></div>
    <div className="station-area-tools">
      {siteReady && <button type="button" onClick={()=>focusSite.current?.()}>외관 확대</button>}
      {hasPlatform && hasShell && <button type="button" aria-pressed={cutaway} onClick={()=>{
        if (exterior.current) exterior.current.visible=cutaway;
        setCutaway(!cutaway);draw.current?.();
      }}>{area.section ? "대합실 숨기기" : "외관 숨기기"}</button>}
      <button type="button" onClick={()=>reset.current?.()}>시점 복원</button>
      {(status || !area.hasShape) && <button type="button" onClick={onMap}>지도 보기</button>}
    </div>
    <div className="station-area-key">
      {!area.section && <span><i className="station-area-pin"/>출입구 위치</span>}
      {hasPlatform && <span><i className="station-area-platform"/>승강장
        {area.depth!=null ? " · 지표 기준 "+area.elevation+" m" : area.level!=null ? " · 등록 층 환산" : " · 높이 미확보"}</span>}
      {area.polygons.some(f=>f.properties.kind==="building" && !f.properties.height && !f.properties.levels && "way/"+area.site?.way!==f.properties.osm) &&
        <span>높이 미확보 건물은 윤곽선</span>}
      <span>격자면은 지표</span>{status && <span role="status">{status}</span>}
      {area.section && <span>층 너비·길이와 대합실 배치는 도식</span>}
    </div>
  </section>;
}
