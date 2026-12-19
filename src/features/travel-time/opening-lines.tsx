import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { Source, Layer, Marker } from "react-map-gl/maplibre";
import type { MapTheme } from "../../app/seoul-daylight";
import { measure, pathPrefix } from "./year-timeline";
import type { FutureLine } from "./travel-time-data";
import { describeOpening } from "./travel-years";
import { BADGE_MS, REVEAL_MS } from "./year-timeline";

const PULSE_MS = 1000;

/**
 * 경로 표시 중에 타지 않은 신설 노선이 배경에서 잠깐 빛나다가 사라지는 펄스 레이어.
 * 선택 경로를 가리지 않도록 건물 레이어 아래에 두고 opacity만 짧게 강조한다.
 */
export function BackgroundOpeningPulse({ lines, start, beforeId, onFinish }: {
  lines: FutureLine[];
  start: number;
  beforeId?: string;
  onFinish?: () => void;
}) {
  // 정적 GeoJSON 참조를 유지해 애니메이션 프레임마다 MapLibre 소스에 재업로드하지 않는다.
  const data = useMemo(() => ({
    type: "FeatureCollection" as const,
    features: lines.flatMap(line => line.geometry
      .filter(path => path.length > 1)
      .map(coordinates => ({
        type: "Feature" as const,
        properties: { color: line.color },
        geometry: { type: "LineString" as const, coordinates },
      }))),
  }), [lines]);
  const [elapsed, setElapsed] = useState(() => Math.max(0, performance.now() - start));
  const finish = useEffectEvent(() => onFinish?.());
  useEffect(() => {
    let frame = 0;
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setElapsed(PULSE_MS);
      finish();
      return;
    }
    const draw = () => {
      const ms = Math.max(0, performance.now() - start);
      setElapsed(Math.min(PULSE_MS, ms));
      if (ms < PULSE_MS) frame = requestAnimationFrame(draw);
      else finish();
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [start]);
  if (elapsed >= PULSE_MS) return null;
  const t = Math.min(1, elapsed / PULSE_MS);
  const envelope = t < 0.25 ? 1 - (1 - t / 0.25) ** 2 : (1 - (t - 0.25) / 0.75) ** 2;
  const opacity = Number((0.42 * envelope).toFixed(3));
  return (
    <Source id="travel-future-pulse" type="geojson" data={data}>
      <Layer
        id="travel-future-pulse"
        type="line"
        beforeId={beforeId}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": ["get", "color"],
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.8, 15, 3.6],
          "line-opacity": opacity,
        }}
      />
    </Source>
  );
}

export function OpeningLines({ lines, start, beforeId, theme = "dark", onFinish }: {
  lines: FutureLine[];
  start: number;
  beforeId?: string;
  theme?: MapTheme;
  onFinish?: () => void;
}) {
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
      <Layer id="travel-opening-casing" type="line" beforeId={beforeId}
        paint={{"line-color":theme === "light" ? "#fff" : "#091218","line-width":5,"line-opacity":.68}}/>
      <Layer id="travel-opening-color" type="line" beforeId={beforeId} paint={{"line-color":["get","color"],"line-width":3.6}}/>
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
