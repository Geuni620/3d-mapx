import { useEffect, useState } from "react";
import { streetFile } from "./street-data";
import type { TravelNetwork } from "./travel-network";
import type { TravelEndpoint } from "./travel-route";

type Place = [name:string, address:string, lon:number, lat:number, osmId:number];
let catalog: Promise<Place[]> | undefined;
const normalize = (s:string) => s.replace(/\s/g,"").toLowerCase();

export function TravelPlaceSearch({network, role, choose}: {
  network:TravelNetwork; role:"출발지"|"도착지"; choose:(endpoint:TravelEndpoint)=>void;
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
  return <div className="travel-place-search">
    <input type="search" aria-label={role+" 검색"} placeholder={role+" 검색 · 역 또는 아파트"} value={query}
      onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter" && hits[0]) choose(hits[0].endpoint);}}/>
    {term && <ul>{hits.slice(0,7).map(hit=><li key={hit.key}><button type="button" onClick={()=>choose(hit.endpoint)}>
      <b>{hit.name}</b><small>{hit.detail}</small></button></li>)}</ul>}
    {term && !hits.length && <small role="status">{failed ? "단지 자료를 불러오지 못했습니다. 지도에서 위치를 선택하세요." :
      places.length ? "검색 결과가 없습니다. 지도에서도 위치를 선택할 수 있습니다." : "단지 목록을 불러오는 중입니다."}</small>}
  </div>;
}
