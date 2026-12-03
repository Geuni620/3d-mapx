import { useEffect,useRef,useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { StationPhoto } from "../subway/station-photographs";
import { createStationPhotoModel } from "../subway/station-photo-object";
import { surfacesForPhoto } from "../subway/station-surfaces";

export default function StationPhotoModel({ photo, entranceWidth }: { photo: StationPhoto; entranceWidth?:number }) {
  const host = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const mount = host.current;
    if (!mount) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch { setUnavailable(true); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    let active=true;
    const { group, dispose } = createStationPhotoModel(photo, () => { if (active) draw(); }, entranceWidth);
    scene.add(group, new THREE.HemisphereLight(0xffffff, 0xd3cbbd, 1.65));
    const sun = new THREE.DirectionalLight(0xffffff, 1.9);
    sun.position.set(-6, 11, 7);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 0.1, far: 35 });
    sun.shadow.mapSize.set(1024,1024); sun.shadow.normalBias = 0.024;
    scene.add(sun);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80,80), new THREE.ShadowMaterial({ opacity: 0.16 }));
    ground.rotation.x = -Math.PI/2; ground.position.y = -0.34; ground.receiveShadow = true; scene.add(ground);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const isolatedRoof=!photo.publicSpace && !photo.platform && !photo.facade && surfacesForPhoto(photo.page).some(s=>s.surface==="roof");
    const view = isolatedRoof ? new THREE.Vector3(3,8,6) : photo.publicSpace==="tiled-nameboard" ? new THREE.Vector3(.3,.45,12) :
      photo.publicSpace==="transfer-hall" ? new THREE.Vector3(-.65,2.3,13) :
      photo.publicSpace==="gray-street-entrance" ? new THREE.Vector3(photo.page===194866981 ? -4.2 : 5.1,2.35,13) :
      photo.facade || photo.publicSpace ? new THREE.Vector3(5, 5, 13) :
      photo.platform ? new THREE.Vector3(-7, 3.7, 9) : new THREE.Vector3(1, 1.2, 12);
    const controls = new OrbitControls(camera, renderer.domElement);
    renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute("aria-label", "3D 모형 회전. 좌우 방향키로 회전할 수 있습니다.");
    const bounds = new THREE.Box3().setFromObject(group);
    bounds.getCenter(controls.target);
    controls.enablePan = false;
    controls.minDistance = 6;
    controls.maxDistance = 36;
    controls.maxPolarAngle = Math.PI * 0.48;
    const draw = () => renderer.render(scene, camera);
    controls.addEventListener("change", draw);
    const turn = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const offset = camera.position.clone().sub(controls.target);
      offset.applyAxisAngle(camera.up, event.key === "ArrowLeft" ? -Math.PI/12 : Math.PI/12);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    };
    renderer.domElement.addEventListener("keydown", turn);
    function resize() {
      const width = mount!.clientWidth, height = mount!.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width/height;
      camera.updateProjectionMatrix();
      const direction = view.clone().normalize();
      const right = new THREE.Vector3().crossVectors(camera.up, direction).normalize();
      const up = new THREE.Vector3().crossVectors(direction, right);
      const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
      let distance = 0;
      for (const x of [bounds.min.x,bounds.max.x]) for (const y of [bounds.min.y,bounds.max.y]) for (const z of [bounds.min.z,bounds.max.z]) {
        const delta = new THREE.Vector3(x,y,z).sub(controls.target);
        distance = Math.max(distance, delta.dot(direction) + Math.max(Math.abs(delta.dot(up)), Math.abs(delta.dot(right))/camera.aspect)/slope);
      }
      camera.position.copy(direction).multiplyScalar(distance*1.08).add(controls.target);
      controls.update();
      draw();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    resize();
    return () => {
      active=false;
      observer.disconnect(); renderer.domElement.removeEventListener("keydown", turn);
      controls.dispose(); dispose(); ground.geometry.dispose(); ground.material.dispose();
      sun.shadow.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    };
  }, [photo,entranceWidth]);
  return <div ref={host} className="station-photo-canvas" role="img" aria-label={`${photo.subject} 사진에서 확인한 형태의 3D 참고 모형`}>
    {unavailable && <span>이 기기에서 3D 뷰를 열 수 없습니다.</span>}</div>;
}
