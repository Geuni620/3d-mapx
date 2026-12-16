import { useEffect, useState, type ReactNode } from "react";
import { streetFile } from "./street-data";
import type { TravelNetwork } from "./travel-network";
import type { TravelEndpoint } from "./travel-route";

type Place = [name:string, address:string, lon:number, lat:number, osmId:number];
let catalog: Promise<Place[]> | undefined;
const normalize = (s:string) => s.replace(/\s/g,"").toLowerCase();

// trailing은 입력창 안 오른쪽에 붙는 보조 동작(현재 위치 등)이다. 따로 떠 있는 버튼을 만들지 않기 위해 입력 필드에 넣는다.
export function TravelPlaceSearch({network, role, choose, placeholder, ariaLabel, trailing}: {
  network:TravelNetwork; role:"출발지"|"도착지"; choose:(endpoint:TravelEndpoint)=>void; placeholder?:string; ariaLabel?:string; trailing?:ReactNode;
}) {
  const [query,setQuery]=useState("");
  const [places,setPlaces]=useState<Place[]>([]);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    catalog ??= streetFile("places.json.gz").then(buffer=>JSON.parse(new TextDecoder().decode(buffer)) as Place[])
      .catch(error=>{catalog=undefined; throw error;});
    catalog.then(rows=>{if(active)setPlaces(rows);},()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[]);
  const term=normalize(query);
  const hits:{key:string;name:string;detail:string;endpoint:TravelEndpoint}[]=[];
  if (term) {
    for (const station of network.complexes.values()) {
      if (!normalize(station.name+"역").includes(term)) continue;
      hits.push({key:"station-"+station.id,name:station.name,detail:"철도역",endpoint:{kind:"station",complex:station.id}});
    }
    for (const [name,address,lon,lat,id] of places) {
      if (!normalize(name+" "+address).includes(term)) continue;
      hits.push({key:"place-"+id,name,detail:address || "주거단지 대표점",endpoint:{kind:"point",coordinate:[lon,lat],label:name}});
    }
    hits.sort((a,b)=>Number(normalize(b.name)===term)-Number(normalize(a.name)===term) || a.name.length-b.name.length);
  }
  const selectHit = (endpoint: TravelEndpoint) => {
    setQuery("");
    choose(endpoint);
  };
  return <div className="travel-place-search">
    <div className="travel-place-field">
      <svg className="travel-place-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="7" cy="7" r="4.6" /><path d="m10.4 10.4 3.2 3.2" />
      </svg>
      <input type="search" aria-label={ariaLabel ?? (role+" 검색")} placeholder={placeholder ?? (role+" 검색 · 역 또는 아파트")} value={query}
        onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter" && hits[0]) selectHit(hits[0].endpoint);}}/>
      {trailing}
    </div>
    {term && <ul>{hits.slice(0,7).map(hit=><li key={hit.key}><button type="button" onClick={()=>selectHit(hit.endpoint)}>
      <b>{hit.name}</b><small>{hit.detail}</small></button></li>)}</ul>}
    {term && !hits.length && <small role="status">{failed ? "단지 자료를 불러오지 못했습니다. 지도에서 위치를 선택하세요." :
      places.length ? "검색 결과가 없습니다. 지도에서도 위치를 선택할 수 있습니다." : "단지 목록을 불러오는 중입니다."}</small>}
  </div>;
}
