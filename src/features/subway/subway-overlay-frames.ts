import type { Map as MapLibreMap } from "maplibre-gl";

// 카메라가 바뀐 프레임은 지도와 함께 그리고, 정지 중에는 열차 캔버스만 갱신한다.
export function startSubwayOverlayFrames(map: MapLibreMap, draw: (viewChanged: boolean) => void) {
  let viewChanged = false;
  let lastMapFrame: CSSNumberish | null = null;
  const invalidate = () => { viewChanged = true; };
  const render = () => {
    if (!viewChanged) return;
    viewChanged = false;
    lastMapFrame = document.timeline.currentTime;
    draw(true);
  };
  const animate = (time: number) => {
    if (!viewChanged && !map.isMoving() && time !== lastMapFrame) draw(false);
    frame = requestAnimationFrame(animate);
  };
  map.on("move", invalidate);
  map.on("resize", invalidate);
  map.on("render", render);
  draw(true);
  let frame = requestAnimationFrame(animate);
  return () => {
    cancelAnimationFrame(frame);
    map.off("move", invalidate);
    map.off("resize", invalidate);
    map.off("render", render);
  };
}
