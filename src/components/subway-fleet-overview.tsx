import { useLine2Fleet } from "../features/subway/line-2-fleet-context";
import type { RefObject } from "react";
import type { CinemaTrainInput } from "../features/cinema/cinema-tour";
import { useTrainClockStore } from "../features/night-pulse/train-clock";
import { useContext, useEffect, useRef } from "react";
import { CinematicSources } from "../features/cinematic/model-sources";
import { useMap } from "react-map-gl/maplibre";
import { SUBWAY_LINE_COLORS, type SubwayLineNumber } from "../features/subway/subway-constants";
import {
  type TimetableTrip,
  getActiveSubwayTrips,
  getSubwayServiceSecond,
  sampleSubwayTrip,
} from "../features/subway/subway-timetable";
import { DETAIL_START, PULSE_DETAIL_START, detailBlend } from "../features/subway/line-2-main-simulation";
import { SUBWAY_STATION_LABEL_LAYER_ID, SUBWAY_TRAIN_LAYER_ID } from "../features/subway/subway-layer-ids";
import { createSubwayTrainCustomLayer, type RenderedTrains } from "../features/subway/subway-train-custom-layer";
import { createSubwayRollingStock } from "../features/subway/subway-rolling-stock";
import { drawOverviewTrainIcon, sampleOverviewTrainIcon, type Viewport } from "../features/subway/subway-overview-icon";
import { createSubwayScreenProjector } from "../features/subway/subway-screen-projection";
import { startSubwayOverlayFrames } from "../features/subway/subway-overlay-frames";
import { SubwayTrainHover } from "./subway-train-hover";

export default function SubwayFleetOverview({ selectedTrip, onSelectTrip, cinemaInput, selectedLines, onLine2Focus, pulse, renderedTrains, showOverview = true, interactive = true, inspectTrain }: {
  interactive?: boolean;
  inspectTrain?: (train: import("../features/subway/xray/xray-state").InspectableTrain) => void;
  selectedTrip: TimetableTrip | null;
  onSelectTrip: (trip: TimetableTrip | null) => void;
  cinemaInput: RefObject<CinemaTrainInput>;
  selectedLines: readonly SubwayLineNumber[];
  onLine2Focus: (train: { id: string | null; clearStation?: boolean }) => void;
  pulse: boolean;
  renderedTrains: RenderedTrains;
  showOverview?: boolean;
}) {
  const getLine2Fleet = useLine2Fleet();
  const clock = useTrainClockStore();
  const sources = useContext(CinematicSources);
  const now = clock.now;
  const { current: mapRef } = useMap();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lines = useRef(selectedLines);
  const ready = useRef(new Set<SubwayLineNumber>());

  useEffect(() => {
    lines.current = selectedLines;
    mapRef?.getMap().triggerRepaint();
  }, [selectedLines, mapRef]);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;
    const attach = () => {
      if (map.getZoom() < (pulse ? PULSE_DETAIL_START : DETAIL_START) || map.getLayer(SUBWAY_TRAIN_LAYER_ID) ||
          !map.getLayer(SUBWAY_STATION_LABEL_LAYER_ID)) return;
      try {
        // 기본 건물 다음에 설치한다. 나중에 붙는 불투명 역사·지붕도 같은 깊이 버퍼를 쓴다.
        map.addLayer(createSubwayTrainCustomLayer({
          clock, pulse, renderedTrains, sources,
          getLine2: (frameTime) => {
            if (!lines.current.includes(2)) return null;
            return { trains: getLine2Fleet(frameTime), timestamp: frameTime };
          },
          createContent: (scene, instance) =>
            createSubwayRollingStock(scene, instance, () => lines.current, ready.current, renderedTrains, !pulse),
        }), SUBWAY_STATION_LABEL_LAYER_ID);
      } catch (error) {
        console.error("Three.js 열차 레이어를 초기화하지 못했습니다.", error);
      }
    };
    map.on("render", attach);
    map.on("zoom", attach);
    map.on("styledata", attach);
    attach();
    return () => {
      map.off("render", attach);
      map.off("zoom", attach);
      map.off("styledata", attach);
      if (map.getLayer(SUBWAY_TRAIN_LAYER_ID)) map.removeLayer(SUBWAY_TRAIN_LAYER_ID);
    };
  }, [mapRef, clock, pulse, renderedTrains, getLine2Fleet, sources]);

  useEffect(() => {
    const map = mapRef?.getMap();
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (pulse || !showOverview || !map || !canvas || !context) return;

    let viewport: Viewport = { width: 0, height: 0 };
    const project = createSubwayScreenProjector(map);
    let lastSecond = -1;
    let lastLines: readonly SubwayLineNumber[] = [];
    let trips: ReturnType<typeof getActiveSubwayTrips> = [];
    const resize = () => {
      viewport = { width: map.getCanvas().clientWidth, height: map.getCanvas().clientHeight };
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(viewport.width * ratio);
      canvas.height = Math.round(viewport.height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const draw = () => {
      const timestamp = now();
      const second = Math.floor(timestamp / 1000);
      if (second !== lastSecond || lastLines !== lines.current) {
        lastSecond = second;
        lastLines = lines.current;
        trips = getActiveSubwayTrips(timestamp, lastLines);
        const counts = new Map<number, number>();
        for (const [line] of trips) counts.set(line, (counts.get(line) ?? 0) + 1);
        canvas.dataset.activeTrains = JSON.stringify(Object.fromEntries(counts));
        canvas.dataset.rollingStock = [...ready.current].sort().join(",");
      }
      context.clearRect(0, 0, viewport.width, viewport.height);
      const seconds = getSubwayServiceSecond(timestamp);
      const zoom = map.getZoom();
      const detail = detailBlend(zoom);
      for (const trip of trips) {
        const pose = sampleSubwayTrip(trip, seconds);
        if (!pose) continue;
        const alpha = renderedTrains.has(trip) ? 1 - detail : 1;
        if (alpha <= 0) continue;
        const icon = sampleOverviewTrainIcon(
          pose.sampler, pose.frontDistanceMeters, pose.carCount, project, viewport, zoom, pose.front,
        );
        if (icon) drawOverviewTrainIcon(context, icon, {
          color: SUBWAY_LINE_COLORS[pose.line], dwelling: pose.dwelling, opacity: alpha,
        });
      }
    };
    resize();
    map.on("resize", resize);
    const stopFrames = startSubwayOverlayFrames(map, draw);
    return () => {
      stopFrames();
      map.off("resize", resize);
    };
  }, [mapRef, now, pulse, renderedTrains, showOverview]);

  return <>
    {!pulse && showOverview && <canvas ref={canvasRef} role="img" aria-label="시간표 기준 열차 위치"
      className="pointer-events-none absolute inset-0 z-2 h-full w-full" />}
    {interactive && <SubwayTrainHover inspectTrain={inspectTrain} selectedTrip={selectedTrip} onSelectTrip={onSelectTrip} pulse={pulse} cinemaInput={cinemaInput} selectedLines={selectedLines} onLine2Focus={onLine2Focus} />}
  </>;
}
