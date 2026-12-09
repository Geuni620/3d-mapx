import { stationDepth, stationDepthDetail, type StationDepthDetail } from "./station-depth";
import "./xray.css";

export function DepthReading({
  depth,
  detail,
}: {
  depth: ReturnType<typeof stationDepth>;
  detail?: StationDepthDetail | null;
}) {
  if (!depth) return null;
  const source = depth.estimated ? "estimated" : "official";
  const badgeLabel = depth.estimated ? "Estimated" : "Official";
  const subtitle =
    depth.meters != null
      ? depth.estimated
        ? "Estimated · Interpolated between stations · Surface to rail"
        : "Official · Surface to rail level"
      : depth.estimated
        ? "Estimated · Underground level (no official depth)"
        : "Official · Underground structure";
  const meta =
    !depth.estimated && detail
      ? [
          detail.floor,
          detail.platformMeters != null ? `Platform ${detail.platformMeters} m` : null,
          detail.groundElevation != null && detail.railElevation != null
            ? `Ground ${detail.groundElevation} m / Rail ${detail.railElevation} m`
            : null,
        ].filter(Boolean)
      : [];
  return (
    <div className="xray-depth">
      <div className="xray-depth-head">
        <strong>
          Underground
          {depth.meters != null && (
            <>
              {" "}
              {depth.estimated ? "~" : ""}
              {depth.meters} <span>m</span>
            </>
          )}
        </strong>
        <span className="xray-depth-badge" data-source={source}>
          {badgeLabel}
        </span>
      </div>
      <small>{subtitle}</small>
      {meta.length > 0 && <small className="xray-depth-meta">{meta.join(" · ")}</small>}
    </div>
  );
}

export default function StationDepth({ id }: { id: string }) {
  return <DepthReading depth={stationDepth(id)} detail={stationDepthDetail(id)} />;
}
