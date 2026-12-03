import { canopyByEntrance } from "../subway/station-canopies";
import { publicMetrics } from "../subway/station-public-metrics";
import { entranceForStations, type PhotoEntrance } from "./station-photo-entrance";

const number = new Intl.NumberFormat("ko-KR",{maximumFractionDigits:2});
export function StationMetrics({stationId, onLocate}: {stationId:string; onLocate:(exit:PhotoEntrance)=>void}) {
  const data=publicMetrics.stations[stationId];
  if (!data) return null;
  const rows=Object.entries(data.entrances ?? {}).sort(([a],[b])=>a.localeCompare(b,"ko",{numeric:true}));
  return <details className="station-metrics">
    <summary>공사 등록 면적·출입구</summary>
    <dl>{([["역사 면적",data.totalArea],["대합실 면적",data.hallArea],["승강장 면적",data.platformArea]] as const).map(([label,n])=>
      n!=null && <div key={label}><dt>{label}</dt><dd>{number.format(n)} m²</dd></div>)}
      {data.levels && <div><dt>역사 층수</dt><dd>{data.levels}</dd></div>}
      {data.exitCount!=null && <div><dt>운영자료 출입구</dt><dd>{data.exitCount}개</dd></div>}
    </dl>
    {rows.length>0 && <table>
      <caption>출입구별 폭과 차양</caption>
      <thead><tr><th>출구</th><th>폭</th><th>차양</th><th>설치년</th></tr></thead>
      <tbody>{rows.map(([ref,row])=>{
        const entrance=entranceForStations([stationId],ref);
        const roof=entrance && canopyByEntrance.get(entrance.osm);
        return <tr key={ref}><th scope="row">{entrance ? <button type="button" onClick={()=>onLocate(entrance)}
          aria-label={`지도에서 등록 출구 ${ref}번 보기`}>{ref}번</button> : `${ref}번`}</th>
          <td>{row.width!=null ? number.format(row.width)+" m" : "미측정"}</td>
          <td>{row.type}{roof && <> · <a href={`https://www.openstreetmap.org/${roof.properties.osm}`} target="_blank" rel="noreferrer"
            title={roof.properties.basis==="node" ? "출구 노드가 포함된 OSM 외곽" : "출구 위치와 등록 폭으로 대조한 OSM 외곽"}>OSM 외곽</a></>}</td>
          <td>{row.year ?? "—"}</td></tr>;
      })}</tbody>
    </table>}
    <footer>{publicMetrics.asOf} · <a href={publicMetrics.sources.areas.source} target="_blank" rel="noreferrer">여객 면적</a>
      {data.levels && <a href={publicMetrics.sources.operations.source} target="_blank" rel="noreferrer">역사 운영</a>}
      {rows.length>0 && <a href={publicMetrics.sources.exits.source} target="_blank" rel="noreferrer">출구 제원</a>}</footer>
  </details>;
}
