import { useEffect, useRef, useState } from "react";
import { isLineOpen, TRAVEL_YEARS, type TravelYear } from "./travel-years";
import { haversineMeters } from "./travel-distance";
import type { Coordinate, FutureLine } from "./travel-time-data";

const STOPS = [0, 2400, 6800, 11200];
export const REVEAL_MS = 2200;
export const BADGE_MS = 4000;
const END = STOPS[STOPS.length - 1] + BADGE_MS;

export function timelineFrame(elapsed: number) {
  const index = Math.max(0, STOPS.findLastIndex(start => elapsed >= start));
  return { year: TRAVEL_YEARS[index], previous: TRAVEL_YEARS[Math.max(0,index-1)], since: STOPS[index], done: elapsed >= END };
}

export function openingLines(lines: FutureLine[], from: TravelYear, to: TravelYear) {
  return lines.filter(line => line.routing.enabled && isLineOpen(line, to) && !isLineOpen(line, from));
}

export interface Reveal { from: TravelYear; start: number }

export function useYearTimeline(initial: TravelYear, autoplay: boolean, ready: boolean) {
  const [year,setYear] = useState<TravelYear>(autoplay ? 2026 : initial);
  const [playing,setPlaying] = useState(autoplay);
  const [reveal,setReveal] = useState<Reveal | null>(null);
  const auto = useRef(autoplay);
  useEffect(() => {
    if (!playing || !ready) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const finish = () => { setYear(2040); setReveal(null); setPlaying(false); };
    const preference = () => { if (media.matches) { cancelAnimationFrame(frame); finish(); } };
    if (media.matches) { finish(); return; }
    const start = performance.now();
    let last: TravelYear | undefined;
    const tick = () => {
      const step = timelineFrame(performance.now() - start);
      if (step.done) { finish(); return; }
      if (step.year !== last) {
        setYear(step.year);
        setReveal(step.year === 2026 ? null : {from: step.previous, start: start + step.since});
        last = step.year;
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    media.addEventListener("change", preference);
    return () => { cancelAnimationFrame(frame); media.removeEventListener("change", preference); };
  }, [playing,ready]);
  const select = (next: TravelYear) => {
    auto.current = false;
    setPlaying(false);
    setReveal(next > year && !matchMedia("(prefers-reduced-motion: reduce)").matches ? {from:year,start:performance.now()} : null);
    setYear(next);
  };
  const toggle = () => {
    auto.current = false;
    setReveal(null);
    if (!playing) setYear(2026);
    setPlaying(!playing);
  };
  return { year, playing, reveal, select, toggle, auto, clearReveal: () => setReveal(null) };
}

export function measure(path: Coordinate[]) {
  let length = 0;
  const distances = path.map((point,i) => i ? length += haversineMeters(path[i-1],point) : 0);
  return {path,length,distances};
}

export function pathPrefix({path, length, distances}: ReturnType<typeof measure>, fraction: number): Coordinate[] {
  if (fraction >= 1) return path;
  const target = length * fraction;
  const i = distances.findIndex(d => d > target);
  if (i < 1) return [];
  const a = path[i-1], b = path[i], t = (target-distances[i-1])/(distances[i]-distances[i-1]);
  return [...path.slice(0,i), [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]];
}
