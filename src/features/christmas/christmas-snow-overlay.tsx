import { useEffect, useRef } from "react";
import type { MapTheme } from "../../app/seoul-daylight";
import "./christmas-snow-overlay.css";

interface Flake {
  x: number;
  y: number;
  size: number;
  vy: number;
  vx: number;
  alpha: number;
  phase: number;
  kind: "crisp" | "bokeh" | "warm";
}

function createFlakeSprite(rgb: string, bokeh: boolean): HTMLCanvasElement {
  const dim = 32;
  const sprite = document.createElement("canvas");
  sprite.width = dim;
  sprite.height = dim;
  const sctx = sprite.getContext("2d");
  if (!sctx) return sprite;
  const half = dim / 2;
  const grad = sctx.createRadialGradient(half, half, 0, half, half, half);
  if (bokeh) {
    grad.addColorStop(0, `rgba(${rgb}, 0.72)`);
    grad.addColorStop(0.42, `rgba(${rgb}, 0.34)`);
    grad.addColorStop(0.78, `rgba(${rgb}, 0.08)`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
  } else {
    grad.addColorStop(0, `rgba(${rgb}, 0.98)`);
    grad.addColorStop(0.32, `rgba(${rgb}, 0.72)`);
    grad.addColorStop(0.68, `rgba(${rgb}, 0.2)`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
  }
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, dim, dim);
  return sprite;
}

/**
 * 미니 도쿄의 날씨 레이어처럼 지도 조작을 방해하지 않고 화면 전체에
 * 부드러운 보케 눈발 분위기를 더해 주는 경량 2D 캔버스 오버레이.
 */
export function ChristmasSnowOverlay({ theme }: { theme: MapTheme }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rgb = theme === "dark" ? "244, 248, 255" : "255, 255, 255";
    const warmRgb = "255, 236, 198";
    const crispSprite = createFlakeSprite(rgb, false);
    const bokehSprite = createFlakeSprite(rgb, true);
    const warmBokehSprite = createFlakeSprite(warmRgb, true);

    let width = 0;
    let height = 0;
    let dpr = 1;
    let flakes: Flake[] = [];
    let frameId = 0;

    const initFlakes = () => {
      // 원경 미세 눈 + 중경 눈송이 + 전경 대형 시네마 보케 3단계 깊이 레이어
      const count = Math.min(260, Math.max(120, Math.round((width * height) / 6800)));
      flakes = Array.from({ length: count }, (_, i) => {
        const layerRoll = (i * 29) % 100;
        const kind: Flake["kind"] =
          layerRoll >= 94 && theme === "dark" ? "warm" : layerRoll >= 82 ? "bokeh" : "crisp";
        const isBokeh = kind !== "crisp";
        const depth = isBokeh ? 1.15 + ((i * 17) % 45) / 100 : 0.3 + ((i * 37) % 100) / 105;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          size: isBokeh ? 16 + (depth - 1) * 26 : 3.0 + depth * 5.0,
          vy: isBokeh ? 58 + depth * 28 : 20 + depth * 42,
          vx: isBokeh ? 22 + depth * 12 : 8 + depth * 16,
          alpha:
            kind === "warm"
              ? 0.24
              : isBokeh
                ? theme === "dark"
                  ? 0.24
                  : 0.28
                : (theme === "dark" ? 0.28 : 0.34) + depth * 0.44,
          phase: Math.random() * Math.PI * 2,
          kind,
        };
      });
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      initFlakes();
    };

    resize();
    window.addEventListener("resize", resize);

    const drawFrame = (dt: number, elapsed: number) => {
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        if (!reduceMotion) {
          f.y += f.vy * dt;
          f.x += (f.vx + Math.sin(elapsed * 0.85 + f.phase) * 13) * dt;
          if (f.y > height + f.size) {
            f.y = -f.size;
            f.x = Math.random() * width;
          }
          if (f.x > width + f.size) f.x = -f.size;
          if (f.x < -f.size) f.x = width + f.size;
        }
        const twinkle = 0.84 + 0.16 * Math.sin(elapsed * 1.9 + f.phase);
        ctx.globalAlpha = f.alpha * twinkle;
        const half = f.size / 2;
        const sprite = f.kind === "warm" ? warmBokehSprite : f.kind === "bokeh" ? bokehSprite : crispSprite;
        ctx.drawImage(sprite, f.x - half, f.y - half, f.size, f.size);
      }
      ctx.globalAlpha = 1;
    };

    if (reduceMotion) {
      drawFrame(0, 0);
      return () => window.removeEventListener("resize", resize);
    }

    let prev = performance.now();
    const start = prev;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      if (!document.hidden) drawFrame(dt, (now - start) / 1000);
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener("resize", resize);
    };
  }, [theme]);

  return <canvas ref={canvasRef} className="christmas-snow-overlay" aria-hidden="true" />;
}
