import { Box3, BoxGeometry, SphereGeometry, Group, InstancedMesh, Mesh, MeshStandardMaterial, MeshBasicMaterial, CanvasTexture, SRGBColorSpace, PlaneGeometry, Object3D } from "three";
import { loadSceneAsset } from "./jayang-exterior";
import type { CapitalStation } from "./capital-network";
import type { StationPlacement } from "./station-map-placements";
import { stationArrival,stationApproach } from "./station-arrival";

/** 개별 승객 위치와 배차 시각을 사용하지 않는 짧은 승차 예시. 선택된 역에서만 생성한다. */
export async function createBoardingModel(station:CapitalStation,berth:StationPlacement,lineColor:string) {
  const {name,line}=station;
  const root=new Group(),group=new Group();
  root.add(group);
  const train=new Group(),platform=new Group();
  train.name="arriving-car";platform.name="boarding-platform";
  platform.visible=!berth.previewTrain;group.add(platform,train);
  const asset=/^[1-8]$/.test(line) ? await loadSceneAsset("/rolling-stock/line-"+line+".glb").catch(()=>undefined) : undefined;
  const coach=asset?.scene.getObjectByName("cab");
  const leaves:Object3D[]=[];
  let noseFromDoor=8.5;
  if(asset && coach) {
    for(const car of asset.scene.children) car.visible=car===coach;
    coach.traverse(obj=>{if(obj.userData.doorSide==="right") leaves.push(obj);});
    const bays=coach.userData.doorIndicators?.right as number[][]|undefined;
    const door=bays?.find(p=>p[2]>0 && p[2]<5) ?? bays?.[0];
    const doorZ = door?.[2] ?? 0;
    // 회전 후 진행 방향은 GLB의 -Z다. 문 개방 단계에서도 차체 앞끝은 같은 정차선에 놓인다.
    noseFromDoor = doorZ - new Box3().setFromObject(coach).min.z;
    asset.scene.rotation.y=-Math.PI/2;
    asset.scene.position.set(doorZ,-1,-1.50);
    train.add(asset.scene);
  }
  const doorShift=(berth.noseDistance ?? noseFromDoor)-noseFromDoor;
  group.position.x=doorShift;
  const angle=berth.rotation*Math.PI/180,east=111320*Math.cos(berth.anchor[1]*Math.PI/180);
  const poseAt=stationApproach(station,{...berth,anchor:[
    berth.anchor[0]+doorShift*Math.cos(angle)/east,berth.anchor[1]+doorShift*Math.sin(angle)/111320]});
  const box=new BoxGeometry(),sphere=new SphereGeometry(1,10,8);
  type Block=[x:number,y:number,z:number,w:number,h:number,d:number];
  const fixedBlocks=new Map<string,Block[]>(),carBlocks=new Map<string,Block[]>(),materials=new Map<string,MeshStandardMaterial>();
  let batches=fixedBlocks;
  const instanced:InstancedMesh[]=[];
  function material(color:string) {
    let mat=materials.get(color);
    if(!mat){mat=new MeshStandardMaterial({color,roughness:.60});materials.set(color,mat);}
    return mat;
  }
  function block(color:string,...part:Block) {
    const list=batches.get(color)??[];list.push(part);batches.set(color,list);
  }
  const floorEnd=Math.min(9.35,noseFromDoor), floorLength=9.35+floorEnd, floorCenter=(floorEnd-9.35)/2;
  block("#b6b8af",floorCenter,-.20,2.05,floorLength,.40,4.0);
  block("#e4bb57",floorCenter,.022,.49,floorLength-.1,.044,.27);
  for(let x=-9;x<floorEnd;x+=.75) block("#818781",x,.009,2.1,.012,.018,3.9);
  for(const z of [1.2,2.0,2.8,3.6]) block("#818781",floorCenter,.01,z,floorLength,.02,.012);
  batches=carBlocks;
  if(!coach) {
    block("#485452",0,-.49,-1.54,17,.78,2.88);
    block("#879c9b",0,.04,-1.58,16.8,.15,2.86);
    block("#cbd2cd",0,2.82,-1.57,17,.30,3.04);
    block("#acc1be",0,1.46,-3.01,16.86,2.62,.12);
    for(const x of [-8.40,8.40]) block("#b5bfbb",x,1.43,-1.57,.17,2.68,2.92);
    for(const side of [-1,1]) {
      block("#c7cfcb",side*4.62,.62,-.115,7.65,1.05,.14);
      block(lineColor,side*4.62,.73,-.032,7.65,.28,.045);
      block("#bfc9c7",side*4.62,2.48,-.115,7.65,.42,.14);
      for(let i=0;i<4;i++) {
        const x=side*(1.75+i*1.87);
        block("#66838a",x,1.70,-.137,1.65,1.10,.072);
        block("#d1d6d1",side*(.86+i*1.87),1.70,-.105,.16,1.36,.15);
      }
      block("#627f83",side*4.26,.59,-2.56,5.65,.16,.53);
      block("#798e90",side*4.26,.91,-2.81,5.65,.65,.12);
      for(const x of [side*2.10,side*5.8]) block("#b1bfbd",x,1.38,-1.32,.05,2.61,.05);
      block("#e7e6d5",side*4.20,2.63,-1.94,7.85,.06,.15);
    }
  }
  // 열린 출입문 너머로 차내 바닥과 손잡이가 보이도록 승객실 쪽에도 깊이를 둔다.
  block("#5b6664",0,.015,-1.38,3.85,.095,2.38);
  block("#445652",0,1.20,-2.65,3.54,2.40,.10);
  block("#a2bbb5",-.89,.60,-2.32,1.48,.13,.47);
  block("#8da39f",-.89,.88,-2.53,1.48,.52,.11);
  for(const x of [-.83,.86]) block("#ddc786",x,1.34,-1.32,.044,2.58,.044);
  block("#f1e6bd",0,2.55,-1.62,3.30,.06,.17);
  batches=fixedBlocks;
  for(const x of [-7.1,7.1]) {
    block("#889698",x,1.73,3.65,.22,3.46,.26);
    block("#9ea9ac",x,3.45,2.22,.21,.25,3.10);
  }
  block("#a2aeae",0,3.60,3.60,16.8,.20,.62);
  block("#a6afaa",0,3.59,.80,16.8,.14,.19);
  block("#dedfc9",-4.34,2.98,.80,.045,1.04,.045);
  block("#dedfc9",-2.74,2.98,.80,.045,1.04,.045);
  block("#303d3b",-3.54,2.49,.80,2.10,.49,.10);
  const sign=document.createElement("canvas");sign.width=512;sign.height=120;
  const ctx=sign.getContext("2d")!;
  ctx.fillStyle="#293d3b";ctx.fillRect(0,0,512,120);ctx.fillStyle=lineColor;ctx.fillRect(0,0,20,120);
  ctx.fillStyle="#eff2eb";ctx.font="600 58px system-ui";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(name.split("(")[0],262,61,470);
  const texture=new CanvasTexture(sign);texture.colorSpace=SRGBColorSpace;
  const signMat=new MeshBasicMaterial({map:texture});const face=new PlaneGeometry(2.03,.445);
  const signMesh=new Mesh(face,signMat);signMesh.position.set(-3.54,2.49,.858);platform.add(signMesh);
  const dummy=new Object3D();
  for(const [parent,blocks] of [[platform,fixedBlocks],[train,carBlocks]] as const) for(const [color,parts] of blocks) {
    const mesh=new InstancedMesh(box,material(color),parts.length);
    parts.forEach(([x,y,z,w,h,d],i)=>{
      dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
    });
    mesh.computeBoundingSphere();instanced.push(mesh);parent.add(mesh);
  }
  function moving(parent:Group,color:string,part:Block,round=false) {
    const mesh=new Mesh(round?sphere:box,material(color));
    mesh.position.set(part[0],part[1],part[2]);mesh.scale.set(part[3],part[4],part[5]);parent.add(mesh);
    return mesh;
  }
  const doors=(coach ? [] : [-1,1]).map(side=>{
    const g=new Group();
    moving(g,"#bcc9c6",[0,1.36,0,.80,2.54,.11]);
    moving(g,"#59767d",[0,1.76,.068,.65,.87,.028]);
    moving(g,lineColor,[0,.73,.07,.79,.28,.033]);
    g.position.set(side*.4,0,.012);train.add(g);return g;
  });
  const people=["#547981","#b27852","#626988","#798463"].map((coat,i)=>{
    const g=new Group(),h=1-i*.035;
    moving(g,coat,[0,1.07,0,.22,.34,.15],true);
    moving(g,"#c99d7e",[0,1.57,0,.151,.187,.145],true);
    moving(g,"#45443e",[0,1.69,-.01,.15,.095,.14],true);
    const legs=[-1,1].map(side=>moving(g,"#48515b",[side*.104,.42,0,.145,.77,.16]));
    for(const side of [-1,1]) moving(g,coat,[side*.226,1.0,0,.095,.43,.14]);
    g.scale.setScalar(h);group.add(g);return {g,legs};
  });
  const clamp=(x:number)=>Math.max(0,Math.min(1,x));
  function animate(seconds:number) {
    const state=stationArrival(seconds);
    const t=state.boardingTime,open=state.doors;
    const pose=poseAt(state.offset);
    train.position.set(pose.x,0,pose.z);train.rotation.y=pose.yaw;
    for(const leaf of leaves){leaf.position.z=Number(leaf.userData.doorSlide)*open;leaf.position.x=-.06*open;}
    doors.forEach((d,i)=>{d.position.x=(i===0?-1:1)*(.40+.82*open);});
    people.forEach(({g,legs},i)=>{
      const progress=clamp((t-1.8-i*1.65)/3.1),startX=(i%2?1:-1)*(1.05+i*.34);
      const parent=progress===1?train:group;
      if(g.parent!==parent) parent.add(g);
      const x=startX*(1-clamp(progress/.60))+(i%2?.83:-.83)*clamp((progress-.74)/.26);
      g.position.set(x,.04,1.60+i*.36-progress*(3.3+i*.36));
      const walk=progress>0&&progress<1?Math.sin(progress*28)*.26:0;
      legs[0].rotation.x=walk;legs[1].rotation.x=-walk;
    });
    return state.phase==="arriving" ? "진입 중" : state.phase==="departing" ? "출발" :
      open>0 ? (t>=13.55 ? "문 닫는 중" : "문 열림") : "정차";
  }
  animate(0);
  return {group:root,animate,dispose(){asset?.dispose();texture.dispose();signMat.dispose();face.dispose();for(const m of instanced)m.dispose();box.dispose();sphere.dispose();for(const m of materials.values())m.dispose();}};
}
