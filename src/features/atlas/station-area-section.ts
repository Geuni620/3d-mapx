import * as THREE from "three";
import type { StationArea } from "../subway/station-area";

/** 등록 면적과 깊이를 보존하는 독립 단면. 위치와 종횡비를 모르는 층을 출구 좌표에 맞추지 않는다. */
export function buildAreaSection(section:NonNullable<StationArea["section"]>) {
  const group=new THREE.Group();
  const shell=new THREE.Group();
  group.add(shell);
  const geometries:THREE.BufferGeometry[]=[];
  const materials:THREE.Material[]=[];
  const textures:THREE.Texture[]=[];
  const edgeMaterial=new THREE.LineBasicMaterial({color:0x657c78});
  materials.push(edgeMaterial);
  const length=Math.sqrt(section.platform*14);
  const platformWidth=section.platform/length;
  const hallWidth=section.hall/length;
  const hallY=-section.depth*.5;
  const hallZ=-(hallWidth*.5+platformWidth*.48);
  function slab(parent:THREE.Group,x:number,y:number,z:number,w:number,h:number,d:number,color:number) {
    const geometry=new THREE.BoxGeometry(w,h,d);
    const material=new THREE.MeshStandardMaterial({color,roughness:.84});
    const mesh=new THREE.Mesh(geometry,material);
    mesh.position.set(x,y,z);
    mesh.castShadow=true;mesh.receiveShadow=true;
    const edges=new THREE.EdgesGeometry(geometry);
    mesh.add(new THREE.LineSegments(edges,edgeMaterial));
    parent.add(mesh);geometries.push(geometry,edges);materials.push(material);
  }
  function tag(parent:THREE.Group,text:string,x:number,y:number,z:number,color:string) {
    const canvas=document.createElement("canvas");canvas.width=768;canvas.height=96;
    const ctx=canvas.getContext("2d")!;
    ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(0,0,768,96,15);ctx.fill();
    ctx.fillStyle="#ffffff";ctx.font="600 47px system-ui";ctx.textAlign="center";ctx.textBaseline="middle";
    ctx.fillText(text,384,49,735);
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
    const mat=new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false});
    const sprite=new THREE.Sprite(mat);sprite.renderOrder=2;
    sprite.position.set(x,y,z);sprite.scale.set(length*.32,length*.04,1);
    parent.add(sprite);textures.push(texture);materials.push(mat);
  }
  // 후면과 한쪽 단면만 남겨 위층과 아래층을 동시에 읽는다. 마감색과 벽 높이는 도식이다.
  slab(shell,0,hallY-.55,hallZ,length,1.1,hallWidth,0xd9c9ad);
  slab(shell,0,hallY+2.0,hallZ-hallWidth/2,length,4,.45,0xe4dac9);
  slab(shell,-length/2,hallY+2.0,hallZ,.45,4,hallWidth,0xe4dac9);
  const positions=section.layout==="섬식" ? [0] : [-platformWidth*.46,platformWidth*.46];
  for (const z of positions) slab(group,0,-section.depth-.60,z,length,1.2,platformWidth/positions.length,0x669e98);
  tag(shell,"대합실  "+section.hall.toLocaleString("ko-KR")+" ㎡",-length*.19,hallY+5,hallZ,"#695c49");
  tag(group,section.layout+" 승강장  "+section.platform.toLocaleString("ko-KR")+" ㎡",length*.19,-section.depth+2,platformWidth*.43,"#275e59");
  // 지표와 승강장 높이를 같은 수직 기준으로 잰다. 대합실을 옆으로 펼친 거리는 도식값이다.
  const x=length*.57;
  const points=[new THREE.Vector3(x,0,0),new THREE.Vector3(x,-section.depth,0)];
  const measurement=new THREE.BufferGeometry().setFromPoints(points);
  const ruler=new THREE.Line(measurement,edgeMaterial);group.add(ruler);geometries.push(measurement);
  for (const y of [0,-section.depth]) slab(group,x,y,0,3,.18,.4,0x647a78);
  return {group,shell,sitePin:undefined,dispose(){
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
  }};
}
