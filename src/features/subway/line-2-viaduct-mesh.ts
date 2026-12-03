import { MercatorCoordinate } from "maplibre-gl";
import { BufferGeometry, Color, Float32BufferAttribute, ShapeUtils, Vector2 } from "three";
import type { SubwayCoordinate } from "./osm-subway-network";
import type { ViaductSection, ViaductSpan } from "./line-2-viaduct";

export const viaductOrigin: SubwayCoordinate = [127.075, 37.54];
const origin = MercatorCoordinate.fromLngLat(viaductOrigin);
const scale = origin.meterInMercatorCoordinateUnits();
type Vertex = [east: number, up: number, south: number];
const palette = {
  bed: new Color("#798b92"), lip: new Color("#88979a"), girder: new Color("#607278"),
  soffit: new Color("#53656b"), pier: new Color("#a4aea6"), pierShade: new Color("#919e97"),
};

function frame(section: ViaductSection) {
  const top = section.edge.map((point): Vertex => {
    const m = MercatorCoordinate.fromLngLat(point, section.top);
    return [(m.x - origin.x) / scale, m.z / scale, (m.y - origin.y) / scale];
  });
  const left = top[0], right = top.at(-1)!;
  const dx = right[0] - left[0], dz = right[2] - left[2];
  const width = Math.hypot(dx, dz);
  const lip = [left, right].map(([x, y, z]): Vertex => [x, y - .28, z]);
  // 단부에서는 기존 접근 상판의 밑면까지 맞추고, 역 사이에서만 아래가 좁은 거더 단면으로 바뀐다.
  const depth = section.joint ? .985 : 1.52;
  const bottom = top.map(([x, y, z], i): Vertex => {
    const inset = section.joint ? 0 : (.5 - i / (top.length - 1)) * .96 / width;
    return [x + inset * dx, y - depth, z + inset * dz];
  });
  return { top, lip, bottom, width, dx: dx / width, dz: dz / width };
}

export function createViaductGeometry(span: ViaductSpan) {
  const positions: number[] = [], colors: number[] = [];
  function triangle(a: Vertex, b: Vertex, c: Vertex, color: Color) {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(color.r, color.g, color.b);
  }
  function quad(a: Vertex, b: Vertex, c: Vertex, d: Vertex, color: Color) {
    triangle(a, b, c, color); triangle(a, c, d, color);
  }
  // 역사 단부는 오목한 계단형일 수 있다. 그 윤곽 안쪽을 다시 덮지 않게 바깥쪽 면만 삼각분할한다.
  function strip(a: Vertex[], b: Vertex[], color: Color) {
    if (a.length === 2 && b.length === 2) {
      quad(a[0], a[1], b[1], b[0], color);
      return;
    }
    const ring = [...a, ...b.toReversed()];
    const faces = ShapeUtils.triangulateShape(ring.map(([x, , z]) => new Vector2(x, z)), []);
    for (const [i, j, k] of faces) triangle(ring[i], ring[j], ring[k], color);
  }
  function pier(row: ReturnType<typeof frame>) {
    const left = row.bottom[0], right = row.bottom.at(-1)!;
    const cx = (left[0] + right[0]) / 2, cz = (left[2] + right[2]) / 2, height = (left[1] + right[1]) / 2;
    function corners(y: number, halfWidth: number, halfLength: number) {
      return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]): Vertex => [
        cx + i * halfWidth * row.dx - j * halfLength * row.dz, y,
        cz + i * halfWidth * row.dz + j * halfLength * row.dx,
      ]);
    }
    const base = corners(0, .86, 1), neck = corners(height - 1.1, .86, 1), cap = corners(height, row.width * .36, 1.1);
    for (let k = 0; k < 4; k++) {
      const next = (k + 1) % 4, color = k % 2 ? palette.pierShade : palette.pier;
      quad(base[k], base[next], neck[next], neck[k], color);
      quad(neck[k], neck[next], cap[next], cap[k], color);
    }
  }
  let a = frame(span.sections[0]);
  for (let i = 1; i < span.sections.length; i++) {
    const b = frame(span.sections[i]);
    strip(a.top, b.top, palette.bed);
    strip(a.bottom, b.bottom, palette.soffit);
    for (const [side, index] of [[0, 0], [1, -1]]) {
      quad(a.top.at(index)!, b.top.at(index)!, b.lip[side], a.lip[side], palette.lip);
      quad(a.lip[side], b.lip[side], b.bottom.at(index)!, a.bottom.at(index)!, palette.girder);
    }
    if (span.sections[i - 1].pier) pier(a);
    a = b;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return geometry;
}
