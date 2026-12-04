import type { ExpressionSpecification } from "maplibre-gl";

// 실제 조명 자료가 없어 높이 해시로 일부 건물에 따뜻한 창불 색을 준다.
const height: ExpressionSpecification = ["number", ["get", "render_height"], 12];
export const nightBuildingColor: ExpressionSpecification = ["case",
  ["==", ["%", ["round", ["*", height, 7.3]], 7], 0],
  ["interpolate", ["linear"], height, 0, "#1d1c18", 40, "#3a3123", 120, "#544430"],
  ["interpolate", ["linear"], height, 0, "#0b1216", 30, "#142029", 90, "#20354a", 200, "#33557a"]];
