import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { Source, Layer, Marker } from "react-map-gl/maplibre";
import { measure, pathPrefix } from "./year-timeline";
import type { FutureLine } from "./travel-time-data";
import { describeOpening } from "./travel-years";
import { BADGE_MS, REVEAL_MS } from "./year-timeline";

export function OpeningLines({ lines, start, onFinish }: { lines: FutureLine[]; start: number; onFinish?: () => void }) {
  // 선형 길이 측정은 노선이 바뀔 때만 한다(애니메이션 프레임마다 하지 않는다).
  const paths = useMemo(() => lines.flatMap(line => line.geometry.filter(path => path.length > 1)
    .map(path => ({color:line.color, ...measure(path)}))), [lines]);
  const [elapsed,setElapsed] = useState(() => Math.max(0, performance.now()-start));
  const finish = useEffectEvent(() => onFinish?.());
  useEffect(() => {
    let frame = 0;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const draw = () => {
      const ms = media.matches ? BADGE_MS : Math.max(0, performance.now() - start);
      setElapsed(Math.min(BADGE_MS, Math.floor(ms / (1000/24)) * (1000/24)));
      if (ms < BADGE_MS) frame = requestAnimationFrame(draw);
      else { setElapsed(BADGE_MS); finish(); }
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [start]);
  const fraction = Math.min(1, elapsed / REVEAL_MS);
  // 표시가 끝난 뒤 부모가 다시 그려져도 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const data = useMemo(() => ({type:"FeatureCollection" as const, features: paths.map(part => ({
    type:"Feature" as const, properties:{color:part.color}, geometry:{type:"LineString" as const,coordinates:pathPrefix(part,fraction)}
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
