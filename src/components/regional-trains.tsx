import { useEffect, useRef } from "react";
import type { MapMouseEvent } from "maplibre-gl";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../app/seoul-daylight";
import { useTrainClockStore } from "../features/night-pulse/train-clock";
import { getCapitalLineColor } from "../features/subway/capital-line-colors";
import { getScheduledFleet, type ScheduledTrain } from "../features/subway/line-2-timetable";
import type { SubwayLineNumber } from "../features/subway/subway-constants";
import { startSubwayOverlayFrames } from "../features/subway/subway-overlay-frames";
import type { SubwayRouteSampler } from "../features/subway/subway-route-sampler";
import { createSubwayScreenProjector } from "../features/subway/subway-screen-projection";
import { getActiveSubwayTrips, getSubwayServiceSecond, sampleSubwayTrip, type TimetableTrip } from "../features/subway/subway-timetable";
import { regionalTrainMetrics } from "../features/subway/train-active-route";
import type { InspectableTrain } from "../features/subway/xray/xray-state";

interface RegionalTrainHit {
  x: number;
  y: number;
  train: InspectableTrain;
}

interface CapsuleSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  x: number;
  y: number;
  color: string;
  alpha: number;
  selected: boolean;
}

function sameTrain(a: InspectableTrain | null | undefined, b: InspectableTrain): boolean {
  if (!a) return false;
  if (a === b) return true;
  if (!Array.isArray(a) && !Array.isArray(b)) return a.id === b.id;
  return false;
}

// 열차 고유 식별자에서 시간에 따라 변하지 않는 안정적 버킷을 뽑아 팬·줌 중 깜빡임을 방지한다.
function stableTrainBucket(train: InspectableTrain): number {
  if (Array.isArray(train)) {
    return Math.abs((train[1] * 31 + train[3] * 17 + train[5]) | 0);
  }
  let hash = 0;
  for (let i = 0; i < train.id.length; i++) {
    hash = (hash * 31 + train.id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export default function RegionalTrains({
  lines,
  theme = "dark",
  interactive = true,
  selectedTrain = null,
  onSelectTrain,
}: {
  lines: readonly SubwayLineNumber[];
  theme?: MapTheme;
  interactive?: boolean;
  selectedTrain?: InspectableTrain | null;
  onSelectTrain?: (train: InspectableTrain) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hitsRef = useRef<RegionalTrainHit[]>([]);
  const { current } = useMap();
  const clock = useTrainClockStore();

  useEffect(() => {
    const map = current?.getMap(), element = canvas.current, ctx = element?.getContext("2d");
    if (!map || !element || !ctx) return;
    const project = createSubwayScreenProjector(map);
    const dark = theme === "dark";
    const outline = dark ? "rgba(6, 12, 9, 0.85)" : "rgba(255, 253, 247, 0.92)";
    let lastTime = -1, lastSecond = -1;
    let trips: TimetableTrip[] = [];
    let line2Fleet: ScheduledTrain[] = [];

    const stopFrames = startSubwayOverlayFrames(map, changed => {
      const time = clock.now();
      if (!changed && time === lastTime) return;
      lastTime = time;
      const second = Math.floor(time / 1000);
      if (second !== lastSecond) {
        trips = getActiveSubwayTrips(time, lines);
        line2Fleet = lines.includes(2) ? getScheduledFleet(time) : [];
        lastSecond = second;
      }

      const w = map.getCanvas().clientWidth, h = map.getCanvas().clientHeight, ratio = Math.min(devicePixelRatio, 2);
      if (element.width !== Math.floor(w * ratio) || element.height !== Math.floor(h * ratio)) {
        element.width = Math.floor(w * ratio);
        element.height = Math.floor(h * ratio);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      ctx.clearRect(0, 0, w, h);

      const zoom = map.getZoom();
      const bearingRad = (map.getBearing() * Math.PI) / 180;
      const { length, thickness, primaryOpacity, secondaryOpacity, stride } = regionalTrainMetrics(zoom, w, lines.length === 1);
      const half = length * 0.5;

      const primaryByColor = new Map<string, CapsuleSegment[]>();
      const secondaryByColor = new Map<string, CapsuleSegment[]>();
      const selectedSegs: CapsuleSegment[] = [];
      const hits: RegionalTrainHit[] = [];

      function collect(sampler: SubwayRouteSampler, distance: number, line: SubwayLineNumber, train: InspectableTrain) {
        const isSelected = sameTrain(selectedTrain, train);
        const isPrimary = isSelected || stableTrainBucket(train) % stride === 0;
        const alpha = isSelected ? 1 : isPrimary ? primaryOpacity : secondaryOpacity;
        if (alpha < 0.04) return;

        // 1회 sample + 1회 project만으로 위치와 방향을 계산해 메인 스레드 투영 비용을 1/3로 줄인다.
        const sampled = sampler.sample(distance);
        const pos = project(sampled.coordinate);
        if (pos.clipped || pos.x < -12 || pos.y < -12 || pos.x > w + 12 || pos.y > h + 12) return;

        const screenAngle = sampled.headingRadians - bearingRad - Math.PI / 2;
        const scale = isSelected ? 1.4 : 1;
        const dx = Math.cos(screenAngle) * half * scale;
        const dy = Math.sin(screenAngle) * half * scale;
        const color = getCapitalLineColor(line, theme);
        const seg: CapsuleSegment = {
          x1: pos.x - dx,
          y1: pos.y - dy,
          x2: pos.x + dx,
          y2: pos.y + dy,
          x: pos.x,
          y: pos.y,
          color,
          alpha,
          selected: isSelected,
        };
        hits.push({ x: pos.x, y: pos.y, train });

        if (isSelected) {
          selectedSegs.push(seg);
        } else {
          const bucket = isPrimary ? primaryByColor : secondaryByColor;
          let list = bucket.get(color);
          if (!list) { list = []; bucket.set(color, list); }
          list.push(seg);
        }
      }

      const seconds = getSubwayServiceSecond(time);
      for (const trip of trips) {
        const pose = sampleSubwayTrip(trip, seconds, true);
        if (pose) collect(pose.sampler, pose.frontDistanceMeters, trip[0], trip);
      }
      for (const train of line2Fleet) {
        collect(train.sampler, train.getMotion(time).frontDistanceMeters, 2, train);
      }

      // 호선별 배치 스트로크(lineCap: round)로 2D 캔버스 드로우 호출을 최소화해 60fps를 유지한다.
      ctx.lineCap = "round";
      const drawBatch = (groups: Map<string, CapsuleSegment[]>, alpha: number) => {
        if (!groups.size || alpha < 0.04) return;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = outline;
        ctx.lineWidth = thickness + 1.6;
        ctx.beginPath();
        for (const list of groups.values()) {
          for (const s of list) {
            ctx.moveTo(s.x1, s.y1);
            ctx.lineTo(s.x2, s.y2);
          }
        }
        ctx.stroke();

        ctx.lineWidth = thickness;
        for (const [color, list] of groups) {
          ctx.strokeStyle = color;
          ctx.beginPath();
          for (const s of list) {
            ctx.moveTo(s.x1, s.y1);
            ctx.lineTo(s.x2, s.y2);
          }
          ctx.stroke();
        }
      };

      drawBatch(secondaryByColor, secondaryOpacity);
      drawBatch(primaryByColor, primaryOpacity);

      for (const s of selectedSegs) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = thickness * 1.4 + 3;
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();

        ctx.strokeStyle = s.color;
        ctx.lineWidth = thickness * 1.4;
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      hitsRef.current = hits;
    });

    if (!interactive || !onSelectTrain) return stopFrames;

    const mapCanvas = map.getCanvas();
    const findHit = (x: number, y: number, radius: number) => {
      let best: RegionalTrainHit | null = null;
      let bestDist = radius;
      for (const hit of hitsRef.current) {
        const dist = Math.hypot(hit.x - x, hit.y - y);
        if (dist < bestDist) {
          bestDist = dist;
          best = hit;
        }
      }
      return best;
    };

    const onMove = (event: MapMouseEvent) => {
      if (event.originalEvent.buttons) return;
      mapCanvas.toggleAttribute("data-train-hover", Boolean(findHit(event.point.x, event.point.y, 12)));
    };
    const onLeave = () => mapCanvas.removeAttribute("data-train-hover");
    const onClick = (event: MapMouseEvent) => {
      if (event.defaultPrevented) return;
      const hit = findHit(event.point.x, event.point.y, 18);
      if (!hit) return;
      event.preventDefault();
      onSelectTrain(hit.train);
    };

    map.on("mousemove", onMove);
    map.on("mouseout", onLeave);
    map.on("click", onClick);
    return () => {
      stopFrames();
      map.off("mousemove", onMove);
      map.off("mouseout", onLeave);
      map.off("click", onClick);
      mapCanvas.removeAttribute("data-train-hover");
    };
  }, [current, clock, lines, theme, interactive, selectedTrain, onSelectTrain]);

  return <canvas className="bus-motion-canvas regional-trains" ref={canvas} role="img" aria-label="시간표 기반 광역 열차 위치"/>;
}
