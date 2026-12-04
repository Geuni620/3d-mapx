import { Color, Vector3 } from "three";
import { expect, it } from "vitest";
import { extrudedSurfaces } from "./extruded-surfaces";

it("승강장과 중정의 외곽·높이를 보존하고 윗면의 법선은 하늘을 향한다", () => {
  const batch = extrudedSurfaces([127,37]);
  const ring = (d: number) => [[127-d,37-d],[127+d,37-d],[127+d,37+d],[127-d,37+d],[127-d,37-d]];
  batch.add([ring(.001),ring(.0004)],2,9,new Color("#bbb"));
  const [caps,walls] = batch.geometries();
  const positions = caps.getAttribute("position"), normals = caps.getAttribute("normal");
  const point = (i: number) => new Vector3().fromBufferAttribute(positions,i);
  // XZ 평면의 원점(안뜰 중심)을 덮는 지붕 삼각형이 있으면 안 된다.
  for (let i=0; i<positions.count; i+=3) {
    if (positions.getY(i)!==9) continue;
    expect(normals.getY(i)).toBeCloseTo(1);
    const [a,b,c] = [point(i),point(i+1),point(i+2)];
    const signs = [a.x*b.z-a.z*b.x,b.x*c.z-b.z*c.x,c.x*a.z-c.z*a.x];
    expect(Math.max(...signs)*Math.min(...signs)).toBeLessThan(0);
  }
  expect(walls.getAttribute("position").count).toBe(8*6);
  caps.dispose(); walls.dispose();
});
