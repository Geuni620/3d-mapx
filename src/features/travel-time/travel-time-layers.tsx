import { useMemo } from "react";
import { Layer, Marker, Source } from "react-map-gl/maplibre";
import type { MapTheme } from "../../app/seoul-daylight";
import { BUILDING_LAYER_ID } from "../../app/map-style";
import type { Coordinate, FutureLine } from "./travel-time-data";
import { endpointCoordinate } from "./travel-time-format";
import type { TravelNetwork } from "./travel-network";
import type { TravelEndpoint, TravelRoute } from "./travel-route";
import type { BusStop } from "./travel-access";
import { resolvedParts, type JourneyPart } from "./journey-paths";
import type { StreetPaths } from "./street-data";
import { JourneyTrace } from "./journey-trace";
import { busColor } from "./bus-ride-display";
import { ACCESS_COLORS } from "./travel-mode-display";
import { TravelModeIcon } from "./travel-mode-icon";
import { describeOpening, isLineOpen, type TravelYear } from "./travel-years";

import { openingLines, type Reveal } from "./year-timeline";
import { BackgroundOpeningPulse, OpeningLines } from "./opening-lines";


function lineFeatures(lines: FutureLine[], year: TravelYear, showReference: boolean, opening: FutureLine[]) {
  return {
    type: "FeatureCollection" as const,
    features: lines
      .filter(line => line.included || showReference)
      .flatMap(line => line.geometry.map(coordinates => ({
        type: "Feature" as const,
        properties: {
          id: line.id,
          color: line.color,
          state: !line.included ? "reference" : opening.includes(line) ? "opening" : isLineOpen(line, year) ? "open" : "planned",
        },
        geometry: { type: "LineString" as const, coordinates },
      }))),
  };
}

function stationFeatures(lines: FutureLine[], year: TravelYear, showReference: boolean, stops?: Set<string>) {
  const seen = new Set<string>();
  return {
    type: "FeatureCollection" as const,
    features: lines
      .filter(line => line.included || showReference)
      .flatMap(line => line.stations
        .filter(station => station.coordinate && (!stops || stops.has(station.id)))
        .filter(station => {
          const key = `${station.name}:${station.coordinate!.join()}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map(station => ({
          type: "Feature" as const,
          properties: {
            name: station.name,
            color: line.color,
            opening: line.included ? describeOpening(line).label : `${line.stage} 단계`,
            state: !line.included ? "reference" : isLineOpen(line, year) ? "open" : "planned",
          },
          geometry: { type: "Point" as const, coordinates: station.coordinate! },
        }))),
  };
}



function busStopFeatures(route: TravelRoute | null, theme: MapTheme) {
  const stops = new Map<string, { stop: BusStop; role: string; color: string }>();
  for (const leg of route?.legs ?? []) {
    if (leg.kind !== "access" || leg.mode !== "bus") continue;
    for (const ride of leg.bus) {
      for (const [role, stop] of [["승차", ride.board], ["하차", ride.alight]] as const) {
        // 서울·경기 노선이 같은 승강장을 서로 다른 ID로 제공할 수 있다.
        const key = `${stop.coordinate.join(",")}/${stop.name}`;
        const previous = stops.get(key);
        if (previous && previous.role !== role) previous.role = "승·하차";
        else if (!previous) stops.set(key, { stop, role, color: busColor(ride)[theme] });
      }
    }
  }
  return {
    type: "FeatureCollection" as const,
    features: Array.from(stops.values(), ({ stop, role, color }) => ({
      type: "Feature" as const, properties: { id: stop.id, name: stop.name, role, color },
      geometry: { type: "Point" as const, coordinates: stop.coordinate },
    })),
  };
}

export interface CandidateMapPin {
  id: string;
  coordinate: Coordinate;
  label: string;
  minutesText: string;
  fastest: boolean;
  onSelect: () => void;
}

const EMPTY_CANDIDATE_PINS: CandidateMapPin[] = [];

export function TravelTimeLayers({ lines, year, reveal, endReveal, showReference, route, network, theme, origin, destination, parts, streets, candidatePins = EMPTY_CANDIDATE_PINS, selectedLegIndex = null }: {
  parts: JourneyPart[];
  streets: StreetPaths;
  lines: FutureLine[];
  reveal?: Reveal | null;
  endReveal?: () => void;
  year: TravelYear;
  showReference: boolean;
  route: TravelRoute | null;
  network: TravelNetwork;
  theme: MapTheme;
  origin: TravelEndpoint | null;
  destination: TravelEndpoint | null;
  candidatePins?: CandidateMapPin[];
  selectedLegIndex?: number | null;
}) {
  // 경로 표시 중에는 실제로 탄 신설 노선만 개통 강조하고 미탑승 신설 노선은 배경 펄스로 분리해, 개통 참조가 바뀔 때만 선형을 다시 잰다.
  const { opening, backgroundOpening } = useMemo(() => {
    if (!reveal) return { opening: [] as FutureLine[], backgroundOpening: [] as FutureLine[] };
    const opened = openingLines(lines, reveal.from, year);
    if (!route) return { opening: opened, backgroundOpening: [] as FutureLine[] };
    const used = new Set(route.legs.flatMap(leg => leg.kind === "ride" ? leg.services : []));
    return {
      opening: opened.filter(line => used.has(line.id)),
      backgroundOpening: opened.filter(line => !used.has(line.id)),
    };
  }, [lines, reveal, year, route]);
  const dark = theme === "dark";
  const hasRoute = Boolean(route && route.legs.length > 0);
  const hasSelection = selectedLegIndex !== null && selectedLegIndex !== undefined;

  const originCoordinate = endpointCoordinate(origin, network);
  const destinationCoordinate = endpointCoordinate(destination, network);

  // 장래선 GeoJSON 참조를 유지해 무관한 리렌더 때 MapLibre 워커에 재업로드하지 않는다.
  const futureLineData = useMemo(
    () => lineFeatures(lines, year, showReference, opening),
    [lines, year, showReference, opening],
  );
  // 장래역 GeoJSON 참조를 유지해 불필요한 MapLibre 소스 갱신을 막는다.
  const futureStationData = useMemo(
    () => stationFeatures(lines, year, showReference),
    [lines, year, showReference],
  );
  // 선택한 경로에 포함된 장래역 라벨 소스를 경로가 바뀔 때만 다시 계산한다.
  const routeFutureStationData = useMemo(() => {
    const routeStops = new Set((route?.legs ?? []).flatMap(leg =>
      leg.kind === "ride" ? [leg.fromPlatform, leg.toPlatform] : []));
    return stationFeatures(network.openFutureLines, year, false, routeStops);
  }, [network.openFutureLines, year, route]);
  // 버스 정류장 GeoJSON 소스를 경로·테마 변경 시에만 다시 만든다.
  const busStopData = useMemo(() => busStopFeatures(route, theme), [route, theme]);

  const docks = new Map<string, Coordinate>();
  for (const leg of route?.legs ?? []) {
    if (leg.kind !== "access" || leg.mode !== "ddareungi" || leg.path.length !== 4) continue;
    for (const dock of leg.path.slice(1, 3)) docks.set(dock.join(","), dock);
  }

  return <>
    <Source id="travel-future-lines" type="geojson" data={futureLineData}>
      <Layer id="travel-future-reference" type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "state"], "reference"]}
        layout={{ "line-cap": "round" }}
        paint={{ "line-color": ["get", "color"], "line-width": 1.25, "line-opacity": hasRoute ? 0.14 : 0.45, "line-dasharray": [0.6, 1.8] }} />
      <Layer id="travel-future-planned" type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "state"], "planned"]}
        paint={{ "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.1, 15, 2.6], "line-opacity": hasRoute ? (hasSelection ? 0.12 : 0.2) : 0.70, "line-dasharray": [2, 1.6] }} />
      <Layer id="travel-future-open-casing" type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "state"], "open"]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": dark ? "#020403" : "#fffdf3", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 2.4, 15, 4.8], "line-opacity": hasRoute ? 0 : 0.8 }} />
      <Layer id="travel-future-open" type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "state"], "open"]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": ["get", "color"], "line-width": hasRoute ? ["interpolate", ["linear"], ["zoom"], 9, 1.0, 15, 2.0] : ["interpolate", ["linear"], ["zoom"], 9, 1.4, 15, 3.2], "line-opacity": hasRoute ? (hasSelection ? 0.16 : 0.28) : 0.9 }} />
    </Source>
    <Source id="travel-future-stations" type="geojson" data={futureStationData}>
      <Layer id="travel-future-station-ring" type="circle" beforeId={BUILDING_LAYER_ID}
        paint={{
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 1.1, 11, 1.9, 14, 3.1, 17, 4.0],
          "circle-color": dark ? "#172126" : "#fcfbf7",
          "circle-stroke-color": ["get", "color"],
          "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 9, 0.85, 15, 1.55],
          "circle-opacity": hasRoute ? 0.22 : ["case", ["==", ["get", "state"], "reference"], 0.55, 1],
          "circle-stroke-opacity": hasRoute ? 0.28 : ["match", ["get", "state"], "open", 1, "planned", 0.78, 0.5],
        }} />
    </Source>
    <Source id="travel-route-future-stops" type="geojson"
      data={routeFutureStationData}>
      <Layer id="travel-future-station-label" type="symbol" minzoom={10.6}
        layout={{
          "text-field": ["format", ["get", "name"], { "font-scale": 1 }, "\n", {}, ["get", "opening"], { "font-scale": 0.82 }],
          "text-font": ["Noto Sans Regular"],
          "text-size": 11.5,
          "text-offset": [0, 1.1],
          "text-anchor": "top",
          "text-optional": true,
        }}
        paint={{
          "text-color": dark ? "#e9f6f0" : "#1e322b",
          "text-halo-color": dark ? "#020403" : "#fffdf3",
          "text-halo-width": 1.4,
          "text-opacity": ["case", ["==", ["get", "state"], "open"], 1, 0.7],
        }} />
    </Source>
    {reveal && backgroundOpening.length > 0 && (
      <BackgroundOpeningPulse
        key={`pulse-${reveal.start}`}
        lines={backgroundOpening}
        start={reveal.start}
        beforeId={BUILDING_LAYER_ID}
        onFinish={opening.length === 0 ? endReveal : undefined}
      />
    )}
    {reveal && opening.length > 0 && <OpeningLines key={reveal.start} lines={opening} start={reveal.start} beforeId={BUILDING_LAYER_ID} theme={theme} onFinish={endReveal}/>}
    <JourneyTrace parts={resolvedParts(parts,streets)} theme={theme} route={route} network={network} selectedLegIndex={selectedLegIndex}/>
    <Source id="travel-bus-stops" type="geojson" data={busStopData}>
      <Layer id="travel-bus-stop-ring" type="circle"
        paint={{ "circle-radius": 4.5, "circle-color": dark ? "#13221c" : "#ffffff",
          "circle-stroke-color": ["get", "color"], "circle-stroke-width": 2.5 }} />
      <Layer id="travel-bus-stop-label" type="symbol"
        layout={{
          "text-field": ["concat", ["get", "role"], " · ", ["get", "name"]],
          "text-font": ["Noto Sans Regular"], "text-size": 12, "text-max-width": 13,
          "text-variable-anchor": ["top", "bottom", "left", "right"], "text-radial-offset": 0.85,
        }}
        paint={{ "text-color": dark ? "#f5faf7" : "#162b23", "text-halo-color": dark ? "#13221c" : "#ffffff", "text-halo-width": 2 }} />
    </Source>
    {Array.from(docks, ([key, coordinate]) => (
      <Marker key={key} longitude={coordinate[0]} latitude={coordinate[1]} anchor="center">
        <span className="travel-facility" style={{ color: ACCESS_COLORS.ddareungi[theme] }}
          role="img" aria-label="따릉이 대여소" title="따릉이 대여소">
          <TravelModeIcon mode="ddareungi" />
        </span>
      </Marker>
    ))}
    {originCoordinate && <Marker longitude={originCoordinate[0]} latitude={originCoordinate[1]} anchor="center" style={{ zIndex: 4, pointerEvents:"none" }}>
      <span className="travel-pin" data-role="origin"><span>출발</span></span>
    </Marker>}
    {destinationCoordinate && <Marker longitude={destinationCoordinate[0]} latitude={destinationCoordinate[1]} anchor="center" style={{ zIndex: 4, pointerEvents:"none" }}>
      <span className="travel-pin" data-role="destination"><span>도착</span></span>
    </Marker>}
    {candidatePins.map(pin => (
      <Marker key={pin.id} longitude={pin.coordinate[0]} latitude={pin.coordinate[1]} anchor="bottom" style={{ zIndex: 3 }}>
        <button
          type="button"
          className="travel-candidate-pin"
          data-fastest={pin.fastest ? "" : undefined}
          onClick={event => {
            event.stopPropagation();
            pin.onSelect();
          }}
        >
          <span>{pin.label}</span>
          <b>{pin.minutesText}</b>
        </button>
      </Marker>
    ))}
  </>;
}
