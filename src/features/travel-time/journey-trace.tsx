import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { Layer, Marker, Source, useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../app/seoul-daylight";
import { busColor } from "./bus-ride-display";
import type { JourneyPart } from "./journey-paths";
import {
  ROUTE_FLOW_ARROWS_LAYER_ID,
  createRouteFlowArrowsController,
  prepareFlowTracks,
  type FlowArrowRenderState,
  type RouteFlowArrowsController,
} from "./route-flow-arrows";
import { haversineMeters } from "./travel-distance";
import { ACCESS_COLORS } from "./travel-mode-display";
import type { TravelNetwork } from "./travel-network";
import type { TravelRoute } from "./travel-route";
import { platformName } from "./travel-time-format";

const palettes = {
  light: [[3,116,77], [0,112,158], [88,73,181], [184,44,66]],
  dark: [[83,230,158], [76,213,242], [177,162,255], [255,135,139]],
};

function routeColor(progress: number, theme: MapTheme) {
  const palette = palettes[theme];
  const t=Math.max(0,Math.min(1,progress))*(palette.length-1);
  const i=Math.min(palette.length-2,Math.floor(t));
  return "rgb("+palette[i].map((n,k)=>Math.round(n+(palette[i+1][k]-n)*(t-i))).join(",")+")";
}

const flowId = "travel-route-flow";
const cap = { "line-cap": "round", "line-join": "round" } as const;

export function JourneyTrace({parts,theme,route,network,selectedLegIndex = null}: {
  parts:JourneyPart[]; theme:MapTheme; route:TravelRoute|null; network:TravelNetwork; selectedLegIndex?: number | null;
}) {
  const { current: mapRef } = useMap();
  const map = mapRef?.getMap();
  const dark = theme === "dark";
  const activeLeg = selectedLegIndex !== null && selectedLegIndex !== undefined && route
    && selectedLegIndex >= 0 && selectedLegIndex < route.legs.length
    ? selectedLegIndex
    : null;
  const selectedLeg = activeLeg !== null ? route!.legs[activeLeg] : null;
  const hasSelection = activeLeg !== null && selectedLeg !== null;
  const focusLegId = hasSelection && selectedLeg.kind !== "transfer" ? activeLeg : -1;

  // 구간 길이 측정이 크고, 같은 참조여야 MapLibre가 소스 자료를 다시 올리지 않는다.
  const { segments, routeGeoJson, stopsGeoJson } = useMemo(() => {
    const lengths = parts.map(p => p.path.reduce((m, point, i) => m + (i ? haversineMeters(p.path[i - 1], point) : 0), 0));
    const total = lengths.reduce((a, b) => a + b, 0);
    let distance = 0;
    const computedSegments = parts.flatMap((part, i) => {
      const start = distance / (total || 1);
      distance += lengths[i];
      if (lengths[i] < 0.5) return [];
      return [{ part, index: i, start, end: distance / total }];
    });

    const routeCollection: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
      type: "FeatureCollection",
      features: computedSegments.map(({ part, start, end }) => ({
        type: "Feature" as const,
        properties: {
          legIndex: part.legIndex,
          mode: part.mode,
          kind: part.type,
          color: part.color ?? "",
          accent: routeColor((start + end) / 2, theme),
        },
        geometry: { type: "LineString" as const, coordinates: part.path },
      })),
    };

    const rides = route?.legs.filter(leg => leg.kind === "ride") ?? [];
    const stops = rides.flatMap((leg, i) => {
      const ids = i === rides.length - 1 ? [leg.fromPlatform, leg.toPlatform] : [leg.fromPlatform];
      return ids.flatMap((id, j) => {
        const station = network.platforms.get(id);
        if (!station) return [];
        const role = j === 1 ? "하차" : i === 0 ? "승차" : "환승";
        return [{
          type: "Feature" as const,
          properties: { role, label: role + " · " + station.name, color: network.services.get(leg.service)?.color ?? "#52656a" },
          geometry: { type: "Point" as const, coordinates: station.coordinate },
        }];
      });
    });

    const stopsCollection: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: "FeatureCollection",
      features: stops,
    };

    return { segments: computedSegments, routeGeoJson: routeCollection, stopsGeoJson: stopsCollection };
  }, [parts, theme, route, network]);

  // 폴리라인 Mercator 길이 누적을 경로 변경 시에만 계산해 60fps 화살표 프레임 비용을 줄인다.
  const flowTracks = useMemo(
    () =>
      prepareFlowTracks(
        segments.map(({ part }) => ({
          legIndex: part.legIndex,
          path: part.path,
          kind: part.type,
          mode: part.mode,
        })),
      ),
    [segments],
  );
  const controllerRef = useRef<RouteFlowArrowsController | null>(null);
  const latestFlowStateRef = useRef<FlowArrowRenderState>({
    tracks: flowTracks,
    theme,
    hasSelection,
    focusLegId,
  });
  latestFlowStateRef.current = { tracks: flowTracks, theme, hasSelection, focusLegId };

  useEffect(() => {
    if (!map || typeof map.addLayer !== "function" || typeof map.getLayer !== "function") return;
    const controller = createRouteFlowArrowsController(latestFlowStateRef.current);
    controllerRef.current = controller;

    const ensureAttached = () => {
      if (typeof map.isStyleLoaded === "function" && !map.isStyleLoaded()) return;
      const anchorId = map.getLayer("travel-transfer-ring")
        ? "travel-transfer-ring"
        : map.getLayer("travel-boarding-ring")
          ? "travel-boarding-ring"
          : undefined;
      if (!map.getLayer(ROUTE_FLOW_ARROWS_LAYER_ID)) {
        map.addLayer(controller.layer, anchorId);
        return;
      }
      if (
        anchorId &&
        typeof map.moveLayer === "function" &&
        typeof map.getLayersOrder === "function"
      ) {
        const order = map.getLayersOrder();
        const arrowIndex = order.indexOf(ROUTE_FLOW_ARROWS_LAYER_ID);
        const anchorIndex = order.indexOf(anchorId);
        if (arrowIndex >= 0 && anchorIndex >= 0 && arrowIndex > anchorIndex) {
          map.moveLayer(ROUTE_FLOW_ARROWS_LAYER_ID, anchorId);
        }
      }
    };

    ensureAttached();
    if (typeof map.on === "function") map.on("styledata", ensureAttached);

    return () => {
      if (typeof map.off === "function") map.off("styledata", ensureAttached);
      controller.dispose();
      controllerRef.current = null;
      if (typeof map.removeLayer === "function" && map.getLayer(ROUTE_FLOW_ARROWS_LAYER_ID)) {
        map.removeLayer(ROUTE_FLOW_ARROWS_LAYER_ID);
      }
    };
  }, [map]);

  useEffect(() => {
    controllerRef.current?.update({ tracks: flowTracks, theme, hasSelection, focusLegId });
  }, [flowTracks, theme, hasSelection, focusLegId]);

  // 선택한 구간이 바뀔 때만 MapLibre 스포트라이트 정류장/환승역 소스를 갱신한다.
  const focusStopsGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(() => {
    if (!selectedLeg) return { type: "FeatureCollection", features: [] };
    if (selectedLeg.kind === "ride") {
      const color = network.services.get(selectedLeg.service)?.color ?? (dark ? "#53e69e" : "#03744d");
      const fromCoord = network.platforms.get(selectedLeg.fromPlatform)?.coordinate ?? selectedLeg.path[0];
      const toCoord = network.platforms.get(selectedLeg.toPlatform)?.coordinate ?? selectedLeg.path.at(-1);
      const fromLabel = `승차 · ${network.platforms.get(selectedLeg.fromPlatform)?.name ?? platformName(network, selectedLeg.fromPlatform)}`;
      const toLabel = `하차 · ${network.platforms.get(selectedLeg.toPlatform)?.name ?? platformName(network, selectedLeg.toPlatform)}`;
      const points = [
        fromCoord ? { coordinate: fromCoord, role: "start", label: fromLabel } : null,
        toCoord ? { coordinate: toCoord, role: "end", label: toLabel } : null,
      ].filter((point): point is { coordinate: [number, number]; role: string; label: string } => Boolean(point));
      return {
        type: "FeatureCollection",
        features: points.map(point => ({
          type: "Feature" as const,
          properties: { role: point.role, label: point.label, color },
          geometry: { type: "Point" as const, coordinates: point.coordinate },
        })),
      };
    }
    if (selectedLeg.kind === "transfer") {
      const fromCoord = network.platforms.get(selectedLeg.fromPlatform)?.coordinate;
      const toCoord = network.platforms.get(selectedLeg.toPlatform)?.coordinate;
      const coordinate = fromCoord && toCoord
        ? [(fromCoord[0] + toCoord[0]) / 2, (fromCoord[1] + toCoord[1]) / 2]
        : fromCoord ?? toCoord ?? network.complexes.get(selectedLeg.at)?.coordinate;
      if (!coordinate) return { type: "FeatureCollection", features: [] };
      const stationName = network.complexes.get(selectedLeg.at)?.name ?? selectedLeg.at;
      return {
        type: "FeatureCollection",
        features: [{
          type: "Feature" as const,
          properties: { role: "transfer", label: `환승 · ${stationName}`, color: dark ? "#53e69e" : "#0f8f63" },
          geometry: { type: "Point" as const, coordinates: coordinate },
        }],
      };
    }
    const color = selectedLeg.bus?.length ? busColor(selectedLeg.bus[0])[theme] : ACCESS_COLORS[selectedLeg.mode][theme];
    const stationName = selectedLeg.name.endsWith("역") ? selectedLeg.name : `${selectedLeg.name}역`;
    const fromStationName = selectedLeg.fromName
      ? (selectedLeg.fromName.endsWith("역") ? selectedLeg.fromName : `${selectedLeg.fromName}역`)
      : stationName;
    const startLabel = selectedLeg.role === "transfer" ? fromStationName
      : selectedLeg.role === "egress" ? stationName : "출발";
    const endLabel = selectedLeg.role === "transfer" || selectedLeg.role === "access" ? stationName : "도착";
    return {
      type: "FeatureCollection",
      features: [
        { coordinate: selectedLeg.from, role: "start", label: startLabel },
        { coordinate: selectedLeg.to, role: "end", label: endLabel },
      ].map(point => ({
        type: "Feature" as const,
        properties: { role: point.role, label: point.label, color },
        geometry: { type: "Point" as const, coordinates: point.coordinate },
      })),
    };
  }, [selectedLeg, network, theme, dark]);

  return <>
    <Source id="travel-route" type="geojson" data={routeGeoJson}>
      {/* 110ms 9fps 점선 타이머 대신 매끄러운 얇은 중심 하이라이트로 덜컥거림을 제거한다. */}
      <Layer id={flowId} type="line" layout={cap} filter={["==",["get","kind"],"rail"]}
        paint={{"line-color":"#fff","line-width":1.4,"line-opacity":hasSelection ? .12 : (dark ? .24 : .30)}}/>
      <Layer id="travel-route-corridor" type="line" beforeId={flowId} layout={cap}
        filter={["in",["get","kind"],["literal",["rail","bus","street"]]]}
        paint={{
          "line-color": hasSelection
            ? ["case", ["all", ["==", ["get", "legIndex"], activeLeg], ["!=", ["get", "color"], ""]], ["get", "color"], ["get", "accent"]]
            : ["get","accent"],
          "line-opacity": hasSelection
            ? ["case", ["==", ["get", "legIndex"], activeLeg], dark ? .52 : .36, .04]
            : (dark ? .32 : .23),
          "line-width":["interpolate",["linear"],["zoom"],8,19,13,28,17,36],
          "line-blur":4,
        }}/>
      <Layer id="travel-route-focus-casing" type="line" layout={cap}
        filter={["all", ["==", ["get", "legIndex"], focusLegId], ["in", ["get", "kind"], ["literal", ["rail", "bus"]]]]}
        paint={{"line-color":dark ? "#08161c" : "#ffffff","line-width":13.5,"line-opacity":.96}}/>
      <Layer id="travel-route-focus-line" type="line" layout={cap}
        filter={["all", ["==", ["get", "legIndex"], focusLegId], ["in", ["get", "kind"], ["literal", ["rail", "bus"]]]]}
        paint={{"line-color":["case", ["!=", ["get", "color"], ""], ["get", "color"], ["get", "accent"]],"line-width":9.5,"line-opacity":1}}/>
    </Source>
    <Layer id="travel-route-context" type="background" beforeId="travel-route-corridor" paint={{
      "background-color": dark ? "#091218" : "#f1f3ee",
      "background-opacity": segments.length ? (dark ? .48 : .54) : 0,
    }}/>
    {/* 도로 형상이 나중에 도착해도 경로 띠와 진행 표시 사이에 선을 그린다. */}
    {segments.map(({part,index,start,end})=>{
      const id="travel-leg-"+index;
      const approximate=part.type==="approx" || part.type==="connector";
      const width=part.mode==="walk" ? 6 : 8;
      const isFocused = !hasSelection || part.legIndex === activeLeg;
      const isTransferNeighbor = selectedLeg?.kind === "transfer" && (part.legIndex === activeLeg! - 1 || part.legIndex === activeLeg! + 1);
      const dim = hasSelection && !isFocused ? (isTransferNeighbor ? .48 : .18) : 1;
      return <Source key={id} id={id} type="geojson" lineMetrics
        data={{type:"Feature",properties:{},geometry:{type:"LineString",coordinates:part.path}}}>
        <Layer id={id+"-casing"} type="line" beforeId={flowId} layout={cap} paint={{"line-color":dark ? "#08161c" : "#fff",
          "line-width":approximate ? 4 : width+4,"line-opacity":.98 * dim}}/>
        {approximate ? <Layer key="approx" id={id+"-approx"} type="line" beforeId={flowId} layout={cap}
          paint={{"line-color":part.color ?? (dark ? "#d7e2e1" : "#546b72"),"line-width":2.5,"line-opacity":dim,"line-dasharray":[1,2]}}/> :
          <Layer key="route" id={id+"-route"} type="line" beforeId={flowId} layout={cap} paint={{"line-width":width,"line-opacity":dim,
            "line-gradient":["interpolate",["linear"],["line-progress"],0,routeColor(start,theme),.33,routeColor(start+(end-start)/3,theme),
              .67,routeColor(start+2*(end-start)/3,theme),1,routeColor(end,theme)]}}/>}
        {part.type==="street" && part.mode==="walk" && <Layer id={id+"-foot"} type="line" beforeId={flowId} layout={cap}
          paint={{"line-color":dark ? "#132b2e" : "#fff","line-width":2.5,"line-opacity":dim,"line-dasharray":[.1,2.4]}}/>}
      </Source>;
    })}
    <Source id="travel-boarding-stops" type="geojson" data={stopsGeoJson}>
      <Layer id="travel-boarding-ring" type="circle" paint={{"circle-radius":5,"circle-color":"#fff","circle-stroke-color":["get","color"],"circle-stroke-width":3,"circle-opacity":hasSelection ? 0 : 1,"circle-stroke-opacity":hasSelection ? 0 : 1}}/>
      <Layer id="travel-transfer-ring" type="circle" beforeId="travel-boarding-ring" filter={["==",["get","role"],"환승"]}
        paint={{"circle-radius":10,"circle-color":dark ? "#101c23" : "#fff","circle-stroke-color":dark ? "#fff" : "#233840","circle-stroke-width":2,"circle-opacity":hasSelection ? 0 : 1,"circle-stroke-opacity":hasSelection ? 0 : 1}}/>
      <Layer id="travel-boarding-label" type="symbol" layout={{"text-field":["get","label"],"text-font":["Noto Sans Regular"],
        "text-size":["match",["get","role"],"환승",14,12],"text-variable-anchor":["right","left","top","bottom"],"text-radial-offset":1.2,"text-allow-overlap":true}}
        paint={{"text-color":dark ? "#fff" : "#10272c","text-halo-color":dark ? "#0a161a" : "#fff","text-halo-width":2,"text-opacity":hasSelection ? 0 : 1}}/>
    </Source>
    <Source id="travel-leg-focus" type="geojson" data={focusStopsGeoJson}>
      <Layer id="travel-leg-focus-halo" type="circle"
        paint={{"circle-radius":15,"circle-color":["get","color"],"circle-opacity":dark ? .32 : .24}}/>
      <Layer id="travel-leg-focus-ring" type="circle"
        paint={{"circle-radius":7.5,"circle-color":dark ? "#0a171c" : "#ffffff","circle-stroke-color":["get","color"],"circle-stroke-width":3.5}}/>
    </Source>
    {focusStopsGeoJson.features.map(feature => {
      const [lng, lat] = feature.geometry.coordinates;
      const role = String(feature.properties?.role ?? "start");
      const label = String(feature.properties?.label ?? "");
      const color = String(feature.properties?.color ?? "#03744d");
      return (
        <Marker key={`${role}-${lng}-${lat}`} longitude={lng} latitude={lat} anchor={role === "end" ? "top" : "bottom"} style={{ zIndex: 5, pointerEvents: "none" }}>
          <span className="travel-leg-focus-pin" data-role={role} style={{ "--leg-focus-color": color } as CSSProperties}>
            <i aria-hidden="true" />
            <span>{label}</span>
          </span>
        </Marker>
      );
    })}
  </>;
}
