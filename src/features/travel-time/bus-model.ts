import { Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial, type Scene } from "three";
import { createBusGeometry } from "./bus-body-geometry";
import type { BusBody } from "./bus-body-types";
import { createNumberBoards } from "./bus-number-boards";
import type { BusPose, MotionRoute } from "./bus-motion";

export { createBusGeometry };

// 동·북·상 좌표계를 사용해 지도 방위와 피치가 변해도 차체가 뒤집히지 않는다.
export function busMatrix(out: Matrix4, pose: BusPose, scale: number, originX=0, originY=0) {
  const angle = Math.atan2(-pose.dy,pose.dx);
  const c = Math.cos(angle)*scale, s = Math.sin(angle)*scale;
  return out.set(c,-s,0,pose.x-originX, s,c,0,originY-pose.y, 0,0,scale,0, 0,0,0,1);
}

type Vehicle = { route: Pick<MotionRoute,"body"|"routeName">; pose: BusPose; color: string };

export function createBusFleet(scene:Scene, night:boolean) {
  const materials = [
    new MeshBasicMaterial({color:"#10191c",transparent:true,opacity:night ? .28 : .21,depthWrite:false}),
    new MeshLambertMaterial({color:0xffffff}),
    new MeshLambertMaterial({vertexColors:true}),
    new MeshBasicMaterial({vertexColors:true}),
  ];
  const boards=createNumberBoards(scene);
  const matrix=new Matrix4(), tint=new Color();
  const batches=new Map<BusBody,{model:ReturnType<typeof createBusGeometry>; meshes:InstancedMesh[]; vehicles:Vehicle[]}>();
  function release(meshes:InstancedMesh[]) {
    for (const mesh of meshes) { scene.remove(mesh); mesh.dispose(); }
  }
  return {
    update(buses:readonly Vehicle[], scale:number, originX=0, originY=0) {
      for (const batch of batches.values()) batch.vehicles.length=0;
      const names=new Set<string>();
      for (const bus of buses) {
        const {body,routeName}=bus.route;
        let batch=batches.get(body);
        if (!batch) {
          batch={model:createBusGeometry(body),meshes:[],vehicles:[]};
          batches.set(body,batch);
        }
        batch.vehicles.push(bus);
        names.add(routeName);
      }
      boards.begin(names);
      for (const {model,meshes,vehicles} of batches.values()) {
        if (vehicles.length > (meshes[0]?.instanceMatrix.count ?? 0)) {
          release(meshes);
          meshes.length=0;
          const capacity=Math.max(16,2**Math.ceil(Math.log2(vehicles.length)));
          for (const [i,shape] of [model.shadow,model.body,model.detail,model.lights].entries()) {
            const mesh=new InstancedMesh(shape,materials[i],capacity);
            mesh.frustumCulled=false;
            mesh.instanceMatrix.setUsage(DynamicDrawUsage);
            scene.add(mesh); meshes.push(mesh);
          }
        }
        for (const [i,bus] of vehicles.entries()) {
          busMatrix(matrix,bus.pose,scale,originX,originY);
          for (const mesh of meshes) mesh.setMatrixAt(i,matrix);
          meshes[1].setColorAt(i,tint.set(bus.color));
          boards.add(bus.route.routeName,model.signs,matrix);
        }
        for (const mesh of meshes) {
          mesh.count=vehicles.length;
          if (!mesh.count) continue;
          mesh.instanceMatrix.needsUpdate=true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
        }
      }
      boards.finish();
    },
    dispose() {
      boards.dispose();
      for (const {model,meshes} of batches.values()) {
        release(meshes);
        Object.values(model).forEach(shape=>shape.dispose());
      }
      materials.forEach(material=>material.dispose());
    },
  };
}
