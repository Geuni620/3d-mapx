import { useEffect, useEffectEvent, useRef } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../app/seoul-daylight";
import type { createCloudSky } from "../app/cloud-sky";

export function MapSky({ theme }: { theme: MapTheme }) {
  const { current } = useMap();
  const refresh = useRef<() => void>(undefined);
  const currentTheme = useEffectEvent(() => theme);

  useEffect(() => {
    const map = current?.getMap();
    if (!map) return;
    const canvas = document.createElement("canvas");
    canvas.className = "map-cloud-sky";
    canvas.setAttribute("aria-hidden", "true");
    canvas.hidden = true;
    map.getCanvas().before(canvas);
    const haze = document.createElement("div");
    haze.className = "map-horizon-haze";
    haze.setAttribute("aria-hidden", "true");
    haze.hidden = true;
    map.getCanvas().after(haze);
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let sky: Awaited<ReturnType<typeof createCloudSky>> | undefined;
    let started = false;
    let disposed = false;
    let frame = 0;
    let timer = 0;

    function requestDraw() {
      if (!frame && !disposed) frame = requestAnimationFrame(draw);
    }
    function draw() {
      frame = 0;
      clearTimeout(timer);
      if (!map || disposed) return;
      const tr = map.transform;
      // 메르카토르 지도는 곡률을 근사해 지면을 실제 수평 방향보다 조금 일찍 자른다.
      const horizon = tr.cameraToCenterDistance * Math.min(
        Math.tan((90 - tr.pitch) * Math.PI / 180) * 0.85,
        Math.tan((89.25 - tr.pitch) * Math.PI / 180),
      );
      const band = tr.roll ? tr.height : Math.min(tr.height, Math.ceil(tr.centerPoint.y - horizon + 2));
      if (band <= 0 || !tr.width || !tr.height || document.hidden) {
        canvas.hidden = true;
        haze.hidden = true;
        return;
      }
      haze.hidden = false;
      haze.style.left = tr.centerPoint.x + "px";
      haze.style.top = tr.centerPoint.y + "px";
      haze.style.transform = `translateX(-50%) rotate(${-tr.roll}deg) translateY(calc(-${horizon}px - var(--haze-rise)))`;
      if (!sky) {
        if (!started) {
          started = true;
          void import("../app/cloud-sky").then(async ({ createCloudSky }) => {
            if (disposed) return;
            const ready = await createCloudSky(canvas);
            if (disposed) ready.dispose();
            else { sky = ready; requestDraw(); }
          }).catch(() => { canvas.hidden = true; });
        }
        return;
      }
      try {
        sky.draw(tr, band, currentTheme(), motion.matches);
      } catch (error) {
        console.warn("구름 렌더링을 중지하고 기본 하늘색을 표시합니다.", error);
        sky.dispose();
        sky = undefined;
        canvas.hidden = true;
        return;
      }
      canvas.hidden = false;
      if (!motion.matches) timer = window.setTimeout(requestDraw, 125);
    }

    refresh.current = requestDraw;
    map.on("move", requestDraw);
    map.on("resize", requestDraw);
    document.addEventListener("visibilitychange", requestDraw);
    motion.addEventListener("change", requestDraw);
    requestDraw();
    return () => {
      disposed = true;
      refresh.current = undefined;
      map.off("move", requestDraw);
      map.off("resize", requestDraw);
      document.removeEventListener("visibilitychange", requestDraw);
      motion.removeEventListener("change", requestDraw);
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      sky?.dispose();
      canvas.remove();
      haze.remove();
    };
  }, [current]);

  useEffect(() => { refresh.current?.(); }, [theme]);
  return null;
}
