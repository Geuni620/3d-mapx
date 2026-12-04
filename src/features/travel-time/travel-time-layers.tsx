import { useEffect } from "react";
import { Layer, Marker, Source, useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../app/seoul-daylight";
import { BUILDING_LAYER_ID } from "../../app/map-style";
import type { FutureLine } from "./travel-time-data";
import { endpointCoordinate } from "./travel-time-format";
import type { TravelNetwork } from "./travel-network";
import type { TravelEndpoint } from "./travel-route";
import { ACCESS_COLORS, type AccessLeg, type DisplayRoute } from "./travel-access";
import { TravelModeIcon } from "./travel-mode-icon";
import { describeOpening, isLineOpen, type TravelYear } from "./travel-years";

const FLOW_LAYER_ID = "travel-route-flow";
// 진행 방향으로 흐르는 점선. 대시 배열을 순서대로 바꾸는 방식이라 줌과 무관하게 일정한 속도로 보인다.
const FLOW_STEPS: number[][] = [
  [0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
  [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5],
];

function lineFeatures(lines: FutureLine[], year: TravelYear, showReference: boolean) {
  return {
    type: "FeatureCollection" as const,
    features: lines
      .filter(line => line.included || showReference)
      .flatMap(line => line.geometry.map(coordinates => ({
        type: "Feature" as const,
        properties: {
          id: line.id,
          color: line.color,
          state: !line.included ? "reference" : isLineOpen(line, year) ? "open" : "planned",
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


function routeFeatures(route: DisplayRoute | null, network: TravelNetwork, theme: MapTheme) {
  return {
    type: "FeatureCollection" as const,
    features: (route?.legs ?? []).flatMap(leg => {
      if (leg.kind === "ride") return [{
        type: "Feature" as const,
        properties: { kind: "ride", mode: "rail", color: network.services.get(leg.service)!.color },
        geometry: { type: "LineString" as const, coordinates: leg.path },
      }];
      if (leg.kind === "walk" || leg.kind === "access") {
        const mode = leg.kind === "walk" ? "walk" : leg.mode;
        return [{
          type: "Feature" as const,
          properties: { kind: "access", mode, color: ACCESS_COLORS[mode][theme] },
          geometry: { type: "LineString" as const, coordinates: leg.kind === "access" ? leg.path : [leg.from, leg.to] },
        }];
      }
      return [];
    }),
  };
}

export function TravelTimeLayers({ lines, year, showReference, route, network, theme, origin, destination }: {
  lines: FutureLine[];
  year: TravelYear;
  showReference: boolean;
  route: DisplayRoute | null;
  network: TravelNetwork;
  theme: MapTheme;
  origin: TravelEndpoint | null;
  destination: TravelEndpoint | null;
}) {
  const { current: mapRef } = useMap();
  const dark = theme === "dark";
  const hasRide = route?.legs.some(leg => leg.kind === "ride");

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !hasRide || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let step = 0;
    const timer = window.setInterval(() => {
      if (!map.getLayer(FLOW_LAYER_ID)) return;
      step = (step + 1) % FLOW_STEPS.length;
      map.setPaintProperty(FLOW_LAYER_ID, "line-dasharray", FLOW_STEPS[step]);
    }, 60);
    return () => window.clearInterval(timer);
  }, [mapRef, hasRide]);

  const originCoordinate = endpointCoordinate(origin, network);
  const destinationCoordinate = endpointCoordinate(destination, network);

  const routeStops = new Set((route?.legs ?? []).flatMap(leg =>
    leg.kind === "ride" ? [leg.fromPlatform, leg.toPlatform] : []));
  const facilities = new Map<string, NonNullable<AccessLeg["facilities"]>[number]>();
  for (const leg of route?.legs ?? []) {
    if (leg.kind !== "access") continue;
    for (const facility of leg.facilities ?? []) {
      facilities.set(`${facility.kind}/${facility.coordinate.join(",")}`, facility);
    }
  }

  return <>
    <Source id="travel-future-lines" type="geojson" data={lineFeatures(lines, year, showReference)}>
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
      <Layer id="travel-route-line" type="line" beforeId={BUILDING_LAYER_ID} filter={["==", ["get", "kind"], "ride"]}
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
    {Array.from(facilities, ([key, facility]) => {
      const mode = facility.kind === "bus-stop" ? "bus" : facility.kind === "bike-station" ? "ddareungi" : "car";
      const label = { bus: "정류장", ddareungi: "대여소", car: "주차 지점" }[mode];
      return <Marker key={key} longitude={facility.coordinate[0]} latitude={facility.coordinate[1]} anchor="center">
        <span className="travel-facility" style={{ color: ACCESS_COLORS[mode][theme] }}
          role="img" aria-label={`${label} · ${facility.name}`} title={`${label} · ${facility.name}`}>
          <TravelModeIcon mode={mode} />
        </span>
      </Marker>;
    })}
    {originCoordinate && <Marker longitude={originCoordinate[0]} latitude={originCoordinate[1]} anchor="bottom" style={{ zIndex: 4 }}>
      <span className="travel-pin" data-role="origin" aria-hidden="true">출발</span>
    </Marker>}
    {destinationCoordinate && <Marker longitude={destinationCoordinate[0]} latitude={destinationCoordinate[1]} anchor="bottom" style={{ zIndex: 4 }}>
      <span className="travel-pin" data-role="destination" aria-hidden="true">도착</span>
    </Marker>}
  </>;
}
