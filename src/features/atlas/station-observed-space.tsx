import { lazy, Suspense, useRef, useState } from "react";
import type { FieldObservation } from "../subway/station-field-observations";
import { entranceForStations, type PhotoEntrance } from "./station-photo-entrance";

const ModelView = lazy(()=>import("./station-exterior-view"));

export function StationObservedSpace({record,onLocate}: {record:FieldObservation; onLocate:(exit:PhotoEntrance)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [showModel,setShowModel]=useState(false);
  const entrance=record.exit && entranceForStations([record.station],record.exit);
  const source=<a href={record.source} target="_blank" rel="noreferrer">{record.author} · 현장 사진 원문</a>;
  return <section className="station-reference station-observed-space" aria-label={record.label}>
    <h4>{record.label}</h4>
    <p>{record.note}</p>
    <div className="station-photo-credit">{record.dated} 현장 기록 · {source}</div>
    <div className="atlas-actions">
      <button type="button" onClick={()=>{setShowModel(true);dialog.current?.showModal();}}>현장 관찰 모형 보기</button>
      {entrance && <button type="button" onClick={()=>onLocate(entrance)}>지도에서 {entrance.ref}번 출구 보기</button>}
    </div>
    <dialog ref={dialog} className="station-comparison station-observation-dialog" aria-label={record.label+" 현장 관찰 모형"} onClose={()=>setShowModel(false)}>
      {showModel && <>
        <div className="station-comparison-heading"><h2>{record.label}</h2><button type="button" onClick={()=>dialog.current?.close()}>닫기</button></div>
        <Suspense fallback={<div className="station-photo-canvas">모형 불러오는 중…</div>}><ModelView site={record}/></Suspense>
        <p>{record.scale}</p><p className="station-comparison-hint">{record.dateBasis} {record.dateSource &&
          <a href={record.dateSource} target="_blank" rel="noreferrer">촬영 시기 대조 자료</a>}</p>
        <div className="station-photo-credit">{source} · <a href={record.official} target="_blank" rel="noreferrer">공간 자료</a></div>
      </>}
    </dialog>
  </section>;
}
