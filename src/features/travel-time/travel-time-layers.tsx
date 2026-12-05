import { useEffect, useMemo } from "react";
import { Layer, Marker, Source, useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../app/seoul-daylight";
import { BUILDING_LAYER_ID } from "../../app/map-style";
import type { Coordinate, FutureLine } from "./travel-time-data";
import { endpointCoordinate } from "./travel-time-format";
import type { TravelNetwork } from "./travel-network";
import type { TravelEndpoint, TravelRoute } from "./travel-route";
import type { AccessLeg, AccessMode, BusStop } from "./travel-access";
import { busColor } from "./bus-ride-display";
import { ACCESS_COLORS } from "./travel-mode-display";
import { TravelModeIcon } from "./travel-mode-icon";
import { describeOpening, isLineOpen, type TravelYear } from "./travel-years";

import { openingLines, type Reveal } from "./year-timeline";
import { OpeningLines } from "./opening-lines";

const FLOW_LAYER_ID = "travel-route-flow";
// 진행 방향으로 흐르는 점선. 대시 배열을 순서대로 바꾸는 방식이라 줌과 무관하게 일정한 속도로 보인다.
const FLOW_STEPS: number[][] = [
  [0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
  [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5],
];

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


type AccessLine = { mode: AccessMode; path: Coordinate[]; busColor?: string };

function accessLines(leg: AccessLeg, theme: MapTheme): AccessLine[] {
  if (leg.mode === "bus") {
    const lines: AccessLine[] = [];
    let from = leg.from;
    function walkTo(stop: Coordinate) {
      if (from[0] !== stop[0] || from[1] !== stop[1]) lines.push({ mode: "walk", path: [from, stop] });
    }
    for (const ride of leg.bus) {
      walkTo(ride.board.coordinate);
      lines.push({ mode: "bus", path: ride.path, busColor: busColor(ride)[theme] });
      from = ride.alight.coordinate;
    }
    walkTo(leg.to);
    return lines;
  }
  // 따릉이 path는 출발지·대여소·반납소·도착지 순이다.
  if (leg.mode === "ddareungi" && leg.path.length === 4) {
    const [from, rent, drop, to] = leg.path;
    return [{ mode: "walk", path: [from, rent] }, { mode: "ddareungi", path: [rent, drop] },
      { mode: "walk", path: [drop, to] }];
  }
  return [{ mode: leg.mode, path: leg.path }];
}

function routeFeatures(route: TravelRoute | null, network: TravelNetwork, theme: MapTheme) {
  return {
    type: "FeatureCollection" as const,
    features: (route?.legs ?? []).flatMap(leg => {
      if (leg.kind === "ride") return [{
        type: "Feature" as const,
        properties: { kind: "ride", mode: "rail", color: network.services.get(leg.service)!.color },
        geometry: { type: "LineString" as const, coordinates: leg.path },
      }];
      if (leg.kind === "access") {
        return accessLines(leg, theme).map(({ mode, path, busColor }) => ({
          type: "Feature" as const,
          properties: { kind: busColor ? "bus-ride" : "access", mode, color: busColor ?? ACCESS_COLORS[mode][theme] },
          geometry: { type: "LineString" as const, coordinates: path },
        }));
      }
      return [];
    }),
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

export function TravelTimeLayers({ lines, year, reveal, endReveal, showReference, route, network, theme, origin, destination }: {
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
}) {
  const { current: mapRef } = useMap();
  const opening = useMemo(() => reveal ? openingLines(lines, reveal.from, year) : [], [lines, reveal, year]);
  const dark = theme === "dark";
  const hasRide = route?.legs.some(leg => leg.kind === "ride");

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !hasRide || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let previous = -1, frame = 0;
    const draw = () => {
      const step = Math.floor(performance.now() / 60) % FLOW_STEPS.length;
      if (step !== previous && map.getLayer(FLOW_LAYER_ID)) {
        map.setPaintProperty(FLOW_LAYER_ID, "line-dasharray", FLOW_STEPS[step]);
        previous = step;
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [mapRef, hasRide]);

  const originCoordinate = endpointCoordinate(origin, network);
  const destinationCoordinate = endpointCoordinate(destination, network);

  const routeStops = new Set((route?.legs ?? []).flatMap(leg =>
    leg.kind === "ride" ? [leg.fromPlatform, leg.toPlatform] : []));
  const docks = new Map<string, Coordinate>();
  for (const leg of route?.legs ?? []) {
    if (leg.kind !== "access" || leg.mode !== "ddareungi" || leg.path.length !== 4) continue;
    for (const dock of leg.path.slice(1, 3)) docks.set(dock.join(","), dock);
  }

  return <>
    <Source id="travel-future-lines" type="geojson" data={lineFeatures(lines, year, showReference, opening)}>
      <Layer id="travel-future-reference" type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "state"], "reference"]}
        layout={{ "line-cap": "round" }}
        paint={{ "line-color": ["get", "color"], "line-width": 1.25, "line-opacity": 0.45, "line-dasharray": [0.6, 1.8] }} />
      <Layer id="travel-future-planned" type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "state"], "planned"]}
        paint={{ "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.1, 15, 2.6], "line-opacity": 0.70, "line-dasharray": [2, 1.6] }} />
      <Layer id="travel-future-open-casing" type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "state"], "open"]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": dark ? "#020403" : "#fffdf3", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 2.4, 15, 4.8], "line-opacity": 0.8 }} />
      <Layer id="travel-future-open" type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "state"], "open"]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.4, 15, 3.2], "line-opacity": 0.9 }} />
    </Source>
    <Source id="travel-future-stations" type="geojson" data={stationFeatures(lines, year, showReference)}>
      <Layer id="travel-future-station-ring" type="circle" beforeId={BUILDING_LAYER_ID}
        paint={{
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 1.1, 11, 1.9, 14, 3.1, 17, 4.0],
          "circle-color": dark ? "#172126" : "#fcfbf7",
          "circle-stroke-color": ["get", "color"],
          "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 9, 0.85, 15, 1.55],
          "circle-opacity": ["case", ["==", ["get", "state"], "reference"], 0.55, 1],
          "circle-stroke-opacity": ["match", ["get", "state"], "open", 1, "planned", 0.78, 0.5],
        }} />
    </Source>
    <Source id="travel-route-future-stops" type="geojson"
      data={stationFeatures(network.openFutureLines, year, false, routeStops)}>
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
    <Source id="travel-route" type="geojson" data={routeFeatures(route, network, theme)}>
      <Layer id="travel-route-casing" type="line" beforeId={BUILDING_LAYER_ID} layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": dark ? "#020403" : "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 5.5, 15, 10], "line-opacity": 0.92 }} />
      <Layer id="travel-route-line" type="line" beforeId={BUILDING_LAYER_ID} filter={["in", ["get", "kind"], ["literal", ["ride", "bus-ride"]]]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 9, 3.5, 15, 6.3] }} />
      <Layer id="travel-route-walk" type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "kind"], "access"]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": ["get", "color"], "line-width": 3,
          "line-dasharray": ["match", ["get", "mode"], "bike", ["literal", [1, 2]],
            "ddareungi", ["literal", [1, 2, 3, 2]], "bus", ["literal", [4, 2]], "car", ["literal", [7, 2]],
            ["literal", [0.2, 1.8]]],
        }} />
      <Layer id={FLOW_LAYER_ID} type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "kind"], "ride"]}
        layout={{ "line-join": "round" }}
        paint={{ "line-color": "#ffffff", "line-opacity": 0.75, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1, 15, 2], "line-dasharray": FLOW_STEPS[0] }} />
    </Source>
    <Source id="travel-bus-stops" type="geojson" data={busStopFeatures(route, theme)}>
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
    {reveal && opening.length > 0 && <OpeningLines key={reveal.start} lines={opening} start={reveal.start} onFinish={endReveal}/>}
    {Array.from(docks, ([key, coordinate]) => (
      <Marker key={key} longitude={coordinate[0]} latitude={coordinate[1]} anchor="center">
        <span className="travel-facility" style={{ color: ACCESS_COLORS.ddareungi[theme] }}
          role="img" aria-label="따릉이 대여소" title="따릉이 대여소">
          <TravelModeIcon mode="ddareungi" />
        </span>
      </Marker>
    ))}
    {originCoordinate && <Marker longitude={originCoordinate[0]} latitude={originCoordinate[1]} anchor="bottom" style={{ zIndex: 4 }}>
      <span className="travel-pin" data-role="origin" aria-hidden="true">출발</span>
    </Marker>}
    {destinationCoordinate && <Marker longitude={destinationCoordinate[0]} latitude={destinationCoordinate[1]} anchor="bottom" style={{ zIndex: 4 }}>
      <span className="travel-pin" data-role="destination" aria-hidden="true">도착</span>
    </Marker>}
  </>;
}
