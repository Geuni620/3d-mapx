import { lazy, Suspense, useRef, useState } from "react";
import { guideDataUrl, guideStations, photoLicenses, photosForStation, photoSource, photoUrl, type StationPhoto } from "../subway/station-photographs";
import { JAYANG_PHOTO_ID } from "../subway/jayang-exterior";
import { siteForPhoto } from "../subway/station-sites";
import { entranceForPhoto, type PhotoEntrance } from "./station-photo-entrance";
import { publicEntrance, publicMetrics } from "../subway/station-public-metrics";
import { observationByStation } from "../subway/station-field-observations";
import { surfacesForPhoto, surfaceKindNames, surfaceUrl } from "../subway/station-surfaces";

const PhotoModel = lazy(() => import("./station-photo-model"));
const StationExteriorView = lazy(() => import("./station-exterior-view"));

function Credit({ photo }: { photo: StationPhoto }) {
  return <div className="station-photo-credit">
    <time dateTime={photo.taken}>{photo.taken} 촬영</time> · {photo.author} ·{" "}
    <a href={photoSource(photo)} target="_blank" rel="noreferrer">원본 사진</a> ·{" "}
    <a href={photoLicenses[photo.license]} target="_blank" rel="noreferrer">{photo.license}</a>
    <span>{photo.editNote ?? "열람용 축소 · WebP 변환"}</span>
  </div>;
}

export function StationVisualReference({ stationId, label, focusedExit, onLocate }: {
  stationId:string; label:string; focusedExit?:string; onLocate:(exit?:PhotoEntrance)=>void;
}) {
  const photos = photosForStation(stationId);
  const hasGuide = guideStations.has(stationId);
  const [guide, setGuide] = useState(!photos.length);
  const [index, setIndex] = useState(0);
  const [compare, setCompare] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const photo = photos[index];
  const entrance = photo && entranceForPhoto(photo);
  const entranceFact = entrance && publicEntrance(photo.stations,entrance.ref);
  const jayang = photo?.page === JAYANG_PHOTO_ID;
  const site = photo && siteForPhoto.get(photo.page);
  const surfaces = photo ? surfacesForPhoto(photo.page) : [];
  const surfaceLabel = (kind: keyof typeof surfaceKindNames) =>
    kind==="door" && photo?.platform?.screenDoors ? "승강장 안전문" : kind==="door" && photo?.publicSpace==="gray-street-entrance" ? "유리문" : surfaceKindNames[kind];
  const surface = surfaces[0];
  const canModel = site || surface || photo?.publicSpace || photo?.facade || (photo?.platform?.floor && photo.platform.roof);
  const guideUrl = `/station-guides-2026/${stationId}.webp`;
  if (!photos.length && !hasGuide) return observationByStation.has(stationId) ? null : <p className="station-year-status">2026년 촬영 사진과 공식 안내도 미확보</p>;
  return <section className="station-reference" aria-label="2026년 역사 이미지">
    {photos.length > 0 && hasGuide && <div className="station-reference-tabs" role="group" aria-label="이미지 종류">
      <button type="button" aria-pressed={!guide} onClick={() => setGuide(false)}>현장 사진</button>
      <button type="button" aria-pressed={guide} onClick={() => {setGuide(true);onLocate();}}>공식 안내도</button>
    </div>}
    {guide ? <>
      <a className="station-reference-image station-guide-image" href={guideUrl} target="_blank" rel="noreferrer" aria-label={`${label} 공식 안내도 확대`}>
        <img src={guideUrl} alt={`${label} 서울교통공사 역이용안내도`} />
      </a>
      <div className="station-photo-credit">안내도 기준 2026.08.31 · <a href={guideDataUrl} target="_blank" rel="noreferrer">서울교통공사</a></div>
      {!photos.length && !observationByStation.has(stationId) && <p className="station-year-status">2026년 촬영 현장 사진 미확보</p>}
    </> : <>
      {photos.length > 1 && <select className="station-photo-select" aria-label="촬영 공간 선택" value={index} onChange={e => {
        setIndex(Number(e.target.value));onLocate();
      }}>
        {photos.map((p, i) => {
          const sameDate=photos.some(other=>other.page!==p.page && other.subject===p.subject && other.taken===p.taken);
          const view=p.view ?? (sameDate ? p.file.replace(/^\d{8}\s+/,"").replace(/\.[^.]+$/,"") : undefined);
          return <option key={p.page} value={i}>{p.subject}{view && " · "+view} · {p.taken}</option>;
        })}
      </select>}
      <a className="station-reference-image" href={photoUrl(photo)} target="_blank" rel="noreferrer" aria-label={`${label} ${photo.subject} 사진 확대`}>
        <img src={photoUrl(photo)} alt={`${label} ${photo.subject}. ${photo.note}`} />
      </a>
      <p className="station-photo-caption">{photo.note}</p>
      <Credit photo={photo} />
      {entranceFact && <div className="station-photo-credit">{entranceFact.width!=null && `출입구 폭 ${entranceFact.width}m · `}
        {entranceFact.type==="미설치" ? "차양 미설치" : `차양 ${entranceFact.type}`}{entranceFact.year && ` · ${entranceFact.year}년 설치`} ·{" "}
        <a href={publicMetrics.sources.exits.source} target="_blank" rel="noreferrer">공사 등록자료</a></div>}
      {entrance && <div className="atlas-actions"><button type="button" aria-pressed={focusedExit===entrance.osm}
        onClick={()=>onLocate(focusedExit===entrance.osm ? undefined : entrance)}>{focusedExit===entrance.osm ? "역사 전체 보기" : `지도에서 ${entrance.ref}번 출구 보기`}</button>
        <a href={`https://www.openstreetmap.org/${entrance.osm}`} target="_blank" rel="noreferrer">출구 좌표</a></div>}
      {surface && <div className="station-photo-credit">보정한 촬영면 {surfaces.map((s,i)=><span key={s.file} style={{display:"inline"}}>{i>0 && " · "}<a href={surfaceUrl(s)} target="_blank" rel="noreferrer">{surfaceLabel(s.surface)}</a></span>)}</div>}
      {canModel && <button type="button" className="station-compare-button" onClick={() => { setCompare(true); dialog.current?.showModal(); }}>사진과 3D 모형 비교</button>}
      <dialog ref={dialog} className="station-comparison" data-pilot={site ? true : undefined} aria-label={`${label} 사진과 3D 모형 비교`}
        onClose={() => setCompare(false)}>
        {compare && <>
          <div className="station-comparison-heading"><h2>{label} · {photo.subject}</h2>
            <button type="button" aria-label="사진 비교 닫기" onClick={() => dialog.current?.close()}>닫기</button></div>
          <div className="station-comparison-pair"><figure><figcaption>{photo.taken} 현장 사진</figcaption>
            <img src={photoUrl(photo)} alt={photo.note} /></figure>
            <figure><figcaption>{site ? `지도와 같은 3D 모형 · ${site.label} 실사` : surface ?
              `${surfaces.map(s=>surfaceLabel(s.surface)).join("·")} 실사 · ${photo.platform || photo.publicSpace || photo.facade ? "주변 형태 근사" : "촬영면 견본"}` :
              "사진에서 확인한 형태 · 무축척 모형"}</figcaption>
              <Suspense fallback={<div className="station-photo-canvas">모형 불러오는 중…</div>}>
                {site ? <StationExteriorView site={site} page={photo.page} /> : <PhotoModel photo={photo} entranceWidth={entranceFact?.width ?? undefined} />}
              </Suspense></figure></div>
          <p>{photo.note}</p>
          <p className="station-comparison-hint">{jayang ? "2번 출구 쪽 역명판과 창은 촬영본의 원근을 보정해 입혔습니다. 역사 외곽과 승강장 높이를 기준으로 삼고, 나머지 면과 교각·계단은 근사했습니다." : site?.key==="guseong" ? "2026년 7월 5일 세 시점에서 촬영한 유리 옆면·출입문·차양입니다. 출구 위치는 OSM, 방향은 촬영 위치와 방위, 폭과 높이는 사진 비례를 사용했습니다." :
            site?.kind==="facade" ? `${site.label} 한 구간을 OSM 건물 외곽에 맞췄습니다. 입면 높이와 기둥 간격은 사진 비례로 근사했습니다.` :
            site ? "촬영된 면은 원근을 보정해 OSM 외곽이나 출입구에 맞췄습니다. 층별 높이와 촬영되지 않은 면은 근사입니다." :
            photo.publicSpace==="gray-street-entrance" && entranceFact?.width ? <>출입구 폭 {entranceFact.width}m는 공사 등록값입니다. 높이와 깊이는 사진 비례로 근사했습니다. <a href={publicMetrics.sources.exits.source} target="_blank" rel="noreferrer">출구 제원</a></> :
            "드래그하거나 좌우 방향키로 돌려 보세요. 모형의 치수와 반복 간격은 예시입니다."}</p>
          <Credit photo={photo} />
        </>}
      </dialog>
    </>}
  </section>;
}
