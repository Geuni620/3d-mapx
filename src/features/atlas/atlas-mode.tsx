import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Marker, useMap } from "react-map-gl/maplibre";
import type { MapLayerMouseEvent } from "maplibre-gl";
import type { MapTheme } from "../../app/seoul-daylight";
import type { SubwayCoordinate } from "../subway/osm-subway-network";
import { capitalBounds, capitalStations as stations, korailSections, operatingLineById, stationBounds } from "../subway/capital-network";
import { REGIONAL_LABEL, REGIONAL_STOP } from "../../components/capital-rail-layers";
import { FOCUS_STOP, OperatingLineDetail, OperatingLineLayers } from "./operating-line-view";
import { FACILITIES, facilityStationIds, hasPhotoEdges, hasRegisteredEdges, hasPhotographedFloor, photographedFloorFeatures, stationFacilities, STRUCTURES } from "../subway/station-facilities";
import { SUBWAY_STATION_LABEL_LAYER_ID } from "../subway/subway-layer-ids";
import { districtList, districtOverview, DISTRICTS, railBounds, railProjects, relatedDistricts } from "./atlas-data";
import { AtlasLayers } from "./atlas-layers";
import { StationVisualReference } from "./station-visual-reference";
import type { PhotoEntrance } from "./station-photo-entrance";
import { StationMetrics } from "./station-metrics";
import { observationByStation } from "../subway/station-field-observations";
import { StationObservedSpace } from "./station-observed-space";
import { platformLevelText, registeredPlatforms } from "../subway/station-public-metrics";
import { siteCamera, siteForStation } from "../subway/station-sites";
import incheonExits from "../subway/data/incheon-entrances.json";
import { stationArea } from "../subway/station-area";
import type { AtlasSelection } from "./map-search";
import "./atlas.css";

type Tab = AtlasSelection["kind"];
const AreaView=lazy(()=>import("./station-area-view"));
const firstStation = stations.find(s => s.name === "당산" && s.line === "2")!;
const operatorExits: Record<string,string[] | undefined> = incheonExits.stops;
function Metric({ label, value }: { label: string; value?: string | null }) {
  return value ? <div><dt>{label}</dt><dd>{value}</dd></div> : null;
}

function PlatformDiagram({ layout }: { layout: string }) {
  const island = layout === "섬식";
  if (!island && layout !== "상대식") return null;
  const parts = island ? ["선로", "승강장", "선로"] : ["승강장", "선로", "선로", "승강장"];
  return <figure className="atlas-platform-diagram"><figcaption>{layout} 배치 예시</figcaption>
    <div>{parts.map((p, i) => <span key={i} data-track={p === "선로" || undefined}>{p}</span>)}</div></figure>;
}

export default function AtlasMode({ theme, initial, onClose, onTravel, showPhotoSurfaces, onPhotoSurfaces }: {
  theme: MapTheme; initial: AtlasSelection | null; onClose: () => void; onTravel: (origin: SubwayCoordinate) => void;
  showPhotoSurfaces: boolean; onPhotoSurfaces: (visible: boolean) => void;
}) {
  const { current: mapRef } = useMap();
  const panel = useRef<HTMLElement>(null);
  const [tab, setTab] = useState<Tab>(initial?.kind ?? "district");
  const [operatingId, setOperatingId] = useState(initial?.kind==="operating" ? initial.id : "GTXA");
  const operating = operatingLineById.get(operatingId)!;
  const [districtId, setDistrictId] = useState(() => initial?.kind==="district" ? initial.id : districtList[0].id);
  const [railId, setRailId] = useState(initial?.kind==="rail" ? initial.id : "okjeong-pocheon");
  const [stationId, setStationId] = useState(initial?.kind==="station" ? initial.id : firstStation.id);
  const [showArea,setShowArea] = useState<boolean|null>(null);
  const [overviewMode, setOverviewMode] = useState(false);
  const [stationDetail, setStationDetail] = useState<"whole" | "exterior" | "floor" | PhotoEntrance>("whole");
  const exteriorDetail = stationDetail === "exterior";
  const floorDetail = stationDetail === "floor";
  const photoEntrance = typeof stationDetail === "object" ? stationDetail : undefined;
  const [compact, setCompact] = useState(false);
  const district = districtList.find(d => d.id === districtId)!;
  const rail = railProjects.find(p => p.id === railId)!;
  const station = stations.find(s => s.id === stationId)!;
  const area=useMemo(()=>stationArea(station),[station]);
  const areaVisible=tab==="station" && (showArea ?? Boolean(area.physical || area.section)) && !overviewMode && stationDetail==="whole";
  const structure = STRUCTURES[station.id];
  const facilities = stationFacilities(station.id);
  const registeredExits = operatorExits[station.id];
  const observation = observationByStation.get(station.id);
  const platformRecord=registeredPlatforms.stations[station.id];
  const complexExits = facilities.filter(f=>f.properties.interchange && !facilityStationIds(f).includes(station.id));
  const count = (kind: string) => facilities.filter(f => f.properties.kind === kind).length;
  const districtSource = `https://map.jigu.go.kr/map/selectDstrcData.json?dstrcNo=${district.id}`;
  const title = tab === "district" ? district.name : tab === "rail" ? rail.name : tab === "operating" ? operating.label : `${station.name} · ${station.lineLabel}`;
  const site = tab === "station" ? siteForStation.get(station.id) : undefined;
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !site) return;
    const limit = map.getMaxPitch();
    map.setMaxPitch(Math.max(73,limit));
    return () => { map.setMaxPitch(limit); };
  }, [mapRef, site]);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !panel.current) return;
    const fit = () => {
      const mobile = map.getContainer().clientWidth <= 640;
      const padding = { top: mobile ? 64 : 60, right: mobile ? 22 : 360, bottom: mobile ? (panel.current?.offsetHeight ?? 190) + 28 : 54, left: mobile ? 22 : 56 };
      const bounds = overviewMode ? (tab==="station" || tab==="operating" ? capitalBounds : districtOverview) :
        tab === "district" ? district.bounds : tab === "rail" ? railBounds(rail) : tab === "operating" ? stationBounds(operating.stations) : null;
      if (bounds) {
        map.fitBounds(bounds, { padding, pitch: 0, bearing: 0, maxZoom: 15.5, duration: 0 });
      } else if (tab === "station" && photoEntrance) {
        map.easeTo({center:photoEntrance.point, zoom:mobile ? 18.3 : 19.0, pitch:35, bearing:0,
          offset:[(padding.left-padding.right)/2,(padding.top-padding.bottom)/2], duration:0});
      } else if (tab === "station" && floorDetail && hasPhotographedFloor(station.id)) {
        const polygon = photographedFloorFeatures(station.id)[0].geometry;
        if (polygon.type !== "Polygon") return;
        const ring = polygon.coordinates[0];
        const xs = ring.map(p=>p[0]), ys = ring.map(p=>p[1]);
        map.easeTo({center:[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2],
          zoom:mobile ? 18.4 : 19.2,pitch:35,bearing:-20,offset:[(padding.left-padding.right)/2,(padding.top-padding.bottom)/2],duration:0});
      } else if (site && exteriorDetail) {
        map.easeTo({ ...siteCamera(site,exteriorDetail,mobile), offset: [(padding.left-padding.right)/2,(padding.top-padding.bottom)/2], duration:0 });
      } else if (tab === "station") {
        map.fitBounds(area.bounds,{padding,bearing:-24,pitch:35,maxZoom:18.8,duration:0});
      } else {
        map.fitBounds(districtOverview, { padding, pitch: 0, bearing: 0, duration: 0 });
      }
    };
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(map.getContainer());
    observer.observe(panel.current);
    schedule();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [mapRef, tab, district, rail, operating, station, site, area, overviewMode, compact, exteriorDetail, floorDetail, photoEntrance]);

  const choose = useCallback((next: Tab, id: string) => {
    setTab(next);
    setShowArea(null);
    setOverviewMode(false);
    setStationDetail("whole");
    if (next === "district") setDistrictId(id);
    else if (next === "rail") setRailId(id);
    else if (next === "operating") setOperatingId(id);
    else setStationId(id);
  }, []);
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;
    const pick = (e: MapLayerMouseEvent) => {
      const stationLayers = [SUBWAY_STATION_LABEL_LAYER_ID,REGIONAL_STOP,REGIONAL_LABEL,FOCUS_STOP,"operating-line-names"];
      const layers = (tab === "station" || tab === "operating" ? stationLayers :
        ["atlas-district-label", "atlas-rail-stop", "atlas-rail-path", "atlas-district-fill"]).filter(id => map.getLayer(id));
      if (!layers.length) return;
      const hits = map.queryRenderedFeatures(e.point, { layers });
      const hit = (tab==="rail" && hits.find(f=>f.layer.id.startsWith("atlas-rail") && f.properties.id===railId)) || hits[0];
      if (!hit) return;
      const next = stationLayers.includes(hit.layer.id) ? "station" : hit.layer.id.startsWith("atlas-rail") ? "rail" : "district";
      choose(next, String(hit.properties.id));
    };
    map.on("click", pick);
    return () => { map.off("click", pick); };
  }, [mapRef, tab, choose, railId]);

  return <>
    {tab==="station" && !overviewMode && photoEntrance &&
      <Marker longitude={photoEntrance.point[0]} latitude={photoEntrance.point[1]} anchor="bottom" offset={[0,-7]}>
        <span className="station-photo-location">{station.name}역 {photoEntrance.ref}번 출구</span>
      </Marker>}
    {tab === "operating" && <OperatingLineLayers line={operating} dark={theme==="dark"} />}
    {(tab === "rail" || tab === "district") && <AtlasLayers dark={theme === "dark"} districtId={overviewMode || tab !== "district" ? "" : districtId}
      railId={overviewMode || tab !== "rail" ? "" : railId} />}
    {areaVisible && <Suspense fallback={null}><AreaView key={station.id} area={area} onMap={()=>setShowArea(false)}/></Suspense>}
    <section ref={panel} className="atlas-panel" data-compact={compact || undefined} aria-label="수도권 개발계획과 역사">
      <header><h2>{title}</h2><button type="button" className="atlas-fold" onClick={() => setCompact(!compact)} aria-expanded={!compact}>{compact ? "펼치기" : "접기"}</button>
        <button type="button" className="atlas-close" onClick={onClose} aria-label="공간 탐색 닫기">×</button></header>
      <div className="atlas-body">
        <article aria-live="polite">
          {tab==="operating" && <OperatingLineDetail line={operating} choose={id=>choose("station",id)} onProject={id=>choose("rail",id)} />}
          {tab === "district" && <>
            <p>{district.location}</p>
            <dl><Metric label="등록 단계" value={district.stage} />
              {district.mapStage !== district.stage && <Metric label="공간자료 단계" value={district.mapStage} />}
              <Metric label="사업기간" value={district.period} /><Metric label="등록 면적" value={district.area ? `${district.area} m²` : null} />
              <Metric label="근거 법령" value={district.law} /></dl>
            {!district.bounds && <p>사업지구는 등록됐으며 표시할 경계를 확보하지 못했습니다.</p>}
            <footer>목록 기준 {DISTRICTS.asOf} · <a href="https://www.jigu.go.kr/index.do" target="_blank" rel="noreferrer">택지정보시스템</a>
              {district.bounds && <> · <a href={districtSource} target="_blank" rel="noreferrer">경계 원본</a></>}</footer>
            {railProjects.filter(p => relatedDistricts[p.id]?.includes(districtId)).map(p =>
              <button className="atlas-related" type="button" key={p.id} onClick={() => choose("rail", p.id)}>연계 철도 · {p.name} ↗</button>)}
          </>}
          {tab === "rail" && <><p>{rail.note}</p><dl><Metric label="사업 단계" value={rail.stage} /><Metric label="일정" value={rail.schedule} />
            <Metric label="지도 근거" value={rail.geometryNote} /></dl><footer>{rail.sources.map(s => <a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.org}</a>)}</footer>
            {relatedDistricts[rail.id]?.map(id => <button className="atlas-related" key={id} type="button" onClick={() => choose("district", id)}>
              연계 지구 · {districtList.find(d => d.id === id)?.name} ↗</button>)}</>}
          {tab === "station" && <><div className="station-reference-tabs" role="group" aria-label="역사 보기">
            <button type="button" aria-pressed={areaVisible} onClick={()=>{setStationDetail("whole");setOverviewMode(false);setShowArea(true);}}>{area.section ? "면적·심도 단면" : area.physical ? "전체 배치 3D" : "출입구 위치 보기"}</button>
            <button type="button" aria-pressed={!areaVisible && !overviewMode} onClick={()=>{setStationDetail("whole");setOverviewMode(false);setShowArea(false);}}>지도</button></div>
            {observation && <StationObservedSpace key={observation.key} record={observation}
            onLocate={exit=>{setStationDetail(exit);setOverviewMode(false);}} />}
            <StationVisualReference key={station.id} stationId={station.id} label={title}
            focusedExit={overviewMode ? undefined : photoEntrance?.osm} onLocate={exit=>{
              setStationDetail(exit ?? "whole");
              setOverviewMode(false);
            }} />
            <details className="atlas-disclosure" key={"metrics-"+station.id}><summary>시설·지도 자료</summary>
            {(site || hasPhotographedFloor(station.id)) && <div className="station-reference-tabs" role="group" aria-label="지도 위 역사 표현">
              <button type="button" aria-pressed={!showPhotoSurfaces} onClick={() => {onPhotoSurfaces(false);setShowArea(false);}}>기존 도형</button>
              <button type="button" aria-pressed={showPhotoSurfaces} onClick={() => {onPhotoSurfaces(true);setShowArea(false);}}>{site ? "실사 외관" : "실사 마감"}</button>
            </div>}
            {site && <div className="atlas-actions" aria-label="역사 외관 지도 시점">
              {["지도에서 역사 전체",site.label+" 가까이"].map((label,i) => <button key={label} type="button" aria-pressed={!overviewMode && stationDetail === (i ? "exterior" : "whole")} onClick={() => {
                setOverviewMode(false);
                setShowArea(false);
                setStationDetail(i ? "exterior" : "whole");
              }}>{label}</button>)}</div>}
            {hasPhotographedFloor(station.id) && <div className="atlas-actions"><button type="button" aria-pressed={floorDetail && !overviewMode}
              onClick={()=>{setStationDetail(floorDetail ? "whole" : "floor");setOverviewMode(false);}}>{floorDetail ? "역사 전체 보기" : "승강장 바닥 확대"}</button></div>}
            <dl><Metric label="코레일 구간" value={korailSections(station.id).join(" · ")} /><Metric label="승강장 층" value={structure?.floor ?? platformLevelText(station.id) ?? "자료 미확보"} />
            <Metric label="승강장 형식" value={structure?.layout} />
            {structure?.depth != null && <Metric label="승강장 높이" value={structure.depth === 0 ? "지표면" : `지표 ${structure.depth > 0 ? "아래" : "위"} ${Math.abs(structure.depth)}m`} />}</dl>
            {structure && <PlatformDiagram layout={structure.layout} />}
            <StationMetrics stationId={station.id} onLocate={exit=>{setStationDetail(exit);setOverviewMode(false);}} />
            <div className="atlas-legend"><span data-key="platform">승강장 {count("platform")}</span>
              <span data-key="entrance">출입구 {count("entrance")}</span><span data-key="building">역사 건물 {count("building")}</span></div>
            {registeredExits && <p className="atlas-note">인천교통공사 등록 출구 {registeredExits.join("·")}번 · <a
              href={incheonExits.source} target="_blank" rel="noreferrer">공식 자료 {incheonExits.asOf}</a></p>}
            <p className="atlas-note">숫자는 지도에 연결된 도형 수입니다. 일부 출입구와 건물은 역과의 거리로 연결했습니다.</p>
            {complexExits.length>0 && <p className="atlas-note">출입구 중 {complexExits.length}개는 <a
              href={`https://www.openstreetmap.org/relation/${complexExits[0].properties.interchange!.group}`} target="_blank" rel="noreferrer">같은 환승역 단지</a>에 등록된 출입구입니다. 다른 노선 쪽 출입구도 포함합니다.</p>}
            {facilities.some(f=>f.properties.levels && f.properties.height==null) && <p className="atlas-note">층수만 등록된 건물의 높이는 OSM 지상 층수에 3.5m를 곱한 근사값입니다.</p>}
            {hasPhotographedFloor(station.id) && <p className="atlas-note">승강장의 바닥은 이 역 사진에서 보정한 마감 견본을 도형 위에 반복한 표현입니다.</p>}
            {hasPhotoEdges(station.id) && <p className="atlas-note">안전문 표시는 사진과 OSM 선로 쪽 승강장 변을 조합한 근사 표현입니다. 개별 문의 위치와 높이는 미측정입니다.</p>}
            {hasRegisteredEdges(station.id) && <p className="atlas-note">공단 승강장 등록자료에서 설치를 확인한 안전문은 OSM 선로와 평행한 승강장 변에 표시했습니다. 표시 길이는 근사입니다.</p>}
            <footer><a href={station.sourceUrl} target="_blank" rel="noreferrer">역·노선 OSM · {station.sourceDate}</a> · 시설 {FACILITIES.asOf}
              {station.serviceSource && <a href={station.serviceSource} target="_blank" rel="noreferrer">정차 근거</a>}
              {platformRecord && <a href={`https://www.data.go.kr/data/${platformRecord.sources[0]}/fileData.do`} target="_blank" rel="noreferrer">공단 승강장 자료 {registeredPlatforms.asOf}</a>}
              {structure && <a href="https://www.data.go.kr/data/15071319/fileData.do" target="_blank" rel="noreferrer">서울교통공사 역사심도정보</a>}</footer></details></>}
        </article>
        {(tab === "rail" || tab === "district") && <div className="atlas-legend"><span data-key="housing">공공주택</span><span data-key="land">택지개발</span>
          <span data-key="urban">도시개발</span><span data-key="rail">계획 철도</span></div>}
        <div className="atlas-actions"><button type="button" onClick={() => setOverviewMode(!overviewMode)}>{overviewMode ? "선택 위치" : "수도권 전체"}</button>
          {tab === "district" && district.center && <button type="button" onClick={() => onTravel(district.center!)}>지구 대표점에서 소요시간 비교</button>}</div>
      </div>
    </section>
  </>;
}
