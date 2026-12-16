import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import type { ExpressionSpecification } from "maplibre-gl";
import { BUILDING_LAYER_ID } from "../app/map-style";
import type { MapTheme } from "../app/seoul-daylight";
import { useTrainClockStore } from "../app/train-clock";
import { getCapitalLineColor } from "../features/subway/capital-line-colors";
import {
  buildProgressGradient,
  buildStaticActiveTrainPath,
  fitActiveTrainBounds,
  formatMinutesUntil,
  hexToRgba,
  resolveActiveTrainStops,
} from "../features/subway/train-active-route";
import type { InspectableTrain } from "../features/subway/xray/xray-state";

const LINE_CAP = { "line-cap": "round", "line-join": "round" } as const;

export function ActiveTrainRoute({
  train,
  theme,
  onClose,
  onInspectXray,
}: {
  train: InspectableTrain;
  theme: MapTheme;
  onClose: () => void;
  onInspectXray: (train: InspectableTrain) => void;
}) {
  const { current: mapRef } = useMap();
  const clock = useTrainClockStore();
  const progressBarRef = useRef<HTMLSpanElement>(null);
  const lastProgressRef = useRef(0);

  // 카드 텍스트(다음역·남은 역 수)만 1초 단위로 갱신해 불필요한 125ms React 리렌더를 막는다.
  const [bucketTime, setBucketTime] = useState(() => Math.floor(clock.now() / 1000) * 1000);
  useEffect(() => {
    return clock.subscribe(() => {
      const next = Math.floor(clock.now() / 1000) * 1000;
      setBucketTime(prev => (prev === next ? prev : next));
    });
  }, [clock]);

  // 전체 경로 GeoJSON은 열차 선택 시 딱 1회만 생성해 MapLibre에 올린다(lineMetrics: true).
  const staticPath = useMemo(() => buildStaticActiveTrainPath(train, clock.now()), [train, clock]);

  // 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const pathGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.LineString> | null>(() => {
    if (!staticPath || staticPath.fullCoordinates.length < 2) return null;
    return {
      type: "FeatureCollection",
      features: [{
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: staticPath.fullCoordinates },
      }],
    };
  }, [staticPath]);

  // 정차역 계산을 열차·시각 버킷이 바뀔 때만 다시 한다.
  const stops = useMemo(
    () => (staticPath ? resolveActiveTrainStops(staticPath, train, bucketTime) : []),
    [staticPath, train, bucketTime],
  );

  // 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const stopsGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(() => ({
    type: "FeatureCollection",
    features: stops.map(stop => ({
      type: "Feature",
      properties: { name: stop.name, status: stop.status },
      geometry: { type: "Point", coordinates: stop.coordinate },
    })),
  }), [stops]);

  const dark = theme === "dark";
  const lineColor = staticPath ? getCapitalLineColor(staticPath.line, theme) : "#00A84D";

  // React 리렌더 시 react-map-gl이 60fps line-gradient를 덮어쓰지 않도록 초기 페인트 객체 참조를 고정한다.
  const initialPaint = useMemo(() => {
    const startProgress = staticPath?.sampleProgress(clock.now())?.progress ?? 0.01;
    const passedLine = hexToRgba(lineColor, dark ? 0.24 : 0.28);
    const activeLine = hexToRgba(lineColor, 1);
    const activeGlow = hexToRgba(lineColor, dark ? 0.26 : 0.2);
    const activeCasing = dark ? "rgba(12, 23, 19, 0.94)" : "rgba(255, 255, 255, 0.96)";
    const transparent = "rgba(0, 0, 0, 0)";
    return {
      glow: {
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 9, 13, 13, 16, 16] as ExpressionSpecification,
        "line-gradient": buildProgressGradient(startProgress, transparent, activeGlow) as unknown as ExpressionSpecification,
      },
      casing: {
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 5.8, 13, 8.2, 16, 9.6] as ExpressionSpecification,
        "line-gradient": buildProgressGradient(startProgress, transparent, activeCasing) as unknown as ExpressionSpecification,
      },
      remaining: {
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 3.6, 13, 5.2, 16, 6.2] as ExpressionSpecification,
        "line-gradient": buildProgressGradient(startProgress, passedLine, activeLine) as unknown as ExpressionSpecification,
      },
    };
  }, [staticPath, clock, lineColor, dark]);

  // 매 프레임(60fps) GPU line-gradient 유니폼만 갱신해 1초 단위 끊김 없이 열차와 정확히 동기화한다.
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !staticPath) return;

    const passedLine = hexToRgba(lineColor, dark ? 0.24 : 0.28);
    const activeLine = hexToRgba(lineColor, 1);
    const activeGlow = hexToRgba(lineColor, dark ? 0.26 : 0.2);
    const activeCasing = dark ? "rgba(12, 23, 19, 0.94)" : "rgba(255, 255, 255, 0.96)";
    const transparent = "rgba(0, 0, 0, 0)";
    let raf = 0;
    let lastApplied = -1;

    const updateFrame = () => {
      const sample = staticPath.sampleProgress(clock.now());
      if (sample) {
        lastProgressRef.current = sample.progress;
        if (Math.abs(sample.progress - lastApplied) > 1e-6) {
          lastApplied = sample.progress;
          if (map.getLayer("active-train-remaining")) {
            map.setPaintProperty(
              "active-train-remaining",
              "line-gradient",
              buildProgressGradient(sample.progress, passedLine, activeLine) as unknown as ExpressionSpecification,
            );
          }
          if (map.getLayer("active-train-casing")) {
            map.setPaintProperty(
              "active-train-casing",
              "line-gradient",
              buildProgressGradient(sample.progress, transparent, activeCasing) as unknown as ExpressionSpecification,
            );
          }
          if (map.getLayer("active-train-glow")) {
            map.setPaintProperty(
              "active-train-glow",
              "line-gradient",
              buildProgressGradient(sample.progress, transparent, activeGlow) as unknown as ExpressionSpecification,
            );
          }
          if (progressBarRef.current) {
            progressBarRef.current.style.width = `${(sample.progress * 100).toFixed(2)}%`;
          }
        }
      }
      raf = requestAnimationFrame(updateFrame);
    };

    const onStyleData = () => { lastApplied = -1; };
    map.on("styledata", onStyleData);
    raf = requestAnimationFrame(updateFrame);
    return () => {
      cancelAnimationFrame(raf);
      map.off("styledata", onStyleData);
    };
  }, [mapRef, staticPath, clock, lineColor, dark]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (!staticPath || !pathGeoJson) return null;

  const map = mapRef?.getMap();
  const initialSample = staticPath.sampleProgress(bucketTime);
  const before = map?.getLayer(BUILDING_LAYER_ID) ? BUILDING_LAYER_ID : undefined;

  const nextStop = stops.find(s => s.status === "next") ?? stops.find(s => s.status === "destination");
  const remainingStopCount = stops.filter(s => s.status !== "passed").length;
  const nextEta = formatMinutesUntil(nextStop?.arrivalMs ?? nextStop?.departureMs, bucketTime);
  const initialPercent = Math.max(2, Math.min(100, (initialSample?.progress ?? 0) * 100));
  const isUnderground = initialSample?.positionLabel === "지하";
  const cleanTitle = staticPath.serviceLabel
    ? staticPath.headsign.replace(` · ${staticPath.serviceLabel}`, "")
    : staticPath.headsign;
  const chipText = [staticPath.serviceLabel, initialSample?.positionLabel].filter(Boolean).join(" · ");

  return (
    <>
      <Source id="active-train-path-source" type="geojson" lineMetrics data={pathGeoJson}>
        <Layer id="active-train-glow" type="line" beforeId={before} layout={LINE_CAP} paint={initialPaint.glow} />
        <Layer id="active-train-casing" type="line" beforeId={before} layout={LINE_CAP} paint={initialPaint.casing} />
        <Layer id="active-train-remaining" type="line" beforeId={before} layout={LINE_CAP} paint={initialPaint.remaining} />
      </Source>

      <Source id="active-train-stops-source" type="geojson" data={stopsGeoJson}>
        <Layer
          id="active-train-stops"
          type="circle"
          beforeId={before}
          paint={{
            "circle-radius": [
              "match", ["get", "status"],
              "destination", 6.2,
              "next", 5.2,
              "upcoming", 3.4,
              2.1,
            ],
            "circle-color": [
              "match", ["get", "status"],
              "destination", lineColor,
              dark ? "#101b16" : "#ffffff",
            ],
            "circle-stroke-width": [
              "match", ["get", "status"],
              "destination", 2.2,
              "next", 2.4,
              "upcoming", 1.7,
              1,
            ],
            "circle-stroke-color": [
              "match", ["get", "status"],
              "destination", "#ffffff",
              lineColor,
            ],
            "circle-opacity": [
              "match", ["get", "status"],
              "passed", 0.3,
              1,
            ],
            "circle-stroke-opacity": [
              "match", ["get", "status"],
              "passed", 0.35,
              1,
            ],
          }}
        />
        {/* 기본 역명이 나타나기 전(줌 12.5 미만)에만 다음역·종착역 라벨을 띄워 기존 역명과 겹치지 않게 한다. */}
        <Layer
          id="active-train-stop-labels"
          type="symbol"
          maxzoom={12.5}
          filter={["in", ["get", "status"], ["literal", ["next", "destination"]]]}
          layout={{
            "text-field": [
              "case",
              ["==", ["get", "status"], "destination"],
              ["concat", "종착 · ", ["get", "name"]],
              ["concat", "다음 · ", ["get", "name"]],
            ],
            "text-font": ["Noto Sans Regular"],
            "text-size": 12,
            "text-radial-offset": 1.1,
            "text-variable-anchor": ["bottom", "top", "left", "right"],
            "text-padding": 4,
          }}
          paint={{
            "text-color": dark ? "#f2fbf6" : "#12261d",
            "text-halo-color": dark ? "#0c1713" : "#fffdf7",
            "text-halo-width": 2,
          }}
        />
      </Source>

      <aside
        className="active-train-card"
        aria-label={`${staticPath.line}호선 열차 경로 안내`}
        aria-live="polite"
        style={{ "--active-train-color": lineColor } as CSSProperties}
      >
        <header className="active-train-header">
          <span className="active-train-badge">{staticPath.line}</span>
          <div className="active-train-title">
            <div className="active-train-title-row">
              <strong>{cleanTitle}</strong>
              {chipText && <span className="active-train-chip">{chipText}</span>}
            </div>
            <small>
              {[
                nextStop ? `다음역 ${nextStop.name}${nextEta ? ` (${nextEta})` : ""}` : `${staticPath.destination} 방면`,
                `${remainingStopCount}개역 남음`,
              ].join(" · ")}
            </small>
          </div>
          <button type="button" className="active-train-close" aria-label="열차 경로 안내 닫기" onClick={onClose}>×</button>
        </header>

        <div className="active-train-progress" aria-hidden="true">
          <span ref={progressBarRef} style={{ width: `${initialPercent.toFixed(2)}%` }} />
        </div>
        <div className="active-train-endpoints">
          <span>{staticPath.origin}</span>
          <b>{staticPath.destination} 도착</b>
        </div>

        <div className="active-train-actions">
          <button type="button" className="active-train-primary" onClick={() => onInspectXray(train)}>
            {isUnderground ? "지하 X-ray 따라가기" : "열차 따라가기"}
          </button>
          <button
            type="button"
            className="active-train-secondary"
            onClick={() => { if (map) fitActiveTrainBounds(map, staticPath, lastProgressRef.current); }}
          >
            남은 경로 보기
          </button>
        </div>
      </aside>
    </>
  );
}
