import { useEffect, useMemo, useState } from "react";
import { Source, Layer, Marker } from "react-map-gl/maplibre";
import { haversineMeters } from "./travel-distance";
import type { FutureLine, Coordinate } from "./travel-time-data";
import { describeOpening } from "./travel-years";
import { BADGE_MS, REVEAL_MS } from "./year-timeline";

function measure(path: Coordinate[]) {
  let length = 0;
  const distances = path.map((point,i) => i ? length += haversineMeters(path[i-1],point) : 0);
  return {path,length,distances};
}

export function prefix({path, length, distances}: ReturnType<typeof measure>, fraction: number): Coordinate[] {
  if (fraction >= 1) return path;
  const target = length * fraction;
  const i = distances.findIndex(d => d > target);
  if (i < 1) return [];
  const a = path[i-1], b = path[i], t = (target-distances[i-1])/(distances[i]-distances[i-1]);
  return [...path.slice(0,i), [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]];
}

export function OpeningLines({ lines, start }: { lines: FutureLine[]; start: number }) {
  const paths = useMemo(() => lines.flatMap(line => line.geometry.filter(path => path.length > 1)
    .map(path => ({color:line.color, ...measure(path)}))), [lines]);
  const [elapsed,setElapsed] = useState(() => Math.max(0, performance.now()-start));
  useEffect(() => {
    let frame = 0;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const draw = (now: number) => {
      const ms = media.matches ? BADGE_MS : Math.max(0, now - start);
      setElapsed(Math.min(BADGE_MS, Math.floor(ms / (1000/24)) * (1000/24)));
      if (ms < BADGE_MS) frame = requestAnimationFrame(draw);
      else setElapsed(BADGE_MS);
    };
    draw(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [start]);
  const fraction = Math.min(1, elapsed / REVEAL_MS);
  const data = useMemo(() => ({type:"FeatureCollection" as const, features: paths.map(part => ({
    type:"Feature" as const, properties:{color:part.color}, geometry:{type:"LineString" as const,coordinates:prefix(part,fraction)}
  })).filter(f => f.geometry.coordinates.length > 1)}), [paths,fraction]);
  return <>
    <Source id="travel-opening-lines" type="geojson" data={data}>
      <Layer id="travel-opening-casing" type="line" paint={{"line-color":"#fff","line-width":6,"line-opacity":.82}}/>
      <Layer id="travel-opening-color" type="line" paint={{"line-color":["get","color"],"line-width":3.6}}/>
    </Source>
    {elapsed < BADGE_MS && lines.map(line => {
      const path = line.geometry[0], point = path?.[Math.floor(path.length / 2)];
      return point && <Marker key={line.id} longitude={point[0]} latitude={point[1]} anchor="bottom">
        <span className="travel-opening-badge" style={{borderLeftColor:line.color}}>
          <b>{line.shortName}</b><small>개통 반영 · {describeOpening(line).label}</small></span>
      </Marker>;
    })}
  </>;
}
