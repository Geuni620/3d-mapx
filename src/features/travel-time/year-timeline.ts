import { useEffect, useRef, useState } from "react";
import { isLineOpen, TRAVEL_YEARS, type TravelYear } from "./travel-years";
import type { FutureLine } from "./travel-time-data";

const STOPS = [0, 2400, 6800];
export const REVEAL_MS = 2200;
export const BADGE_MS = 4000;
const END = STOPS[2] + BADGE_MS;

export function timelineFrame(elapsed: number) {
  const index = elapsed < STOPS[1] ? 0 : elapsed < STOPS[2] ? 1 : 2;
  return { year: TRAVEL_YEARS[index], previous: TRAVEL_YEARS[Math.max(0,index-1)], since: STOPS[index], done: elapsed >= END };
}

export function openingLines(lines: FutureLine[], from: TravelYear, to: TravelYear) {
  return lines.filter(line => line.routing.enabled && isLineOpen(line, to) && !isLineOpen(line, from));
}

export interface Reveal { from: TravelYear; start: number }

export function useYearTimeline(initial: TravelYear, autoplay: boolean, ready: boolean) {
  const [year,setYear] = useState(initial);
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
    const tick = (now: number) => {
      const step = timelineFrame(now - start);
      if (step.done) { finish(); return; }
      if (step.year !== last) {
        setYear(step.year);
        setReveal(step.year === 2026 ? null : {from: step.previous, start: start + step.since});
        last = step.year;
      }
      frame = requestAnimationFrame(tick);
    };
    tick(start);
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
  return { year, playing, reveal, select, toggle, auto };
}
