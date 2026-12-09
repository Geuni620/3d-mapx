import { stationDepth } from "./station-depth";
import "./xray.css";

export function DepthReading({ depth }: { depth: ReturnType<typeof stationDepth> }) {
  if (!depth) return null;
  return <div className="xray-depth">
    <strong>지하{depth.meters != null && <> {depth.estimated ? "약 " : ""}{depth.meters} <span>m</span></>}</strong>
    {depth.meters != null && <small>{depth.estimated ? "앱 추정 · 역 사이 보간" : "공식 심도"} · 지표에서 레일면까지</small>}
  </div>;
}
export default function StationDepth({ id }: { id: string }) {
  return <DepthReading depth={stationDepth(id)} />;
}
