import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { loadStationExterior } from "../subway/jayang-exterior";
import type { StationSite } from "../subway/station-sites";

type PreviewModel = Pick<StationSite,"key"|"file"|"label"|"span"|"localFocus"> & {
  page?:number; kind?:StationSite["kind"]; photoViews?:StationSite["photoViews"]; direction?:[number,number,number]; lighting?:"indoor";
};

export default function StationExteriorView({site, page}: {site:PreviewModel; page?:number}) {
  const host = useRef<HTMLDivElement>(null);
  const setView = useRef<((whole: boolean) => void) | null>(null);
  const startWhole=site.key==="guseong" && page===site.page;
  const [whole, setWhole] = useState(startWhole);
  const [status, setStatus] = useState("모형 불러오는 중…");
  useEffect(() => {
    const mount = host.current;
    if (!mount) return;
    let active = true;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); }
    catch { setStatus("이 기기에서 3D 뷰를 열 수 없습니다."); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", site.label+" 3D 모형. 좌우 방향키로 회전");
    mount.append(canvas);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#dce6ed");
    scene.fog = new THREE.FogExp2("#dce6ed", 0.0020);
    const sun = new THREE.DirectionalLight(0xfff0d7, 2.2);
    sun.position.set(-60,90,40);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left:-110, right:110, top:55, bottom:-55, near:1, far:270 });
    sun.shadow.mapSize.set(2048,1024); sun.shadow.normalBias = 0.08;
    scene.add(sun, new THREE.HemisphereLight(0xf4f7ff,0xaba59c,1.9));
    if (site.lighting==="indoor") {
      scene.background=new THREE.Color("#e7e8e3");
      scene.add(new THREE.AmbientLight(0xfff2dc,1.7));
      sun.position.set(-12,20,32);
    }
    const paving = site.key==="jayang" ? new THREE.TextureLoader().load("/station-models/jayang-plaza.webp", () => { if (active) draw(); }) : null;
    if (paving) {
      paving.wrapS = paving.wrapT = THREE.MirroredRepeatWrapping;
      paving.repeat.set(320,320);paving.colorSpace=THREE.SRGBColorSpace;
      paving.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    }
    const pavement = new THREE.Mesh(new THREE.PlaneGeometry(1400,1400), new THREE.MeshStandardMaterial({ map:paving,color:paving ? "#ffffff" : "#c2beb4",roughness:1 }));
    pavement.rotation.x = -Math.PI/2; pavement.position.y = -0.035; pavement.receiveShadow = true; scene.add(pavement);
    const camera = new THREE.PerspectiveCamera(42,1,0.15,1350);
    const controls = new OrbitControls(camera,canvas);
    controls.minDistance = site.kind==="portal" ? 1.2 : 4; controls.maxDistance = 620; controls.maxPolarAngle = Math.PI*0.62;
    const draw = () => renderer.render(scene,camera);
    controls.addEventListener("change",draw);
    let overview = startWhole;
    const extent=new THREE.Box3();
    function position(all: boolean) {
      overview = all;
      if (site.key!=="jayang") {
        const f = new THREE.Vector3(...site.localFocus);
        const photoView=page===undefined ? undefined : site.photoViews?.[page];
        if (all && !extent.isEmpty()) {
          extent.getCenter(controls.target);
          const size = extent.getSize(new THREE.Vector3());
          const direction=site.key==="guseong" ? new THREE.Vector3(1.08,.48,.94) : new THREE.Vector3(.36,.50,.93);
          const distance=Math.max(8,size.length()*(site.key==="guseong" ? 1.02 : 1.25)) / Math.min(1,camera.aspect);
          camera.position.copy(direction.normalize()).multiplyScalar(distance).add(controls.target);
        } else if (photoView) {
          controls.target.set(...photoView.target);
          const direction=new THREE.Vector3(...photoView.direction).normalize();
          camera.position.copy(controls.target).addScaledVector(direction,photoView.span*1.25/Math.min(1,camera.aspect));
          camera.position.y=Math.max(1.65,camera.position.y);
        } else if (site.key==="guseong" && page===195161144) {
          controls.target.set(10.1,1.6,0);
          camera.position.set(18.8,2.1,1.2);
        } else if (site.key==="guseong" && page===195161143) {
          controls.target.set(0,2.3,0);
          camera.position.set(15.4,3.4,27);
        } else {
          controls.target.copy(f);
          const distance=Math.max(5,site.span*1.26)/Math.min(1,camera.aspect);
          const direction=site.direction ? new THREE.Vector3(...site.direction).normalize() : new THREE.Vector3(0.14,-0.06,1);
          camera.position.copy(f).addScaledVector(direction,distance);
          camera.position.y=Math.max(1.65,camera.position.y);
        }
      } else if (all) {
        controls.target.set(0,10,0);
        const factor = Math.max(1,1.55/camera.aspect);
        camera.position.set(59*factor,67*factor,154*factor);
      } else {
        // 2번 출구에서 곁면을 비스듬히 바라본 사진의 시선을 근사한다.
        controls.target.set(-75,11.4,10);
        camera.position.set(-38,2.2,43);
      }
      controls.update(); draw();
    }
    setView.current = position;
    const rotate = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const offset = camera.position.clone().sub(controls.target).applyAxisAngle(camera.up,e.key==="ArrowLeft" ? -0.13 : 0.13);
      camera.position.copy(controls.target).add(offset); controls.update();
    };
    canvas.addEventListener("keydown",rotate);
    const resize = () => {
      const width = mount.clientWidth, height = mount.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width,height,false); camera.aspect = width/height; camera.updateProjectionMatrix();
      position(overview);
    };
    const observer = new ResizeObserver(resize); observer.observe(mount); resize();
    let model: Awaited<ReturnType<typeof loadStationExterior>> | undefined;
    void loadStationExterior(site.file).then(result => {
      if (!active) { result.dispose(); return; }
      model = result;
      scene.add(result.scene);extent.setFromObject(result.scene);setStatus("");position(overview);
    }).catch(() => { if (active) setStatus("외관 모형을 불러오지 못했습니다."); });
    return () => {
      active = false; setView.current = null;
      observer.disconnect(); canvas.removeEventListener("keydown",rotate); controls.dispose();
      model?.dispose(); pavement.geometry.dispose(); pavement.material.dispose(); paving?.dispose(); sun.shadow.dispose();
      renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    };
  }, [site,page,startWhole]);
  return <div className="jayang-view">
    <div ref={host} className="station-photo-canvas" aria-label={site.label+" 3D 모형"} />
    {status && <span className="jayang-model-status" role="status">{status}</span>}
    <div role="group" aria-label="모형 시점">{[site.label+" 시점",site.key==="jayang" ? "역사 전체" : "모형 전체"].map((name,i) =>
      <button type="button" key={name} aria-pressed={whole === Boolean(i)} onClick={() => { setWhole(Boolean(i)); setView.current?.(Boolean(i)); }}>{name}</button>)}</div>
  </div>;
}
