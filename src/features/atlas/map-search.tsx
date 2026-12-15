import { useEffect, useRef, useState, type CSSProperties } from "react";
import { capitalStations } from "../subway/capital-network";
import { findMapEntries, type AtlasSelection } from "./map-search-data";
import { guideStations, photographedStations } from "../subway/station-photographs";
import { observationByStation } from "../subway/station-field-observations";
import { hasPhotographedFloor } from "../subway/station-facilities";
import { siteForStation } from "../subway/station-sites";

export type { AtlasSelection } from "./map-search-data";
// 운행 노선 필터는 좌측 노선 범례가 전담하므로 탐색에서는 역과 장래 철도만 다룬다.
const groups = {station:"역",rail:"장래 철도"} as const;
const photos=new Set([...photographedStations,...observationByStation.keys()]);
const imageGroups=[
  {label:"실사 외관",ids:new Set(siteForStation.keys())},
  {label:"실사 바닥",ids:new Set(capitalStations.filter(s=>hasPhotographedFloor(s.id)).map(s=>s.id))},
  {label:"현장 사진",ids:photos},
  {label:"안내도만",ids:new Set([...guideStations].filter(id=>!photos.has(id)))},
  {label:"이미지 미확보",ids:new Set(capitalStations.filter(s=>!photos.has(s.id) && !guideStations.has(s.id)).map(s=>s.id))},
];
const badgeStyle = (color?: string) => (color ? ({ "--line-color": color } as CSSProperties) : undefined);

export default function MapSearch({choose,overview,openXray,openOverview,trains,toggleTrains,vehicles,toggleVehicles,plans,togglePlans}: {
  choose:(s:AtlasSelection)=>void;overview:()=>void;openXray?:()=>void;openOverview?:()=>void;
  trains?:boolean;toggleTrains?:()=>void;vehicles?:boolean;toggleVehicles?:()=>void;plans?:boolean;togglePlans?:()=>void;
}) {
  const [query,setQuery]=useState("");
  const [group,setGroup]=useState("");
  const [imageGroup,setImageGroup]=useState("");
  const [limit,setLimit]=useState(10);
  const input=useRef<HTMLInputElement>(null);
  useEffect(()=>{input.current?.focus();},[]);
  const filter=group==="station" ? imageGroups.find(f=>f.label===imageGroup) : undefined;
  const results=findMapEntries(query,group,filter?.ids).filter(entry=>entry.kind!=="operating");
  return <>
    <input ref={input} type="search" aria-label="지도 검색" placeholder="역·장래 철도 검색" value={query}
      onChange={e=>{setQuery(e.target.value);setLimit(10);}}
      onKeyDown={e=>{if(e.key==="Enter" && !e.nativeEvent.isComposing && results[0]) {e.preventDefault();choose(results[0]);}}}/>
    <div className="map-search-scope"><select aria-label="검색 범위" value={group} onChange={e=>{setGroup(e.target.value);setLimit(10);}}>
      <option value="">전체</option>{Object.entries(groups).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select>
      {group==="station" && <select aria-label="2026년 이미지 범위" value={imageGroup} onChange={e=>{setImageGroup(e.target.value);setLimit(10);}}>
        <option value="">모든 자료</option>{imageGroups.map(f=><option key={f.label} value={f.label}>{f.label} · {f.ids.size}</option>)}</select>}
      <small>{results.length.toLocaleString("ko-KR")}건</small></div>
    <div className="map-search-results">{results.slice(0,limit).map(e=><button key={e.kind+e.id} type="button" onClick={()=>choose(e)}>
      <span>{e.name}</span><span className="line-badge" data-kind={e.kind==="rail" ? "rail" : undefined} style={badgeStyle(e.color)}>{e.detail}</span>
    </button>)}
      {!results.length && <p role="status">검색 결과가 없습니다.</p>}</div>
    {/* 스크롤 목록 안에 두면 목록 높이 제한에 잘려 끝까지 내려야만 보이므로 목록 바로 아래에 고정한다. */}
    {results.length>limit && <button type="button" className="map-search-more" onClick={()=>setLimit(limit+20)}>더 보기</button>}
    {toggleTrains && <button type="button" className="vehicle-toggle" aria-pressed={trains} onClick={toggleTrains}>열차 운행 <b>{trains ? "켜짐" : "꺼짐"}</b></button>}
    {toggleVehicles && <button type="button" className="vehicle-toggle" aria-pressed={vehicles} onClick={toggleVehicles}>버스 운행 <b>{vehicles ? "켜짐" : "꺼짐"}</b></button>}
    {togglePlans && <button type="button" className="vehicle-toggle" aria-pressed={plans} onClick={togglePlans}>장래 철도 계획선 <b>{plans ? "켜짐" : "꺼짐"}</b></button>}
    <div className="map-search-actions"><button type="button" onClick={overview}>수도권 전체 지도</button>{openXray && <button type="button" onClick={openXray}>지하 엑스레이</button>}{openOverview && <button type="button" onClick={openOverview}>지하 전체 보기</button>}</div>
  </>;
}
