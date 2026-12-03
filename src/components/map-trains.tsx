import { useEffect,useRef,useState } from "react";
import type { CinemaTrainInput } from "../features/cinema/cinema-tour";
import { createTrainClock,TrainClock } from "../features/night-pulse/train-clock";
import { Line2RealtimeProvider } from "../features/subway/line-2-realtime-provider";
import { DETAIL_START } from "../features/subway/line-2-main-simulation";
import type { SubwayLineNumber } from "../features/subway/subway-constants";
import type { RenderedTrains } from "../features/subway/subway-train-custom-layer";
import { Line2Service } from "./line-2-service";
import SubwayFleetOverview from "./subway-fleet-overview";

const noop=()=>{};
export default function MapTrains({zoom,lines}:{zoom:number;lines:readonly SubwayLineNumber[]}) {
  const [clock]=useState(()=>createTrainClock());
  const handlers=useRef<CinemaTrainInput>({});
  const [trains]=useState<RenderedTrains>(()=>new Set());
  useEffect(()=>clock.start(),[clock]);
  const showLine2=lines.includes(2);
  return <TrainClock.Provider value={clock}><Line2RealtimeProvider enabled={showLine2} showStatus={false}>
    <SubwayFleetOverview selectedTrip={null} onSelectTrip={noop} cinemaInput={handlers} selectedLines={lines}
      onLine2Focus={noop} pulse={false} renderedTrains={trains} showOverview={zoom < DETAIL_START}/>
    {showLine2 && <Line2Service zoom={zoom} requestedTrain={null} pulse={false} renderedTrains={trains} boardOpen={false}
      onInspect={noop} initialTrainView="keep" selectedId={null} select={noop} controlsHost={null} mapOnly/>}
  </Line2RealtimeProvider></TrainClock.Provider>;
}
