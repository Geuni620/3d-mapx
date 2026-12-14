import { lazy, Suspense, useCallback, useRef,useState } from "react";
import type { CinemaTrainInput } from "../features/cinema/cinema-tour";
import { Line2RealtimeProvider } from "../features/subway/line-2-realtime-provider";
import { DETAIL_START } from "../features/subway/line-2-main-simulation";
import type { SubwayLineNumber } from "../features/subway/subway-constants";
import type { RenderedTrains } from "../features/subway/subway-train-custom-layer";
import { Line2Service } from "./line-2-service";
import SubwayFleetOverview from "./subway-fleet-overview";

import type { MapTheme } from "../app/seoul-daylight";
import type { InspectableTrain, InspectionRequest } from "../features/subway/xray/xray-state";
const Overview = lazy(() => import("../features/subway/xray/xray-overview"));
const Inspection = lazy(() => import("../features/subway/xray/xray-inspection"));
const noop=()=>{};
export default function MapTrains({zoom,lines,inspection,inspect,stationId,theme,interactive=true,onSelectTrain}:{
  interactive?:boolean;zoom:number;lines:readonly SubwayLineNumber[];theme:MapTheme;stationId?:string;
  inspection:{request:InspectionRequest|"url"|null;key:number};inspect:(request:InspectionRequest|null)=>void;
  onSelectTrain?:(train:InspectableTrain)=>void;
}) {
  // 열차 시계는 지도 전체가 공유한다(자동 테마가 같은 재생 시각을 따른다).
  const handlers=useRef<CinemaTrainInput>({});
  const [trains]=useState<RenderedTrains>(()=>new Set());
  const choose = useCallback((train: InspectableTrain) => {
    if (onSelectTrain) onSelectTrain(train);
    else inspect({train});
  }, [inspect, onSelectTrain]);
  const overview = inspection.request && inspection.request !== "url" && "mode" in inspection.request && inspection.request.mode === "overview";
  const showLine2=lines.includes(2);
  return <Line2RealtimeProvider enabled={showLine2} showStatus={false}>
    {(zoom >= 13 || inspection.request) && <SubwayFleetOverview interactive={interactive && !overview} inspectTrain={interactive ? choose : undefined} selectedTrip={null} onSelectTrip={noop} cinemaInput={handlers} selectedLines={lines}
      onLine2Focus={noop} pulse={false} renderedTrains={trains} showOverview={!overview && zoom < DETAIL_START}/>}
    {zoom >= 13 && showLine2 && <Line2Service zoom={zoom} requestedTrain={null} pulse={false} renderedTrains={trains} boardOpen={false}
      onInspect={noop} initialTrainView="keep" selectedId={null} select={noop} controlsHost={null} mapOnly/>}
    {overview && <Suspense fallback={null}><Overview stationId={stationId} theme={theme} choose={id=>inspect({mode:"overview",stationId:id})} close={()=>inspect(null)}/></Suspense>}
    {!overview && inspection.request && <Suspense fallback={null}><Inspection key={inspection.key} request={inspection.request}
      theme={theme} stationId={stationId} close={()=>inspect(null)} /></Suspense>}
  </Line2RealtimeProvider>;
}
