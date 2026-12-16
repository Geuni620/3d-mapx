import * as THREE from "three";
import { floorColors, type PlatformAppearance, type StationPhoto } from "./station-photographs";
import { surfacesForPhoto, surfaceUrl, type SurfaceKind } from "./station-surfaces";

const entranceWidths: Partial<Record<SurfaceKind, number>> = {sign:.40,door:3.32,wall:3.25,entrance:3.48};

// 좌표는 사진에 보이는 한 구간의 비례를 위한 모형 좌표다. 실제 지도 위치·시설 치수로 쓰지 않는다.
export function createStationPhotoModel(photo: StationPhoto, repaint: () => void, entranceWidth?: number) {
  const group = new THREE.Group();
  const cube = new THREE.BoxGeometry();
  const cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const textures: THREE.Texture[] = [];
  const extraGeometry: THREE.BufferGeometry[] = [];
  const extraMaterials: THREE.Material[] = [];
  let floorMesh: THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial> | undefined;
  const hallPiers: THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>[] = [];
  let tiledWall: THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial> | undefined;
  function solid(x: number, y: number, z: number, w: number, h: number, d: number, color: string, round = false, glass = false) {
    let material = materials.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness: glass ? 0.24 : 0.72,
        transparent: glass, opacity: glass ? 0.43 : 1, depthWrite: !glass });
      materials.set(color, material);
    }
    const mesh = new THREE.Mesh(round ? cylinder : cube, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    mesh.castShadow = !glass;
    mesh.receiveShadow = !glass;
    group.add(mesh);
    return mesh;
  }
  function beam(ax: number, ay: number, bx: number, by: number, z: number, width: number, depth: number, color: string) {
    const mesh = solid((ax + bx) / 2, (ay + by) / 2, z, Math.hypot(bx - ax, by - ay), width, depth, color);
    mesh.rotation.z = Math.atan2(by - ay, bx - ax);
  }
  function sign(x: number, y: number, z: number, width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
    const canvas = document.createElement("canvas");
    canvas.width = 512; canvas.height = 80;
    paint(canvas.getContext("2d")!);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    textures.push(texture);
    const board = solid(x,y,z,width,height,0.08,"#fffffe");
    board.material.map = texture;
  }
  function roof(style: PlatformAppearance["roof"]) {
    if (!style || style === "open") return;
    const level = 3.65, finish = photo.platform?.roofColor;
    // 천장의 절반을 열어 관찰면의 안전문과 기둥을 같이 볼 수 있게 한다.
    const back = -2.9, span = 6.2;
    if (style === "arch" || style === "pitched") {
      const steps = style === "arch" ? 10 : 2;
      const rise = (t: number) => style === "arch" ? Math.sin(Math.PI * t) * 0.9 : (1 - Math.abs(2 * t - 1)) * 0.8;
      for (let i = 0; i < steps; i++) {
        beam(-2.6 + 5.2*i/steps, level + rise(i/steps), -2.6 + 5.2*(i+1)/steps, level + rise((i+1)/steps), back, 0.13, span, finish ?? "#d2c9b9");
      }
    } else if (style === "flat") {
      solid(0, level, back, 5.25, 0.18, span, finish ?? "#d1cdc2");
      for (let z = -5.6; z < 0.3; z += 1.25) solid(0, level-0.105, z, 5.18, 0.025, 0.035, "#a7a69e");
    } else {
      const steel = finish ?? (style === "exposed" ? "#4b5352" : "#617a77");
      if (style !== "exposed") {
        beam(-2.65, level, -0.5, level+0.48, back, 0.13, span, steel);
        beam(0.5, level+0.48, 2.65, level, back, 0.13, span, steel);
        solid(0, level+0.48, back, 1.02, 0.12, span, style === "skylight" ? "#e1eeeb" : steel);
      }
      for (const z of [-5.7,-3.7,-1.7,0.05]) {
        solid(0, level-0.19, z, 5.15, 0.13, 0.14, steel);
        beam(-2.45, level-0.16, 0, level+0.34, z, 0.10, 0.11, steel);
        beam(0, level+0.34, 2.45, level-0.16, z, 0.10, 0.11, steel);
      }
      if (style === "skylight") {
        for (let z = -5.8; z < 0.2; z += 0.34) solid(0,level+0.56,z,1.02,0.018,0.018,"#a7b6af");
      }
    }
  }
  if (photo.platform) {
    const p = photo.platform;
    const floor = solid(0, -0.16, 0, 5.2, 0.32, 12.4, "#ffffff");
    floorMesh = floor;
    const tile = document.createElement("canvas");
    tile.width = tile.height = 128;
    const ctx = tile.getContext("2d")!;
    ctx.fillStyle = p.floor ? floorColors[p.floor] : "#939a99";
    ctx.fillRect(0,0,128,128);
    ctx.fillStyle = "#35403f44";
    if (p.pattern === "checker") { ctx.fillRect(0,0,64,64); ctx.fillRect(64,64,64,64); }
    if (p.pattern === "crossbands") ctx.fillRect(0,44,128,27);
    if (p.pattern === "diagonal") {
      ctx.strokeStyle = "#deded2"; ctx.lineWidth = 8;
      for (const x of [-128,0,128]) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x+128,128); ctx.stroke(); }
    }
    const tileSize = p.pattern === "small-tiles" ? 32 : 64;
    for (let i=0; i<128; i+=tileSize) { ctx.fillRect(i,0,1.5,128); ctx.fillRect(0,i,128,1.5); }
    const tileTexture = new THREE.CanvasTexture(tile);
    textures.push(tileTexture);
    tileTexture.colorSpace = THREE.SRGBColorSpace;
    tileTexture.wrapS = tileTexture.wrapT = THREE.RepeatWrapping;
    tileTexture.repeat.set(4,9);
    floor.material.map = tileTexture;
    if (p.tactile) {
      solid(1.67,0.025,0,0.32,0.05,12.3,"#d4a948");
      for (let z=-5.9; z<6; z+=0.45) solid(1.67,0.052,z,0.26,0.011,0.025,"#a58036");
    }
    if (p.screenDoors) {
      for (let z=-5.5; z<=5.5; z+=2) {
        solid(2.38,1.05,z,0.055,2.06,1.91,"#6c9698",false,true);
        solid(2.38,1.06,z-0.95,0.12,2.12,0.09,"#485553");
        solid(2.38,1.05,z,0.082,2.06,0.038,"#536160");
        solid(2.38,0.78,z,0.08,0.052,1.92,"#677573");
        solid(2.38,0.16,z,0.09,0.30,1.9,"#9da4a0");
      }
      solid(2.38,2.25,-0.5,0.24,0.32,12.0,"#d0d2ca");
      if (p.stripe) solid(2.244,2.15,-0.5,0.032,0.045,12.0,p.stripe);
    }
    if (p.pillar) {
      for (const z of [-5.3,-1.2,3.5]) solid(-1.2,1.81,z,0.45,3.62,0.45,p.pillarColor ?? "#bdbbb0",p.pillar==="round");
    }
    roof(p.roof);
    if (p.continuousLighting) {
      solid(2.43,2.96,-2.90,.12,1.25,6.20,"#c4c7c5");
      for (const x of [-1.85,1.32]) solid(x,3.52,-2.86,.075,.055,5.92,"#fff8de");
    }
    if (p.hangingSign === "transfer-exit" && !surfacesForPhoto(photo.page).some(s=>s.surface==="sign")) {
      for (const x of [-1.42,1.03]) solid(x,3.29,-0.51,0.035,0.46,0.035,"#4a4e46");
      sign(-0.2,2.99,-0.5,3.1,0.42,context => {
        context.fillStyle = "#dadbd1"; context.fillRect(0,0,512,80);
        context.fillStyle = "#eabd52"; context.fillRect(284,0,228,80);
        context.fillStyle = "#28302b"; context.font = "bold 34px sans-serif";
        context.fillText("← ⑨ 갈아타는 곳",12,53); context.fillText("나가는 곳 ↑",305,53);
      });
    }
  } else if (photo.facade === "green-grid") {
    solid(0,2,0,10.4,4,2.5,"#ccc4ad");
    solid(-1.8,2.95,1.28,5.5,1.18,0.07,"#567e73");
    solid(-1.8,1.16,1.28,4.6,1.95,0.08,"#639086");
    solid(3.3,1.98,1.28,3.5,3.38,0.08,"#53867b");
    for (let y=0.61; y<3.8; y+=0.46) solid(3.3,y,1.34,3.48,0.045,0.04,"#a9ada0");
    for (const x of [-3.5,-2.4,-1.3,-0.2,2.4,3.4,4.4]) solid(x,1.92,1.33,0.045,3.2,0.03,"#9da49a");
    solid(-2,2.18,1.55,5.3,0.18,0.72,"#b9bcb4");
  } else if (photo.facade === "rounded-glass") {
    solid(0,0.7,0,9.6,1.4,3.2,"#aaa59b");
    solid(2,2,0,5.6,3.05,2.7,"#7e8d90");
    solid(-2,2.65,0,4.6,2.8,3.1,"#536970",true);
    for (const y of [1.55,2.15,2.88,3.68]) solid(-2,y,0,4.66,0.14,3.16,"#a0a49c",true);
  } else if (photo.publicSpace === "transfer-hall") {
    floorMesh=solid(0,-.13,0,7.8,.26,7.4,"#e2dbcc");
    solid(-.23,.003,-.73,3.25,.006,4.85,"#cdc5b4");
    for (const x of [-2.8,2.8]) {
      for (const z of [-2.8,-.2]) hallPiers.push(solid(x,1.52,z,.68,3.04,.7,"#83b4bb"));
    }
    solid(.8,.014,0,.36,.026,7.35,"#c9a752");
    solid(0,3.12,-1.65,7.85,.18,4.05,"#cbc9bc");
    for (const x of [-1.74,1.8]) solid(x,3.01,-1.55,.16,.03,3.45,"#fffbea");
    for (const x of [-1.55,1.55]) solid(x,2.9,-.2,.04,.45,.04,"#5e655f");
  } else if (photo.publicSpace === "gray-street-entrance") {
    for (let i=0;i<3;i++) solid(0,.07*(3-i),2.0+i*.35,3.42,.14*(3-i),.36,"#a19e96");
    solid(0,.225,-.55,4.9,.45,5.0,"#aaa9a0");
    for (const x of [-2.07,2.07]) {
      solid(x,1.87,1.73,.76,2.89,.52,"#87949c");
      solid(x,.83,-.45,.17,.81,4.45,"#63717a");
      solid(x,2.0,-.45,.10,1.58,4.45,"#829799",false,true);
    }
    solid(0,3.20,-.48,4.91,.63,4.98,"#9aa6ac");
    solid(0,.461,2.0,3.0,.025,.23,"#c5a049");
    solid(-2.86,1.64,2.20,.39,3.28,.18,"#49565d");
  } else if (photo.publicSpace === "blue-tile-hall") {
    solid(0,-0.1,0,6.8,0.20,7,"#b7ada5");
    solid(0,1.45,-3.1,6.8,2.9,0.2,"#7b8ea2");
    solid(2.7,1.45,-1.4,0.2,2.9,3.4,"#7b8ea2");
    for (let x=-3.2;x<3.4;x+=0.39) solid(x,1.45,-2.99,0.015,2.9,0.016,"#b6bfbb");
    for (let y=0.16;y<2.9;y+=0.39) solid(0,y,-2.99,6.8,0.015,0.016,"#b6bfbb");
    solid(0,1.75,-2.97,6.8,0.22,0.038,"#d3b74f");
    solid(2.58,1.75,-1.4,0.039,0.22,3.4,"#d3b74f");
    solid(-1.2,0.012,0,0.36,0.024,6.7,"#cbb25a");
    solid(0,3.03,-1.85,6.85,0.19,2.62,"#d0caba");
  } else if (photo.publicSpace === "metal-entrance") {
    solid(0,-0.13,0,4.6,0.26,6.8,"#aaaaa2");
    for (const x of [-2.05,2.05]) {
      solid(x,0.5,0,0.16,0.95,6.4,"#bbc1bb");
      for (const z of [-2.9,0,2.9]) solid(x,1.55,z,0.19,3.1,0.2,"#929c9c");
    }
    solid(0,3.12,0,4.4,0.23,6.45,"#afb4ae");
    for (const z of [-2.7,-1.2,0.3,1.8,2.9]) solid(0,2.985,z,4.12,0.035,0.08,"#fff1c7");
  } else if (photo.publicSpace === "tiled-nameboard") {
    tiledWall=solid(0,1.45,0,6.4,2.9,.08,"#d1d0cb");
    if (photo.wallStripe) solid(0,.29,.045,6.4,.24,.012,photo.wallStripe);
  } else if (photo.publicSpace === "mall-passage") {
    floorMesh=solid(0,-.09,0,5.6,.18,10.4,"#dbd8ce");
    tiledWall=solid(2.8,1.6,0,.1,3.2,10.4,"#d9d4c8");
    solid(-2.8,1.6,-2.5,.1,3.2,5.4,"#d4d0c6");
    solid(0,3.26,-2.4,5.74,.12,5.6,"#e9e6dc");
    for (const z of [-4.5,-3,-1.5]) solid(0,3.18,z,.91,.03,.49,"#fffbf3");
  } else if (photo.publicSpace === "transfer-sign-wall") {
    solid(0,-.07,.15,7.0,.14,3.9,"#a3a39a");
    tiledWall=solid(0,1.75,-1.52,7.0,3.5,.16,"#e0e0dc");
    // 사진 속 천장걸이 표지는 벽면의 게시판보다 앞으로 돌출되어 있다.
    for (const x of [-.99,1.13]) solid(x,3.13,-.45,.034,.60,.034,"#858a87",true);
    solid(.07,2.69,-.45,3.35,.42,.13,"#332854");
    for (const x of [-2.34,-.67,1.76]) {
      solid(x,1.40,-1.33,1.48,1.04,.12,"#48555c");
      solid(x,1.38,-1.256,1.38,.87,.03,"#cbd3cf");
      solid(x,1.78,-1.234,1.37,.08,.012,"#a6b6bb");
    }
    for (let i=0;i<7;i++) for (let j=0;j<3;j++) {
      solid(i-3,3.53,j*.91-1.06,.992,.10,.90,"#c4c4bb");
      if (j===1 && (i===1 || i===5)) solid(i-3,3.466,-.15,.48,.027,.46,"#fffbe7");
    }
  } else if (photo.publicSpace === "exit-pylon") {
    solid(0,.54,0,.18,1.08,.14,"#707a7a");
    solid(0,.02,0,.35,.04,.30,"#697273");
  } else if (photo.publicSpace === "blue-portal") {
    solid(0,-0.12,0,6.0,0.24,3.5,"#948e84");
    for (const x of [-2.6,2.6]) solid(x,1.75,-0.2,0.95,3.50,0.95,"#aaa8a1",true);
    solid(0,1.31,0,4.48,2.52,0.07,"#678b89",false,true);
    for (const x of [-2.13,-0.99,0.99,2.13]) solid(x,1.31,0.06,0.075,2.52,0.06,"#8a9795");
    sign(0,2.9,0.12,4.65,0.55,ctx => {
      ctx.fillStyle="#223965"; ctx.fillRect(0,0,512,80); ctx.fillStyle="#fff";
      ctx.font="bold 41px sans-serif"; ctx.fillText("지행   Jihaeng",85,57);ctx.fillText("1",457,57);
    });
  }
  for (const sample of surfacesForPhoto(photo.page)) {
    const tex = new THREE.TextureLoader().load(surfaceUrl(sample),repaint);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    textures.push(tex);
    if (sample.surface==="floor") {
      if (!floorMesh) {
        const y=photo.publicSpace ? 0.018 : 0;
        floorMesh=solid(0,y,0,6.4,0.12,7.2,"#fffefd");
      }
      tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
      tex.repeat.set(floorMesh.scale.x/1.8,floorMesh.scale.z/1.8);
      floorMesh.material.map=tex;
      floorMesh.material.color.set("#ffffff");
      floorMesh.material.needsUpdate=true;
    } else if (sample.surface==="wall" && tiledWall) {
      tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
      if(photo.publicSpace==="transfer-sign-wall") tex.repeat.set(4,4);
      else tex.repeat.set(photo.publicSpace==="mall-passage" ? 4 : 5.5,2.5);
      tiledWall.material.map=tex;tiledWall.material.color.set("#ffffff");tiledWall.material.needsUpdate=true;
    } else if (sample.surface==="wall" && hallPiers.length) {
      tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
      tex.repeat.set(1,4.4);
      for (const pier of hallPiers) {
        pier.material.map=tex;
        pier.material.color.set("#ffffff");
        pier.material.needsUpdate=true;
      }
    } else {
      const width = photo.publicSpace==="gray-street-entrance" ? entranceWidths[sample.surface] ?? 3 :
        photo.publicSpace==="transfer-hall" && sample.surface==="sign" ? 5.15 :
        photo.publicSpace==="transfer-sign-wall" && sample.surface==="sign" ? 3.32 :
        sample.surface==="door" ? Math.min(9.4,2.15*sample.aspect) :
        sample.surface==="sign" ? (sample.aspect<1 ? 0.55 : 3.7) : sample.surface==="facade" ? 5.0 : 3.0;
      const height = Math.min(4.2,width/sample.aspect);
      const actualWidth = height*sample.aspect;
      const face=new THREE.PlaneGeometry(actualWidth,height);
      const material=new THREE.MeshBasicMaterial({map:tex,side:THREE.DoubleSide});
      const plane=new THREE.Mesh(face,material);
      extraGeometry.push(face);extraMaterials.push(material);
      if (photo.platform && sample.surface==="sign") {
        plane.position.set(-0.16,2.98,-0.51);
        for (const x of [-1.4,1.08]) solid(x,3.4,-0.52,0.035,0.58,0.035,"#515954");
      } else if (photo.platform && sample.surface==="door") {
        plane.rotation.y=-Math.PI/2;plane.position.set(2.30,height/2+0.04,0);
      } else if (photo.platform && sample.surface==="roof") {
        // 촬영된 천장면은 열린 단면 안쪽에 두어 아래에서 볼 수 있게 한다.
        plane.rotation.x=Math.PI/2;plane.position.set(0,3.50,-3.0);
      } else if (photo.platform) {
        plane.position.set(-0.4,1.7,-5.85);
      } else if (photo.facade==="green-grid") {
        plane.position.set(-1.3,2.0,1.95);
      } else if (photo.facade==="rounded-glass") {
        plane.position.set(-2.0,3.08,1.58);
      } else if (photo.publicSpace==="gray-street-entrance") {
        // oxlint-disable-next-line oxc/approx-constant -- 실측 좌표(m)이며 LN10과 무관하다.
        if (sample.surface==="sign") plane.position.set(-2.86,3.28-height/2,2.302);
        else if (sample.surface==="door") plane.position.set(0,.45+height/2,1.65);
        else if (sample.surface==="wall") {
          plane.rotation.y=Math.PI/2;plane.position.set(2.169,1.95,-.43);plane.scale.y=1.54/height;
        } else plane.position.set(0,2.85,2.018);
      } else if (photo.publicSpace==="transfer-sign-wall" && sample.surface==="sign") {
        plane.position.set(.07,2.90-height/2,-.379);
      } else if (photo.publicSpace==="transfer-hall") {
        plane.position.set(0,2.65,-.18);
      } else if (photo.publicSpace==="blue-tile-hall") {
        plane.position.set(0,1.55,-2.925);
      } else if (photo.publicSpace==="tiled-nameboard") {
        plane.position.set(0,1.61,.058);
      } else if (photo.publicSpace==="exit-pylon") {
        const center=1.02+height/2;
        solid(0,center,0,actualWidth+.026,height+.02,.145,"#36474c");
        plane.position.set(0,center,.075);
      } else if (photo.publicSpace==="blue-portal") {
        plane.position.set(0,2.93,0.185);
      } else if (photo.publicSpace==="metal-entrance") {
        plane.position.set(0,2.84,3.18);
      } else if (sample.surface==="roof") {
        plane.rotation.x=-Math.PI/2;
        plane.position.y=2.5;
      } else {
        plane.position.set(0,height/2,sample.surface==="wall" ? -.06 : 0);
      }
      group.add(plane);
    }
  }
  if (photo.publicSpace==="gray-street-entrance" && entranceWidth) {
    // 양쪽 전면 기둥(중심 ±2.07, 폭 0.76) 사이의 유효폭을 공사 등록값에 맞춘다.
    group.scale.x=entranceWidth/(2*2.07-.76);
  }
  return { group, dispose() { cube.dispose(); cylinder.dispose(); textures.forEach(texture => texture.dispose());
    extraGeometry.forEach(g=>g.dispose());extraMaterials.forEach(m=>m.dispose());for (const m of materials.values()) m.dispose(); } };
}
