import { lazy, Suspense, useCallback, useMemo, useRef, useState, useEffect, type RefObject } from "react";
import type { Map as LibreMap } from "maplibre-gl";
import MapView, { useMap, useControl, type MapRef } from "react-map-gl/maplibre";
import { MapboxOverlay } from "@deck.gl/mapbox";
import type { LayersList } from "@deck.gl/core";
import { getDefaultMapAtmosphere, getSeoulTransitColors, SEOUL_TRANSIT_STYLES } from "../app/map-style";
import type { MapTheme } from "../app/seoul-daylight";
import { INITIAL_VIEW_STATE } from "../app/map-config";
import { SEOUL_SUBWAY_OSM_NETWORK } from "../features/subway/osm-subway-network";
import { createSubwayVisualLevel, createSubwayDeckLayers, createSubwayDeckView, createSubwayDisplayStations, getSubwayMapPaths, createSubwayStationCircles } from "../features/subway/subway-paths";
import { SUBWAY_STATION_LABEL_LAYER_ID } from "../features/subway/subway-layer-ids";
import { orderStationLabels } from "../features/subway/station-labels";
import { transformJayangTile } from "../features/subway/jayang-tile-protocol";
import { SeoulSubwayLayers } from "./seoul-subway-layers";
import { MapSky } from "./map-sky";
import { CapitalRailLayers, REGIONAL_LABEL, REGIONAL_STOP } from "./capital-rail-layers";
import { INTERCHANGE_STOP, InterchangeStationLayers } from "./interchange-station-layers";
import { TunnelPortalLayers } from "./tunnel-portal-layers";
import { UserLocationControl } from "./user-location-control";
import { MapCameraControl } from "./map-camera-control";
import { ActiveTrainRoute } from "./active-train-route";
import { trainLineNumber } from "../features/subway/train-active-route";
import type { InspectableTrain, InspectionRequest } from "../features/subway/xray/xray-state";
import { interchangeStationForComplex } from "../features/atlas/line-interchanges";
import { capitalBounds } from "../features/subway/capital-network";
import type { AtlasSelection } from "../features/atlas/map-search";
import { focusedOperatingLine, mapTrainLines, type mapEntry } from "../features/atlas/map-navigation";
import type { VisibleFacilities } from "../features/subway/station-map-volumes";
import { lightingProfiles, mapAtmosphere, type LightingTime } from "../features/cinematic/lighting-preset";
import { CinematicSources, type ModelSources } from "../features/cinematic/model-sources";
import { nightBuildingColor } from "../app/night-building-color";
import { preloadTravelMode } from "../features/travel-time/preload-travel-mode";

const CinematicLayer = lazy(() => import("../features/cinematic/cinematic-layer"));
const PerfOverlay = lazy(() => import("../features/debug/perf-overlay"));

const Volumes=lazy(()=>import("../features/subway/station-map-volumes"));
const Focus=lazy(()=>import("../features/atlas/station-map-focus"));
const FocusedLineStops=lazy(()=>import("../features/atlas/focused-line-stops"));
const Plans=lazy(()=>import("../features/atlas/atlas-layers").then(m=>({default:m.AtlasLayers})));
const BusVehicles=lazy(()=>import("../features/travel-time/bus-vehicles"));
const RegionalTrains=lazy(()=>import("./regional-trains"));
const MapTrains=lazy(()=>import("./map-trains"));
const TravelRoute = lazy(preloadTravelMode);
const DroneMode=lazy(()=>import("../features/drone/drone-mode"));
const ChristmasSnowGround=lazy(()=>import("../features/christmas/christmas-snow-ground").then(m=>({default:m.ChristmasSnowGround})));
const ChristmasTreeLayer=lazy(()=>import("../features/christmas/christmas-tree-layer").then(m=>({default:m.ChristmasTreeLayer})));
const ChristmasCinemaReel=lazy(()=>import("../features/christmas/christmas-cinema-reel").then(m=>({default:m.ChristmasCinemaReel})));
// 크리스마스 모드를 켰을 때 서울광장 대형 트리와 눈 쌓인 주변 도심·지하철 노선이 건물에 가리지 않고 바로 보이도록 맞춘다.
const CHRISTMAS_TRAIN_VIEW = {
  center: [126.97797, 37.56568] as [number, number],
  zoom: 17.5,
  pitch: 54,
  bearing: 36,
};
const stations=createSubwayDisplayStations(SEOUL_SUBWAY_OSM_NETWORK.stations);
const paths=getSubwayMapPaths();
const circles=createSubwayStationCircles(stations);
type RailBounds = {west:number; east:number; south:number; north:number};
const pathBounds=paths.map(path=>{
  const b={west:Infinity,east:-Infinity,south:Infinity,north:-Infinity};
  for (const [x,y] of path.elevatedPath) {
    b.west=Math.min(b.west,x); b.east=Math.max(b.east,x);
    b.south=Math.min(b.south,y); b.north=Math.max(b.north,y);
  }
  return b;
});
const visibility={isRouteLayerVisible:true,isStationCircleLayerVisible:true,isTrainLayerVisible:true};
const blank:LayersList=[];
type FacilityModule=typeof import("../features/subway/station-facilities");

export function SeoulSubwayMap({mapRef,entry,select,changeReference,travel,xray,closeXray,initialXrayStationId,drone,closeDrone,vehicles,trains=true,plans,christmas=false,menuOpen,closeTravel,theme,lighting,inspection,inspect,onUserMove}:{
  inspection: {request: InspectionRequest | "url" | null; key: number}; inspect: (request: InspectionRequest | null) => void;
  mapRef:RefObject<MapRef|null>;entry:ReturnType<typeof mapEntry>;select:(s:AtlasSelection|null,boarding?:boolean)=>void;
  changeReference:(key:string,close:boolean)=>void;travel:boolean;xray?:boolean;closeXray?:()=>void;initialXrayStationId?:string;drone?:boolean;closeDrone?:()=>void;vehicles?:boolean;trains?:boolean;onUserMove?:()=>void;plans?:boolean;christmas?:boolean;menuOpen:boolean;closeTravel:()=>void;theme:MapTheme;lighting?:LightingTime;
}) {
  // 스타일을 통째로 바꾸면 React로 붙인 소스·레이어가 지워지므로 첫 스타일만 쓰고 색은 MapThemeColors가 바꾼다.
  const [initialStyle]=useState(()=>SEOUL_TRANSIT_STYLES[theme]);
  // 프로덕션 배포본에서도 실측할 수 있도록 DEV 제한 없이 ?debug=1일 때만 오버레이를 동적 로드한다.
  const [debugPerf]=useState(()=>typeof location!=="undefined" && new URLSearchParams(location.search).get("debug")==="1");
  const cinematic = Boolean(lighting);
  // 모델 공급원 Map이 바뀌면 시네마틱 레이어가 등록한 모델을 잃는다.
  const sources = useMemo<ModelSources | undefined>(() => cinematic ? new Map() : undefined, [cinematic]);
  const {selection,reference,closeup}=entry;
  const [activeTrain, setActiveTrain] = useState<InspectableTrain | null>(null);
  const selectedLine=focusedOperatingLine(selection);
  const effectiveActiveTrain = !travel && !drone && !inspection.request && !closeup ? activeTrain : null;
  const focusedLineId = selectedLine?.id ?? (effectiveActiveTrain ? String(trainLineNumber(effectiveActiveTrain)) : undefined);
  // 열차 레이어 effect가 노선 목록 참조에 의존한다.
  const trainLines=useMemo(()=>mapTrainLines(focusedLineId),[focusedLineId]);
  const [zoom,setZoom]=useState(entry.camera?.zoom ?? (christmas ? CHRISTMAS_TRAIN_VIEW.zoom : INITIAL_VIEW_STATE.zoom));
  const [snowProgress, setSnowProgress] = useState(0);
  const [forcedSnow, setForcedSnow] = useState<number | null>(null);
  const [phase,setPhase]=useState("");
  // 광역 열차 점은 2MB대 시간표를 읽으므로 첫 화면 타일이 그려진 뒤에 붙인다.
  // 라벨 정렬이 매 프레임 스타일을 바꿔 load 이벤트가 오지 않으므로 render에서 직접 확인한다.
  const [loaded,setLoaded]=useState(false);
  const showTrains=trains || travel;
  const [railBounds,setRailBounds]=useState<RailBounds|null>(null);
  const boundsRef=useRef<RailBounds|null>(null);
  const filterTracks=Boolean((vehicles || travel) && !inspection.request && !xray && !closeup);
  // 지도 이벤트와 effect 의존성에 쓰여 매 렌더 다시 구독하지 않게 한다.
  const syncRailBounds=useCallback((map:LibreMap)=>{
    const previous=boundsRef.current;
    if (!filterTracks || map.getZoom()<15) {
      if (previous) { boundsRef.current=null; setRailBounds(null); }
      return;
    }
    const b=map.getBounds(), west=b.getWest(),east=b.getEast(),south=b.getSouth(),north=b.getNorth();
    if (previous && west>=previous.west+.005 && east<=previous.east-.005 &&
        south>=previous.south+.005 && north<=previous.north-.005) return;
    // 지하 선로의 기울인 투영과 빠른 드래그를 위해 화면 바깥에 여유 구간을 둔다.
    const dx=Math.max(.015,(east-west)*.5),dy=Math.max(.015,(north-south)*.5);
    const next={west:west-dx,east:east+dx,south:south-dy,north:north+dy};
    boundsRef.current=next; setRailBounds(next);
  },[filterTracks]);
  useEffect(()=>{
    const map=mapRef.current?.getMap();
    if (map) syncRailBounds(map);
  },[mapRef,syncRailBounds]);
  const level=createSubwayVisualLevel(zoom);
  const [nearby,setNearby]=useState<VisibleFacilities|null>(null);
  const [facilityModule,setFacilityModule]=useState<FacilityModule>();
  useEffect(()=>{
    if(nearby && !facilityModule) void import("../features/subway/station-facilities").then(setFacilityModule);
  },[nearby,facilityModule]);
  const activeRailBounds = filterTracks ? railBounds : null;
  // deck 레이어 생성 비용이 크고, 같은 참조여야 deck이 레이어를 다시 비교하지 않는다.
  const transit=useMemo(()=>{
    if (closeup) return blank;
    if (!activeRailBounds) return createSubwayDeckLayers(paths,circles,visibility,level,focusedLineId,theme);
    const {west,east,south,north}=activeRailBounds;
    const visiblePaths=paths.filter((_,i)=>{const b=pathBounds[i];return b.east>=west && b.west<=east && b.north>=south && b.south<=north;});
    const visibleCircles=circles.filter(c=>c.longitude>=west && c.longitude<=east && c.latitude>=south && c.latitude<=north);
    return createSubwayDeckLayers(visiblePaths,visibleCircles,visibility,level,focusedLineId,theme);
  },[level,closeup,focusedLineId,activeRailBounds,theme]);
  // 같은 참조여야 deck 오버레이가 레이어를 다시 설정하지 않는다.
  const decks=useMemo(()=>[...(nearby && facilityModule ? facilityModule.platformLayers(nearby.features,theme,true,true) : blank),...transit],[nearby,facilityModule,transit,theme]);
  const selectedStation=selection?.kind==="station" ? selection.id : undefined;
  const xrayRef = useRef(xray);
  xrayRef.current = xray;
  const christmasRef = useRef(christmas);
  christmasRef.current = christmas;
  const inspectingRef = useRef(Boolean(inspection.request));
  inspectingRef.current = Boolean(inspection.request);
  useEffect(()=>{
    const map=mapRef.current?.getMap();
    if(!map || selection || travel || drone || xrayRef.current || christmasRef.current || inspectingRef.current) return;
    if(entry.camera) map.jumpTo(entry.camera);
    else {map.jumpTo({elevation:0});map.fitBounds(capitalBounds,{duration:0,padding:38,pitch:0,bearing:0});}
  },[entry,mapRef,selection,travel,drone]);
  useEffect(()=>{
    const map=mapRef.current?.getMap();
    if(!map || !christmas || entry.camera || selection || travel || drone || inspection.request) return;
    if(map.getZoom() >= 16.2) return;
    map.flyTo({ ...CHRISTMAS_TRAIN_VIEW, duration: 950, essential: true });
  },[christmas,mapRef,entry.camera,selection,travel,drone,inspection.request]);
  // 열차 레이어 effect 의존성으로 내려가 매 렌더 다시 구독하지 않게 한다.
  const handleSelectTrain = useCallback((train: InspectableTrain) => {
    onUserMove?.();
    setActiveTrain(train);
  }, [onUserMove]);
  const initialView = entry.camera
    ? {
        longitude: entry.camera.center[0],
        latitude: entry.camera.center[1],
        zoom: entry.camera.zoom,
        pitch: entry.camera.pitch,
        bearing: entry.camera.bearing,
      }
    : christmas
      ? {
          longitude: CHRISTMAS_TRAIN_VIEW.center[0],
          latitude: CHRISTMAS_TRAIN_VIEW.center[1],
          zoom: CHRISTMAS_TRAIN_VIEW.zoom,
          pitch: CHRISTMAS_TRAIN_VIEW.pitch,
          bearing: CHRISTMAS_TRAIN_VIEW.bearing,
        }
      : { ...INITIAL_VIEW_STATE, zoom: 9, pitch: 0 };
  return <MapView ref={mapRef} initialViewState={initialView} mapStyle={initialStyle}
    transformRequest={transformJayangTile} centerClampedToGround={false} maxPitch={75} maxZoom={24} style={{width:"100%",height:"100%"}}
    onMove={e=>syncRailBounds(e.target)} onResize={e=>syncRailBounds(e.target)}
    // 휠 확대의 movestart에는 originalEvent가 없어 입력 이벤트로 직접 조작을 감지한다.
    onMouseDown={onUserMove} onTouchStart={onUserMove} onWheel={onUserMove}
    onRender={loaded ? undefined : e=>{if(e.target.isStyleLoaded() && e.target.areTilesLoaded()) setLoaded(true);}}
    onLoad={e=>{syncRailBounds(e.target);if(!selection && !travel && !drone && !christmasRef.current && !inspection.request && !initialXrayStationId) {
      if (entry.camera) e.target.jumpTo(entry.camera);
      else e.target.fitBounds(capitalBounds,{duration:0,padding:38,pitch:xray?50:0});
    }}}
    onZoom={e=>{
      const z=e.viewState.zoom;
      const band=(v:number)=>[10.75,12.4,13,14.3,14.5,15.9,16.65,17].filter(t=>v>=t).length;
      if(band(z)!==band(zoom)) setZoom(z);
    }}
    onZoomEnd={e=>setZoom(e.viewState.zoom)}
    onClick={e=>{
      // 소요시간·드론 모드의 지도 클릭은 일반 역 선택에 쓰지 않는다.
      if(travel || drone || e.defaultPrevented) return;
      const map=e.target;
      const ids=["station-map-exit-labels","focused-line-selected-station","focused-line-stop-label",INTERCHANGE_STOP,"focused-line-stop",REGIONAL_LABEL,SUBWAY_STATION_LABEL_LAYER_ID,REGIONAL_STOP,"station-map-solids","atlas-rail-selected-stop","atlas-rail-stop","atlas-rail-path"].filter(id=>map.getLayer(id));
      const hits=ids.length ? map.queryRenderedFeatures(e.point,{layers:ids}) : [];
      for(const id of ids) {
        const hit=hits.find(f=>f.layer.id===id);
        if(!hit) continue;
        const key=id===INTERCHANGE_STOP
          ? (interchangeStationForComplex(String(hit.properties.id), focusedLineId) ?? hit.properties.stationId)
          : (hit.properties.station ?? hit.properties.id);
        if(!key) continue;
        const kind=id.startsWith("atlas-rail")?"rail":"station";
        // 같은 지점의 열차 선택이 먼저 이벤트를 소비할 수 있게 한다.
        queueMicrotask(() => { if (!e.defaultPrevented) { setActiveTrain(null); select({kind,id:String(key)},id==="station-map-solids"); } });
        return;
      }
      const routeLayers=["active-train-remaining","active-train-stops"].filter(id=>map.getLayer(id));
      const hitActiveRoute=routeLayers.length > 0 && map.queryRenderedFeatures(e.point,{layers:routeLayers}).length > 0;
      if (!hitActiveRoute) {
        queueMicrotask(() => { if (!e.defaultPrevented) setActiveTrain(null); });
      }
    }}>
    <CinematicSources.Provider value={sources}>
    <MapThemeColors theme={theme} lighting={lighting}/>
    {christmas && (
      <Suspense fallback={null}>
        <ChristmasSnowGround theme={theme} forcedProgress={forcedSnow} onProgress={setSnowProgress}/>
        <ChristmasTreeLayer snowProgress={snowProgress}/>
        <ChristmasCinemaReel
          hidden={Boolean(selection) || travel || Boolean(drone) || Boolean(inspection.request) || closeup}
          onForceSnow={setForcedSnow}
        />
      </Suspense>
    )}
    <MapSky theme={theme}/>
    {!travel && (plans || selection?.kind==="rail") && <Suspense fallback={null}><Plans dark={theme==="dark"} railId={selection?.kind==="rail"?selection.id:""} routeFocused={Boolean(selectedLine)}/></Suspense>}
    <CapitalRailLayers theme={theme} routes={!closeup} stations={!closeup} focusedLineId={focusedLineId}/>
    <SeoulSubwayLayers stations={stations} theme={theme} showRouteLabels={false} focusedLineId={focusedLineId}/>
    {selectedLine && !closeup && <Suspense fallback={null}><FocusedLineStops line={selectedLine} stationId={selectedStation} theme={theme}/></Suspense>}
    <InterchangeStationLayers theme={theme} visible={!closeup} focusedLineId={focusedLineId}/>
    <TunnelPortalLayers theme={theme} visible={!closeup} focusedLineId={focusedLineId}/>
    <DeckRouteOverlay layers={decks}/>
    {zoom>=14.3 && <Suspense fallback={null}><Volumes theme={theme} selected={selectedStation} reference={reference} closeup={closeup} onFacilities={setNearby} onPhase={setPhase}/></Suspense>}
    {vehicles && !travel && !inspection.request && <Suspense fallback={null}><BusVehicles theme={theme}/></Suspense>}
    {showTrains && loaded && !inspection.request && zoom < 13 && <Suspense fallback={null}><RegionalTrains lines={trainLines} theme={theme} interactive={!travel && !drone} selectedTrain={effectiveActiveTrain} onSelectTrain={handleSelectTrain}/></Suspense>}
    {reference!=="boarding" && (inspection.request || xray || (showTrains && zoom>=13 && trainLines.length>0)) && <Suspense fallback={null}>
      <MapTrains zoom={zoom} lines={trainLines} showTrains={showTrains} inspection={inspection} inspect={inspect} interactive={!travel && !drone} stationId={selectedStation} theme={theme} xray={xray} closeXray={closeXray} initialXrayStationId={initialXrayStationId} focusedLineId={focusedLineId} christmas={christmas} onSelectTrain={travel || drone ? undefined : handleSelectTrain}/>
    </Suspense>}
    {effectiveActiveTrain && (
      <ActiveTrainRoute
        train={effectiveActiveTrain}
        theme={theme}
        onClose={() => setActiveTrain(null)}
        onInspectXray={train => { setActiveTrain(null); inspect({ train }); }}
      />
    )}
    <MapCameraControl
      hidden={Boolean(drone) || Boolean(inspection.request) || closeup || Boolean(effectiveActiveTrain)}
      locateHidden={travel}
      onCameraChange={onUserMove}
    />
    <UserLocationControl
      theme={theme}
      hidden={travel || Boolean(drone) || Boolean(inspection.request) || closeup || Boolean(effectiveActiveTrain)}
      onLocate={onUserMove}
      onSelectStation={id => { setActiveTrain(null); select({ kind: "station", id }); }}
    />
    {selection && <Suspense fallback={null}><Focus selection={selection} reference={reference} closeup={closeup} phase={phase} restore={entry.camera}
      change={changeReference} inspect={inspect} onSelect={select} onClose={()=>select(null)}/></Suspense>}
    {travel && (
      <Suspense fallback={<TravelLoadingShell onClose={closeTravel} />}>
        <TravelRoute theme={theme} settingsOpen={menuOpen} onClose={closeTravel}/>
      </Suspense>
    )}
    {drone && closeDrone && <Suspense fallback={null}><DroneMode theme={theme} onClose={closeDrone}/></Suspense>}
    {!selection && !travel && !drone && !xray && !inspection.request && zoom>=13.4 && (
      <small className="station-map-key" aria-label="지상과 지하 선로 구분 범례">
        <span className="station-key-item"><i className="station-key-solid" aria-hidden="true" />지상</span>
        <span className="station-key-item"><i className="station-key-dash" aria-hidden="true" />지하</span>
        <span className="station-key-item"><i className="station-key-portal" aria-hidden="true" />터널 입구</span>
        {zoom >= 14.3 && <span className="station-key-extra">· 역사 입체</span>}
      </small>
    )}
    {lighting && sources && zoom >= 15.9 && <Suspense fallback={null}><CinematicLayer time={lighting} sources={sources}/></Suspense>}
    {debugPerf && <Suspense fallback={null}><PerfOverlay /></Suspense>}
    </CinematicSources.Provider>
  </MapView>;
}

function MapThemeColors({ theme, lighting }: { theme: MapTheme; lighting?: LightingTime }) {
  const { current: mapReference } = useMap();
  useEffect(() => {
    const map = mapReference?.getMap();
    if (!map) return;
    let savedStyle: typeof map.style | undefined;
    let restore: (() => void) | undefined;
    const apply = () => {
      if (!map.style?.getLayer("background")) return;
      for (const { layerId, property, value } of getSeoulTransitColors(theme)) {
        const profile = lighting && lightingProfiles[lighting];
        const color = lighting === "night" && layerId === "building" ? nightBuildingColor :
          profile && layerId === "background" ? profile.pavement :
          profile && layerId.startsWith("building") ? profile.building : value;
        if (map.getLayer(layerId) && map.getPaintProperty(layerId, property) !== color) map.setPaintProperty(layerId, property, color);
      }
      const { light, sky } = lighting ? mapAtmosphere(lighting) : getDefaultMapAtmosphere(theme);
      if (savedStyle !== map.style) {
        savedStyle = map.style;
        const oldLight = map.getLight(), oldSky = map.getSky();
        restore = () => {
          if (savedStyle !== map.style || !map.style?.getLayer("background")) return;
          map.setLight({anchor:"viewport",position:[1.15,210,30],color:"#ffffff",intensity:0.5,...oldLight});
          map.style.setSky(oldSky);
        };
      }
      map.setLight(light);
      map.setSky(sky);
    };
    apply();
    map.on("style.load", apply);
    return () => {
      map.off("style.load", apply);
      restore?.();
    };
  }, [mapReference, theme, lighting]);
  return null;
}

interface DeckRouteOverlayProps {
  layers: LayersList;
}

function DeckRouteOverlay({ layers }: DeckRouteOverlayProps) {
  const { current: mapReference } = useMap();
  const overlay = useControl(
    // 공유 캔버스의 커서는 MapLibre의 드래그 상태와 지도의 선택 상태가 CSS로 결정한다.
    ({ map }) => new MapboxOverlay({
      interleaved: true,
      // @ts-expect-error deck.gl 9.3.5의 MapboxOverlayProps는 지원하는 사용자 뷰를 null로 선언한다.
      views: createSubwayDeckView(map),
      layers: [],
      getCursor: () => "",
    }),
  );
  // 재마운트 시 역 라벨이 준비되기 전 이전 레이어가 붙는 것을 막는다.
  useEffect(() => () => overlay.setProps({ layers: [] }), [overlay]);

  useEffect(() => {
    const map = mapReference?.getMap();

    if (map === undefined) {
      return;
    }

    let applied = false;
    const updateRouteLayers = () => {
      if (!map.getLayer(SUBWAY_STATION_LABEL_LAYER_ID)) return;
      if (!applied) {
        applied = true;
        overlay.setProps({ layers });
      }
      orderStationLabels(map);
    };

    updateRouteLayers();
    map.on("styledata", updateRouteLayers);
    map.on("idle", updateRouteLayers);

    return () => {
      map.off("styledata", updateRouteLayers);
      map.off("idle", updateRouteLayers);
    };
  }, [layers, mapReference, overlay]);

  return null;
}

function TravelLoadingShell({ onClose }: { onClose: () => void }) {
  return (
    <section className="travel-panel-shell" role="status" aria-label="소요시간 예측 불러오는 중">
      <header className="travel-panel-shell-header">
        <h2>소요시간 예측</h2>
        <button type="button" className="travel-panel-shell-close" aria-label="소요시간 모드 닫기" onClick={onClose}>×</button>
      </header>
      <p className="travel-panel-shell-body">소요시간 계산 준비 중…</p>
    </section>
  );
}
