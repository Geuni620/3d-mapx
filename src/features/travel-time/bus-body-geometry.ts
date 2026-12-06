import {
  BoxGeometry, BufferGeometry, CircleGeometry, Color, CylinderGeometry, ExtrudeGeometry,
  Float32BufferAttribute, Shape, TorusGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { busDimensions, type BusBody } from "./bus-body-types";

type Point = [number, number, number];
type Quad = [Point, Point, Point, Point];

function quad(corners: Quad) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position",new Float32BufferAttribute([0,1,2,0,2,3].flatMap(i=>corners[i]),3));
  geometry.setAttribute("uv",new Float32BufferAttribute([0,0,1,0,1,1,0,0,1,1,0,1],2));
  geometry.computeVertexNormals();
  return geometry;
}

function merge(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts)!;
  parts.forEach(part=>part.dispose());
  return geometry;
}

// +X가 진행 방향, -Y가 승차문, +Z가 지붕이다. 표지판 UV는 차량 앞·오른쪽에서 정방향이다.
export function createBusGeometry(kind: BusBody = "city") {
  const {length,width,roof} = busDimensions[kind];
  const front = length/2, side = width/2;
  const trim: BufferGeometry[] = [], lamps: BufferGeometry[] = [], signs: BufferGeometry[] = [];
  const paint = (target:BufferGeometry[], source:BufferGeometry, hex:string) => {
    const part = source.index ? source.toNonIndexed() : source;
    if (part !== source) source.dispose();
    const colors = new Float32Array(part.getAttribute("position").count*3), rgb = new Color(hex);
    for (let i=0;i<colors.length;i+=3) rgb.toArray(colors,i);
    part.setAttribute("color",new Float32BufferAttribute(colors,3));
    target.push(part);
  };
  function box(size:Point, center:Point, color:string, target=trim) {
    paint(target,new BoxGeometry(...size).translate(...center),color);
  }
  let body:BufferGeometry;
  if (kind === "ferry") {
    const hull = new Shape();
    hull.moveTo(-front+.6,-.92);
    hull.lineTo(front-4,-.92); hull.quadraticCurveTo(front-1,-.75,front,0);
    hull.quadraticCurveTo(front-1,.75,front-4,.92);
    hull.lineTo(-front+.6,.92); hull.closePath();
    body = merge([-1,1].map(sign => new ExtrudeGeometry(hull,{depth:1.05,bevelEnabled:false,curveSegments:5})
      .translate(0,sign*side*.72,.02)));
    box([length-4,width-.25,.35],[-.45,0,1.12],"#f0f1e8");
    box([length-8,width-1.3,2.2],[-.8,0,2.36],"#dce6e5");
    for (const sign of [-1,1]) {
      for (let i=0;i<10;i++) box([1.95,.04,1.08],[-11+i*2.23,sign*(side-.64),2.62],"#294b58");
      for (const x of [-9,7]) paint(trim,new TorusGeometry(.39,.10,6,16).rotateX(Math.PI/2)
        .translate(x,sign*(side-.55),1.85),"#f68a43");
      box([3.1,.13,.11],[12.1,sign*(side-.23),1.95],"#8fa7ac");
      for (const x of [10.65,12.1,13.55]) box([.085,.085,.69],[x,sign*(side-.23),1.59],"#879fa4");
      for (const x of [5.7,7.3,8.9]) box([1.43,.05,.53],[x,sign*(side-1.09),4.05],"#335767");
    }
    box([length-7,width-.8,.20],[-.8,0,3.55],"#d6e4e4");
    box([5.9,width-2.2,.82],[7.65,0,4.02],"#e7eeed");
    box([.08,width-2.65,.55],[10.62,0,4.05],"#284657");
    box([6.1,width-1.95,.14],[7.65,0,roof],"#d4dedf");
    signs.push(quad([[10.67,-2.25,3.85],[10.67,2.25,3.85],[10.67,2.25,4.32],[10.67,-2.25,4.32]]));
    box([.25,.25,.18],[10.4,-2.7,4.52],"#a5efa5",lamps);
    box([.25,.25,.18],[10.4,2.7,4.52],"#ff665c",lamps);
  } else {
    const compact = kind==="village", highDeck=kind==="coach" || kind==="airport";
    const wheel=compact ? .37 : .46, rearAxle=-length*.277, frontAxle=length*.273;
    const belt=highDeck ? 1.84 : compact ? 1.21 : 1.44;
    const rake=highDeck ? .73 : compact ? .42 : .28;
    const glassTop=roof-.26;
    const nose=(z:number)=>front-.05-rake*(z-belt)/(glassTop-belt);
    const profile=new Shape();
    profile.moveTo(-front+.08,wheel);
    for(const x of [rearAxle,frontAxle]) {
      profile.lineTo(x-wheel-.08,wheel);
      profile.absarc(x,wheel,wheel+.08,Math.PI,0,true);
    }
    profile.lineTo(front-.27,wheel); profile.quadraticCurveTo(front-.05,wheel,front-.05,.84);
    profile.lineTo(front-.05,belt); profile.lineTo(nose(glassTop),glassTop);
    profile.quadraticCurveTo(nose(glassTop)-.12,roof,nose(glassTop)-.4,roof);
    profile.lineTo(-front+.39,roof); profile.quadraticCurveTo(-front+.06,roof,-front+.06,roof-.36);
    profile.closePath();
    body=new ExtrudeGeometry(profile,{depth:width-.08,bevelEnabled:true,bevelSize:.035,bevelThickness:.04,bevelSegments:2,curveSegments:6})
      .rotateX(Math.PI/2).translate(0,side-.04,0);
    const windowBottom=belt+.14, windowTop=roof-.27;
    const glassLength=length-rake-1, glazingCenter=-rake/2, windows=compact ? 5 : highDeck ? 6 : 8;
    const doorWidth=compact ? .80 : 1.03;
    const doors = highDeck || compact ? [front-rake-.56] : [-.25,front-rake-.87];
    function sidePanel(sign:number, x0:number, x1:number, z0:number, z1:number, hex:string, cutDoors=false) {
      // 유리, 창틀과 반사 띠는 같은 평면을 나눠 써서 시점에 따라 깊이 순서가 뒤집히지 않는다.
      let spans=[[x0,x1]];
      if (sign===-1 && cutDoors) for (const door of doors) {
        const left=door-doorWidth/2,right=door+doorWidth/2;
        spans=spans.flatMap(([a,b])=>[[a,Math.min(left,b)],[Math.max(a,right),b]]).filter(([a,b])=>b>a);
      }
      const y=sign*(side+.052);
      for (const [a,b] of spans) {
        const [left,right]=sign===-1 ? [a,b] : [b,a];
        paint(trim,quad([[left,y,z0],[right,y,z0],[right,y,z1],[left,y,z1]]),hex);
      }
    }
    for(const sign of [-1,1]) {
      const y=sign*(side+.007), left=glazingCenter-glassLength/2, right=left+glassLength;
      sidePanel(sign,left,right,windowBottom-.04,windowBottom+.03,"#17262f",true);
      sidePanel(sign,left,right,windowTop-.03,windowTop+.04,"#17262f",true);
      for(let i=0;i<windows;i++) {
        const pitch=glassLength/windows, a=left+i*pitch, b=a+pitch;
        const glass=highDeck ? "#2e4657" : i%2 ? "#385663" : "#405e69";
        sidePanel(sign,a,a+.075,windowBottom+.03,windowTop-.03,"#17262f",true);
        sidePanel(sign,a+.075,b,windowBottom+.03,windowTop-.20,glass,true);
        sidePanel(sign,a+.075,b,windowTop-.20,windowTop-.15,"#82969b",true);
        sidePanel(sign,a+.075,b,windowTop-.15,windowTop-.03,glass,true);
      }
      sidePanel(sign,left,right,belt-(kind==="airport" ? .19 : .075),belt+.01,"#e4e9df",true);
      if (highDeck) {
        const bays=kind==="airport" ? 4 : 3, span=frontAxle-rearAxle-1.4;
        for(let i=0;i<bays;i++) {
          const x=rearAxle+.7+span*(i+.5)/bays;
          if (kind==="airport") box([span/bays-.04,.030,.79],[x,y,1.04],"#bfcbd0");
          box([.025,.031,.78],[x-span/bays/2,y,1.01],"#354752");
          box([.27,.055,.048],[x,y,1.36],kind==="airport" ? "#354752" : "#c8d3d5");
        }
      }
      for(const axle of [rearAxle,frontAxle]) {
        paint(trim,new CylinderGeometry(wheel,wheel,.3,16).translate(axle,sign*(side-.17),wheel),"#20262a");
        paint(trim,new CylinderGeometry(wheel*.55,wheel*.55,.035,12).translate(axle,sign*(side-.008),wheel),"#87939a");
        paint(trim,new CylinderGeometry(wheel*.28,wheel*.28,.04,10).translate(axle,sign*(side+.012),wheel),"#45525b");
      }
      box([.22,.31,.09],[front-rake-.32,sign*(side+.07),glassTop-.05],"#384649");
      box([.18,.13,.26],[front-rake-.29,sign*(side+.21),glassTop-.16],"#28343b");
      box([.1,.32,.13],[front-.035,sign*width*.34,.94],"#fff1c0",lamps);
      box([.09,.15,.39],[-front+.033,sign*width*.39,1.13],"#fc5543",lamps);
    }
    const doorTop=glassTop-.07, doorBase=wheel+.11;
    for(const x of doors) {
      const left=x-doorWidth/2,right=x+doorWidth/2;
      sidePanel(-1,left,right,doorBase,doorBase+.18,"#1b292d");
      sidePanel(-1,left,right,doorTop-.10,doorTop,"#1b292d");
      const edges=[left,left+.06,x-.035,x+.035,right-.06,right];
      for(let i=1;i<edges.length;i++)
        sidePanel(-1,edges[i-1],edges[i],doorBase+.18,doorTop-.10,i%2 ? "#1b292d" : "#3b5664");
      box([doorWidth+.05,.10,.07],[x,-side,doorBase],"#aab9b8");
    }
    const glass=(low:number,high:number,half:number,lift:number):Quad=>[
      [nose(low)+lift,-half,low],[nose(low)+lift,half,low],[nose(high)+lift,half,high],[nose(high)+lift,-half,high],
    ];
    paint(trim,quad(glass(belt+.04,glassTop-.33,side-.14,.067)),"#213c4c");
    signs.push(quad(glass(glassTop-.33,glassTop-.035,side-.19,.080)));
    box([.09,width*.78,.74],[-front+.05,0,(windowBottom+windowTop)/2],"#314c59");
    box([.10,width*.79,.13],[front-.05,0,.68],"#334047");
    box([length-rake-1,width-.21,.08],[-rake/2,0,roof+.045],"#dce2de");
    const ventLength=compact ? 1.28 : highDeck ? 3.0 : 2.28;
    box([ventLength,1.30,.21],[-length*.24,0,roof+.18],"#c1cac7");
    for(let i=0;i<6;i++) box([.07,.97,.022],[-length*.24+ventLength*(i-2.5)/7,0,roof+.296],"#73817e");
  }
  return {body,detail:merge(trim),lights:merge(lamps),signs:merge(signs),
    shadow:new CircleGeometry(1,24).scale(front*1.01,side*1.16,1).translate(0,0,.012)};
}
