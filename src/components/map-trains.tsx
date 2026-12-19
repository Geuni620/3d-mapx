import { lazy, Suspense, useCallback, useState } from "react";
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
const EMPTY_LINES: readonly SubwayLineNumber[] = [];
export default function MapTrains({
  zoom,
  lines,
  showTrains = true,
  inspection,
  inspect,
  stationId,
  theme,
  interactive = true,
  onSelectTrain,
  xray = false,
  closeXray,
  initialXrayStationId,
  focusedLineId,
  christmas = false,
}:{
  interactive?:boolean;showTrains?:boolean;zoom:number;lines:readonly SubwayLineNumber[];theme:MapTheme;stationId?:string;
  inspection:{request:InspectionRequest|"url"|null;key:number};inspect:(request:InspectionRequest|null)=>void;
  onSelectTrain?:(train:InspectableTrain)=>void;xray?:boolean;closeXray?:()=>void;initialXrayStationId?:string;focusedLineId?:string;christmas?:boolean;
}) {
  // 열차 시계는 지도 전체가 공유한다(자동 테마가 같은 재생 시각을 따른다).
  const [trains]=useState<RenderedTrains>(()=>new Set());
  // 하위 열차 호버·오버레이가 매 렌더 다시 바인딩되지 않게 콜백 참조를 유지한다.
  const choose = useCallback((train: InspectableTrain) => {
    if (onSelectTrain) onSelectTrain(train);
    else inspect({train});
  }, [inspect, onSelectTrain]);
  const showLine2 = showTrains && lines.includes(2);
  const fleetLines = showTrains ? lines : EMPTY_LINES;
  const focusedLine = focusedLineId && /^[1-8]$/.test(focusedLineId) ? Number(focusedLineId) as SubwayLineNumber : undefined;
  return <Line2RealtimeProvider enabled={showLine2} showStatus={false}>
    {(zoom >= 13 || Boolean(inspection.request) || xray) && (
      <SubwayFleetOverview
        interactive={interactive && showTrains}
        inspectTrain={interactive && showTrains ? choose : undefined}
        selectedTrip={null}
        onSelectTrip={noop}
        selectedLines={fleetLines}
        onLine2Focus={noop}
        renderedTrains={trains}
        christmas={christmas}
        showOverview={showTrains && zoom >= 13 && zoom < DETAIL_START}
      />
    )}
    {zoom >= 13 && showLine2 && <Line2Service zoom={zoom} requestedTrain={null} renderedTrains={trains} boardOpen={false}
      onInspect={noop} initialTrainView="keep" selectedId={null} select={noop} controlsHost={null} mapOnly/>}
    {xray && !inspection.request && (
      <Suspense fallback={null}>
        <Overview theme={theme} focusedLine={focusedLine} initialStationId={initialXrayStationId} close={closeXray ?? noop} />
      </Suspense>
    )}
    {inspection.request && (
      <Suspense fallback={null}>
        <Inspection key={inspection.key} request={inspection.request} theme={theme} stationId={stationId} close={() => inspect(null)} />
      </Suspense>
    )}
  </Line2RealtimeProvider>;
}
