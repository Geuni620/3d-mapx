import * as THREE from "three";
import type { StationArea } from "../subway/station-area";
import { facilityStationIds, platformScreenEdges } from "../subway/station-facilities";
import { platformFloor, surfacesForPhoto, surfaceUrl } from "../subway/station-surfaces";

/** 지상은 y=0, 북쪽은 -z다. GeoJSON 내부 링도 그대로 뚫어 둔다. */
export function buildAreaMesh(area: StationArea, onTextureReady:()=>void) {
  const group = new THREE.Group();
  const shell = new THREE.Group();
  let sitePin: THREE.Mesh | undefined;
  group.add(shell);
  const materials = {
    platform: new THREE.MeshStandardMaterial({color:0x408f83,roughness:.8}),
    building: new THREE.MeshStandardMaterial({color:0xd9cbbc,roughness:.85}),
    base: new THREE.MeshStandardMaterial({color:0xe3b46d}),
    shared: new THREE.MeshStandardMaterial({color:0xaab0b3}),
    roof: new THREE.MeshStandardMaterial({color:0x7e969e}),
    screen: new THREE.MeshStandardMaterial({color:0x70999c,transparent:true,opacity:.60,depthWrite:false}),
    trim: new THREE.MeshStandardMaterial({color:0xa4b4b0}),
    edge: new THREE.LineBasicMaterial({color:0x565654}),
    outline: new THREE.LineBasicMaterial({color:0x775b43}),
    below: new THREE.LineDashedMaterial({color:0x659294,dashSize:1.3,gapSize:.9}),
  };
  const pin = new THREE.ConeGeometry(1.5,3,6);
  pin.rotateX(Math.PI);
  const geometries = new Set<THREE.BufferGeometry>([pin]);
  const finishes = new Map<number,THREE.MeshStandardMaterial>();
  const labels = new Map<string,THREE.SpriteMaterial>();
  function label(text:string, color:string) {
    const key=color+text;
    let material=labels.get(key);
    if (!material) {
      const canvas=document.createElement("canvas");
      canvas.width=160;canvas.height=52;
      const ctx=canvas.getContext("2d")!;
      ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(2,2,156,48,10);ctx.fill();
      ctx.textAlign="center";ctx.textBaseline="middle";ctx.font="600 32px system-ui";
      ctx.fillStyle="#ffffff";ctx.fillText(text,80,26,142);
      const texture=new THREE.CanvasTexture(canvas);
      texture.colorSpace=THREE.SRGBColorSpace;
      material=new THREE.SpriteMaterial({map:texture,depthWrite:false,transparent:true});
      labels.set(key,material);
    }
    return new THREE.Sprite(material);
  }
  const [east,north]=area.local([area.bounds[2],area.bounds[3]]);
  const labelWidth=Math.min(14,Math.max(4,Math.hypot(east,north)*.062));
  let disposed=false;
  const screenBox=new THREE.BoxGeometry(1,1,1);
  geometries.add(screenBox);
  const shapePath = (ring: number[][]) => ring.map(p => new THREE.Vector2(...area.local(p)));

  function line(points: THREE.Vector3[], material: THREE.LineBasicMaterial, parent: THREE.Group) {
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    geometries.add(geometry);
    const object = new THREE.Line(geometry,material);
    if (material === materials.below) object.computeLineDistances();
    parent.add(object);
  }
  function polygon(rings: number[][][], top: number, height: number, material: THREE.Material | THREE.Material[], parent: THREE.Group) {
    if (height > 0) {
      const shape = new THREE.Shape(shapePath(rings[0]));
      shape.holes = rings.slice(1).map(ring => new THREE.Path(shapePath(ring)));
      const geometry = new THREE.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false});
      geometry.rotateX(-Math.PI/2);
      geometries.add(geometry);
      const solid = new THREE.Mesh(geometry,material);
      solid.position.y = top-height;
      solid.castShadow=true;solid.receiveShadow=true;
      parent.add(solid);
      const edges = new THREE.EdgesGeometry(geometry,25);
      geometries.add(edges);
      solid.add(new THREE.LineSegments(edges,materials.edge));
    } else {
      for (const ring of rings) line(ring.map(p=>{
        const [x,n] = area.local(p);
        return new THREE.Vector3(x,top,-n);
      }),materials.outline,parent);
    }
  }
  for (const feature of area.facilities) {
    const {geometry,properties}=feature;
    if (geometry.type === "Point") {
      const [x,n] = area.local(geometry.coordinates);
      const own = facilityStationIds(feature).includes(area.station.id);
      const marker = new THREE.Mesh(pin,own ? materials.base : materials.shared);
      marker.position.set(x,1.5,-n);
      group.add(marker);
      if (properties.ref) {
        const sign=label(properties.ref+"번",own ? "#826339" : "#627271");
        sign.position.set(x,3+labelWidth*.24,-n);
        sign.scale.set(labelWidth,labelWidth*.325,1);
        marker.attach(sign);
      }
      if (area.site?.source===properties.osm) sitePin=marker;
    } else if (geometry.type === "Polygon" && properties.kind === "platform") {
      const altitude = properties.basis==="nearby" ? 0 : area.elevation ?? 0;
      const photo=properties.basis==="nearby" ? undefined : platformFloor(facilityStationIds(feature));
      if (photo!==undefined && !finishes.has(photo)) {
        const floor=surfacesForPhoto(photo).find(s=>s.surface==="floor");
        if (floor) {
          const texture=new THREE.TextureLoader().load(surfaceUrl(floor),()=>{if (!disposed) onTextureReady();});
          texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
          texture.colorSpace=THREE.SRGBColorSpace;texture.repeat.set(.45,.45);
          finishes.set(photo,new THREE.MeshStandardMaterial({map:texture,roughness:.88}));
        }
      }
      const finish=photo!==undefined && finishes.get(photo);
      polygon(geometry.coordinates,altitude,.85,finish ? [finish,materials.platform] : materials.platform,group);
      const ring=geometry.coordinates[0];
      for (const index of platformScreenEdges(properties.osm)) {
        const [ax,an]=area.local(ring[index]), [bx,bn]=area.local(ring[index+1]);
        const length=Math.hypot(bx-ax,bn-an);
        if (!length) continue;
        for (const [height,center,mat] of [[1.9,1.03,materials.screen],[.16,2.06,materials.trim]] as const) {
          const edge = new THREE.Mesh(screenBox,mat);
          edge.scale.set(length,height,.10);
          edge.position.set((ax+bx)/2,altitude+center,-(an+bn)/2);
          edge.rotation.y=Math.atan2(bn-an,bx-ax);
          group.add(edge);
        }
      }
      if (Math.abs(altitude) > 2) {
        const projection=ring.map(p=>{const [x,n]=area.local(p);return new THREE.Vector3(x,0,-n);});
        line(projection,materials.below,group);
        const first=projection[0];
        const far=projection.reduce((best,p)=>p.distanceToSquared(first)>best.distanceToSquared(first) ? p : best);
        for (const p of [first,far]) line([p,p.clone().setY(altitude)],materials.below,group);
      }
    } else if (geometry.type === "Polygon" && properties.kind === "building") {
      // GLB가 건물 전체를 나타내는 경우에만 같은 OSM 건물의 중복 압출을 생략한다.
      const site = area.site;
      if (site?.way && properties.osm === "way/"+site.way && ["viaduct","elevated","building"].includes(site.kind)) continue;
      const height = properties.height ?? (properties.levels ?? 0)*3.5;
      polygon(geometry.coordinates,height,height,materials.building,shell);
    }
  }
  for (const canopy of area.canopies) {
    const top = canopy.properties.height ?? .06;
    polygon(canopy.geometry.coordinates,top,canopy.properties.height ? .15 : 0,materials.roof,shell);
  }
  return {group,shell,sitePin,dispose() {
    disposed=true;
    for (const finish of finishes.values()) {finish.map?.dispose();finish.dispose();}
    for (const material of labels.values()) {material.map?.dispose();material.dispose();}
    for (const geometry of geometries) geometry.dispose();
    for (const material of Object.values(materials)) material.dispose();
  }};
}
