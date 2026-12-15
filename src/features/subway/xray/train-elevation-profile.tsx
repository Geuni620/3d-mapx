import type { ElevationSample, ProfileStopMarker } from "./train-telemetry";

interface Props {
  lineColor: string;
  samples: readonly ElevationSample[];
  stops: readonly ProfileStopMarker[];
  spanMeters: number;
  currentAltitudeMeters: number;
}

const WIDTH = 264;
const HEIGHT = 56;
const PAD_X = 6;
const PAD_TOP = 8;
const PAD_BOTTOM = 15;

export function TrainElevationProfile({
  lineColor,
  samples,
  stops,
  spanMeters,
  currentAltitudeMeters,
}: Props) {
  if (samples.length < 2) return null;
  const altitudes = samples.map(sample => sample.altitudeMeters);
  const rawMin = Math.min(-18, ...altitudes);
  const rawMax = Math.max(6, ...altitudes);
  const minAlt = Math.floor((rawMin - 3) / 5) * 5;
  const maxAlt = Math.ceil((rawMax + 3) / 5) * 5;
  const range = Math.max(10, maxAlt - minAlt);

  const xOf = (offset: number) =>
    PAD_X + ((offset + spanMeters) / (2 * spanMeters)) * (WIDTH - PAD_X * 2);
  const yOf = (alt: number) =>
    PAD_TOP + ((maxAlt - alt) / range) * (HEIGHT - PAD_TOP - PAD_BOTTOM);

  const groundY = yOf(0);
  const trainX = xOf(0);
  const trainY = yOf(currentAltitudeMeters);
  const linePoints = samples.map(s => `${xOf(s.offsetMeters).toFixed(1)},${yOf(s.altitudeMeters).toFixed(1)}`).join(" ");
  const firstX = xOf(samples[0].offsetMeters).toFixed(1);
  const lastX = xOf(samples[samples.length - 1].offsetMeters).toFixed(1);
  const areaPath = `M ${firstX},${groundY.toFixed(1)} L ${linePoints.replaceAll(" ", " L ")} L ${lastX},${groundY.toFixed(1)} Z`;

  // 인접 역 라벨이 서로 겹치지 않도록 최소 간격을 확보한다.
  const visibleStops: (ProfileStopMarker & { x: number; y: number })[] = [];
  for (const stop of stops) {
    const x = xOf(stop.offsetMeters);
    if (x < PAD_X + 18 || x > WIDTH - PAD_X - 18) continue;
    const prev = visibleStops.at(-1);
    if (prev && x - prev.x < 48) {
      if (stop.role === "current" || stop.role === "next") {
        visibleStops[visibleStops.length - 1] = { ...stop, x, y: yOf(stop.altitudeMeters) };
      }
      continue;
    }
    visibleStops.push({ ...stop, x, y: yOf(stop.altitudeMeters) });
  }

  return (
    <div className="xray-profile" aria-label="레일 심도 종단 단면">
      <svg className="xray-profile-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="전후 1.2km 레일 고도 종단 단면">
        <line
          x1={PAD_X}
          y1={groundY}
          x2={WIDTH - PAD_X}
          y2={groundY}
          stroke="currentColor"
          strokeOpacity="0.26"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <text x={PAD_X + 2} y={Math.max(9, groundY - 3)} className="xray-profile-axis">
          0m
        </text>

        <path d={areaPath} fill={lineColor} fillOpacity="0.16" />
        <polyline
          points={linePoints}
          fill="none"
          stroke={lineColor}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {visibleStops.map(stop => (
          <g key={`${stop.station}-${stop.offsetMeters}`}>
            <circle
              cx={stop.x}
              cy={stop.y}
              r={stop.role === "current" || stop.role === "next" ? 2.5 : 1.8}
              fill={stop.role === "current" || stop.role === "next" ? lineColor : "currentColor"}
              fillOpacity={stop.role === "current" || stop.role === "next" ? 1 : 0.45}
            />
            <text
              x={stop.x}
              y={HEIGHT - 3}
              textAnchor="middle"
              className={stop.role === "current" || stop.role === "next" ? "xray-profile-stop active" : "xray-profile-stop"}
            >
              {stop.station}
            </text>
          </g>
        ))}

        <line
          x1={trainX}
          y1={groundY}
          x2={trainX}
          y2={trainY}
          stroke={lineColor}
          strokeWidth="1"
          strokeDasharray="2 2"
        />
        <circle cx={trainX} cy={trainY} r="5.5" fill={lineColor} fillOpacity="0.24" />
        <circle cx={trainX} cy={trainY} r="2.8" fill={lineColor} />
      </svg>
    </div>
  );
}
