import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, DynamicDrawUsage, LinearFilter,
  Mesh, MeshBasicMaterial, SRGBColorSpace, type Scene, type Matrix4 } from "three";

const columns=4, rows=16, capacity=columns*rows;
const cellWidth=256, cellHeight=64;

// 보이는 차량의 전면 행선판을 한 텍스처에 모은다. 한글과 영문 접두사도 보존한다.
function createBoardPage(scene:Scene) {
  const canvas=document.createElement("canvas");
  canvas.width=columns*cellWidth;
  canvas.height=rows*cellHeight;
  const ctx=canvas.getContext("2d")!;
  const texture=new CanvasTexture(canvas);
  texture.colorSpace=SRGBColorSpace;
  texture.minFilter=LinearFilter;
  texture.generateMipmaps=false;
  const geometry=new BufferGeometry();
  const material=new MeshBasicMaterial({map:texture,side:DoubleSide,toneMapped:false});
  const mesh=new Mesh(geometry,material);
  mesh.frustumCulled=false;
  scene.add(mesh);
  const free=Array.from({length:capacity},(_,i)=>capacity-i-1);
  let positions=new Float32Array(0), uvs=new Float32Array(0), used=0;
  return {
    free,
    paint(slot:number, name:string) {
      const x=(slot%columns)*cellWidth, y=Math.floor(slot/columns)*cellHeight;
      ctx.fillStyle="#11191c"; ctx.fillRect(x,y,cellWidth,cellHeight);
      ctx.font='750 52px system-ui, sans-serif';
      ctx.textAlign="center"; ctx.textBaseline="middle"; ctx.fillStyle="#ffd26b";
      ctx.fillText(name,x+cellWidth/2,y+cellHeight/2,cellWidth-16);
      texture.needsUpdate=true;
    },
    reset() { used=0; },
    add(slot:number, template:BufferGeometry, matrix:Matrix4) {
      const pos=template.getAttribute("position"), uv=template.getAttribute("uv");
      const need=used+pos.count;
      if (positions.length < need*3) {
        const size=Math.max(192,2**Math.ceil(Math.log2(need)));
        // 이전 GPU 버퍼를 해제한 뒤 이번 프레임에 이미 쓴 표지판도 새 버퍼로 옮긴다.
        geometry.dispose();
        const p=new Float32Array(size*3), t=new Float32Array(size*2);
        p.set(positions); t.set(uvs); positions=p; uvs=t;
        geometry.setAttribute("position",new BufferAttribute(positions,3).setUsage(DynamicDrawUsage));
        geometry.setAttribute("uv",new BufferAttribute(uvs,2).setUsage(DynamicDrawUsage));
      }
      const col=slot%columns, row=Math.floor(slot/columns), e=matrix.elements;
      for (let i=0;i<pos.count;i++,used++) {
        const x=pos.getX(i),y=pos.getY(i);
        positions[3*used]=e[0]*x+e[4]*y+e[12];
        positions[3*used+1]=e[1]*x+e[5]*y+e[13];
        positions[3*used+2]=e[10]*pos.getZ(i);
        uvs[2*used]=(col+(1+uv.getX(i)*(cellWidth-2))/cellWidth)/columns;
        uvs[2*used+1]=(rows-1-row+(1+uv.getY(i)*(cellHeight-2))/cellHeight)/rows;
      }
    },
    finish() {
      mesh.visible=used>0;
      geometry.setDrawRange(0,used);
      if (!used) return;
      for (const name of ["position","uv"]) {
        const attr=geometry.getAttribute(name) as BufferAttribute;
        attr.clearUpdateRanges(); attr.addUpdateRange(0,used*attr.itemSize); attr.needsUpdate=true;
      }
    },
    dispose() { scene.remove(mesh); geometry.dispose(); material.dispose(); texture.dispose(); },
  };
}

export function createNumberBoards(scene:Scene) {
  type Page=ReturnType<typeof createBoardPage>;
  const pages:Page[]=[];
  const slots=new Map<string,{page:Page;slot:number}>();
  return {
    begin(names:ReadonlySet<string>) {
      for (const p of pages) p.reset();
      for (const [name,entry] of slots) {
        if (!names.has(name)) { entry.page.free.push(entry.slot); slots.delete(name); }
      }
      for (const name of names) {
        if (slots.has(name)) continue;
        let page=pages.find(p=>p.free.length>0);
        if (!page) { page=createBoardPage(scene); pages.push(page); }
        const slot=page.free.pop()!;
        page.paint(slot,name);
        slots.set(name,{page,slot});
      }
    },
    add(name:string, geometry:BufferGeometry, matrix:Matrix4) {
      const entry=slots.get(name);
      if (entry) entry.page.add(entry.slot,geometry,matrix);
    },
    finish() { for (const page of pages) page.finish(); },
    dispose() { for (const page of pages) page.dispose(); },
  };
}
