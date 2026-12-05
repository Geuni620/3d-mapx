import { useEffect, useRef } from "react";
import { useMap } from "react-map-gl/maplibre";
import { useTrainClockStore } from "../features/night-pulse/train-clock";
import { getScheduledFleet } from "../features/subway/line-2-timetable";
import { SUBWAY_LINE_COLORS, type SubwayLineNumber } from "../features/subway/subway-constants";
import { startSubwayOverlayFrames } from "../features/subway/subway-overlay-frames";
import { createSubwayScreenProjector } from "../features/subway/subway-screen-projection";
import { getActiveSubwayTrips, getSubwayServiceSecond, sampleSubwayTrip, type TimetableTrip } from "../features/subway/subway-timetable";

export default function RegionalTrains({ lines }: { lines: readonly SubwayLineNumber[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { current } = useMap();
  const clock = useTrainClockStore();
  useEffect(() => {
    const map = current?.getMap(), element = canvas.current, ctx = element?.getContext("2d");
    if (!map || !element || !ctx) return;
    const project = createSubwayScreenProjector(map);
    let lastTime = -1, lastSecond = -1, trips: TimetableTrip[] = [];
    return startSubwayOverlayFrames(map, changed => {
      const time = clock.now();
      if (!changed && time === lastTime) return;
      lastTime = time;
      const second = Math.floor(time / 1000);
      if (second !== lastSecond) { trips = getActiveSubwayTrips(time, lines); lastSecond = second; }
      const w = map.getCanvas().clientWidth, h = map.getCanvas().clientHeight, ratio = Math.min(devicePixelRatio, 2);
      if (element.width !== Math.floor(w*ratio) || element.height !== Math.floor(h*ratio)) {
        element.width = Math.floor(w*ratio); element.height = Math.floor(h*ratio);
        ctx.setTransform(ratio,0,0,ratio,0,0);
      }
      ctx.clearRect(0,0,w,h);
      function mark(point: [number,number], line: SubwayLineNumber) {
        const {x,y} = project(point);
        if (x < -5 || y < -5 || x > w+5 || y > h+5) return;
        ctx!.fillStyle = SUBWAY_LINE_COLORS[line];
        ctx!.beginPath(); ctx!.arc(x,y,2.8,0,2*Math.PI); ctx!.fill(); ctx!.stroke();
      }
      ctx.strokeStyle = "#f9fffb"; ctx.lineWidth = 1.15;
      const seconds = getSubwayServiceSecond(time);
      for (const trip of trips) {
        const pose = sampleSubwayTrip(trip, seconds, true);
        if (pose) mark(pose.front, trip[0]);
      }
      if (lines.includes(2)) for (const train of getScheduledFleet(time)) {
        mark(train.sampler.sample(train.getMotion(time).frontDistanceMeters).coordinate, 2);
      }
    });
  }, [current, clock, lines]);
  return <canvas className="bus-motion-canvas regional-trains" ref={canvas} role="img" aria-label="시간표 기반 광역 열차 위치"/>;
}
