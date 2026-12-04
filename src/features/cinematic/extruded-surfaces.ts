import { MercatorCoordinate } from "maplibre-gl";
import { BufferGeometry, Color, Float32BufferAttribute, ShapeUtils, Vector2 } from "three";

export type Coordinate = [number, number];
type Batch = { positions: number[]; colors: number[]; uv: number[] };
const batch = (): Batch => ({ positions: [], colors: [], uv: [] });

// 한 덩어리로 배치하되 지붕의 안뜰과 벽면별 미터 단위 창 간격을 보존한다.
export function extrudedSurfaces(anchor: Coordinate) {
  const origin = MercatorCoordinate.fromLngLat(anchor), scale = origin.meterInMercatorCoordinateUnits();
  const roofs = batch(), walls = batch();
  function vertex(b: Batch, p: Vector2, y: number, color: Color, u: number, v: number) {
    b.positions.push(p.x, y, p.y); b.colors.push(color.r, color.g, color.b); b.uv.push(u, v);
  }
  function add(rings: number[][][], base: number, top: number, color: Color, facadeSeed?: number) {
    if (top <= base) return;
    const paths = rings.map(ring => ring.slice(0, -1).map(([lng, lat]) => {
      const m = MercatorCoordinate.fromLngLat([lng, lat]);
      return new Vector2((m.x - origin.x) / scale, (m.y - origin.y) / scale);
    })).filter(ring => ring.length >= 3);
    if (!paths.length) return;
    // XZ 평면에서 Three.js 윗면의 보이는 면은 시계 방향이다.
    paths.forEach((ring, i) => { if (ShapeUtils.isClockWise(ring) !== (i === 0)) ring.reverse(); });
    const triangles = ShapeUtils.triangulateShape(paths[0], paths.slice(1));
    const flat = paths.flat();
    for (const [a,b,c] of triangles) {
      for (const index of [c,b,a]) vertex(roofs, flat[index], top, color, 0, 0);
      if (base > 0.1) for (const index of [a,b,c]) vertex(roofs, flat[index], base, color, 0, 0);
    }
    for (const ring of paths) {
      for (let i=0; i<ring.length; i++) {
        const a=ring[i], b=ring[(i+1)%ring.length];
        const bays=Math.max(1, Math.round(a.distanceTo(b)/3.2))/4;
        const floors=Math.max(1, Math.round((top-base)/3.1))/4;
        const seed = facadeSeed ?? 0;
        const shade = facadeSeed === undefined ? color : color.clone().multiplyScalar(0.84 + 0.07*Math.cos(i+seed));
        for (const [point,y,u,v] of [
          [a,base,0,0],[b,base,bays,0],[b,top,bays,floors],
          [a,base,0,0],[b,top,bays,floors],[a,top,0,floors],
        ] as const) vertex(walls,point,y,y===base ? shade : color,u+seed,v+seed);
      }
    }
  }
  function geometry(b: Batch) {
    const g = new BufferGeometry();
    g.setAttribute("position",new Float32BufferAttribute(b.positions,3));
    g.setAttribute("color",new Float32BufferAttribute(b.colors,3));
    g.setAttribute("uv",new Float32BufferAttribute(b.uv,2));
    g.computeVertexNormals();
    return g;
  }
  return { add, geometries: () => [geometry(roofs), geometry(walls)] as const };
}
