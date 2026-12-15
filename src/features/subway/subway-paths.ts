import { getLine1SectionColor, splitLine1Path } from "./line-1-track-sections";
import { trackContrast, trackRanges, type TrackPosition } from "./track-position";
import { PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import { PathStyleExtension, type PathStyleExtensionProps } from "@deck.gl/extensions";
import { LayerExtension, MapView, type LayersList } from "@deck.gl/core";
import {
  SEOUL_SUBWAY_OSM_NETWORK,
  type SubwayCoordinate,
} from "./osm-subway-network";
import { SUBWAY_STATION_LABEL_LAYER_ID } from "./subway-layer-ids";
import type { SubwayStationMapPoint } from "./subway-geojson";
import type { SubwayLayerVisibility } from "./subway-layer-visibility";
import type { MapTheme } from "../../app/seoul-daylight";
import { getCapitalLineColor } from "./capital-line-colors";
import { SUBWAY_LINE_COLORS, SUBWAY_LINES, type SubwayLineNumber } from "./subway-constants";
import { createElevatedSubwayPath, getSubwayStationAltitude, type ElevatedSubwayCoordinate } from "./subway-elevation";

interface SubwayRoutePath {
  position: TrackPosition;
  id: string;
  lineNumber: SubwayLineNumber;
  path: SubwayCoordinate[];
  elevatedPath: ElevatedSubwayCoordinate[];
  strokeColor: string;
  color: [red: number, green: number, blue: number];
  highlightColor: [red: number, green: number, blue: number];
}

interface SubwayRouteLayerProps extends PathStyleExtensionProps<SubwayRoutePath> {
  beforeId?: string;
}

interface SubwayStationCircle {
  id: number | string;
  lineNumber: SubwayLineNumber;
  longitude: number;
  latitude: number;
  altitude: number;
  color: [red: number, green: number, blue: number];
}

interface SubwayLineStrokeStyle {
  width: number;
  minWidth: number;
  maxWidth: number;
  alpha: number;
}

interface SubwayStationDotStyle {
  radius: number;
  minRadius: number;
  maxRadius: number;
  alpha: number;
}

interface SubwayRouteVisualStyle {
  glow: SubwayLineStrokeStyle;
  aura: SubwayLineStrokeStyle;
  body: SubwayLineStrokeStyle;
  highlight: SubwayLineStrokeStyle;
}

interface SubwayStationCircleVisualStyle {
  isVisible: boolean;
  glow: SubwayStationDotStyle;
  border: SubwayStationDotStyle;
  gap: SubwayStationDotStyle;
  core: SubwayStationDotStyle;
  highlight: SubwayStationDotStyle;
}

interface SubwayVisualStyle {
  route: SubwayRouteVisualStyle;
  stationCircle: SubwayStationCircleVisualStyle;
}

interface ProjectedSubwayTrackPoint {
  coordinate: SubwayCoordinate;
  distanceMeters: number;
  xMeters: number;
  yMeters: number;
}

export interface SubwayVisualLevel {
  id: "overview" | "network" | "station" | "inspection";
  label: string;
  zoomRangeLabel: string;
  stationCircleLabel: string;
}

const SUBWAY_VISUAL_LEVELS = {
  overview: {
    id: "overview",
    label: "Overview",
    zoomRangeLabel: "10.75 이하",
    stationCircleLabel: "숨김",
  },
  network: {
    id: "network",
    label: "Network",
    zoomRangeLabel: "10.75 - 12.4",
    stationCircleLabel: "숨김",
  },
  station: {
    id: "station",
    label: "Station",
    zoomRangeLabel: "12.4 - 14.5",
    stationCircleLabel: "표시",
  },
  inspection: {
    id: "inspection",
    label: "Inspection",
    zoomRangeLabel: "14.5 초과",
    stationCircleLabel: "강조",
  },
} satisfies Record<SubwayVisualLevel["id"], SubwayVisualLevel>;

export function createSubwayVisualLevel(zoom: number): SubwayVisualLevel {
  if (zoom <= 10.75) return SUBWAY_VISUAL_LEVELS.overview;
  if (zoom <= 12.4) return SUBWAY_VISUAL_LEVELS.network;
  if (zoom <= 14.5) return SUBWAY_VISUAL_LEVELS.station;
  return SUBWAY_VISUAL_LEVELS.inspection;
}

export function createSubwayDeckView(map: { getCenterElevation(): number }) {
  // 지형 타일이 없는 지도에서도 역 카메라는 지상 승강장 높이를 중심으로 기울어진다.
  // interleaved 렌더러가 매 프레임 만드는 뷰에 같은 중심 고도를 전달한다.
  return new MapView({
    id: "mapbox",
    viewState: {
      id: "mapbox",
      get position() { return [0, 0, map.getCenterElevation()]; },
    },
  });
}

export function createSubwayDeckLayers(
  routePaths: SubwayRoutePath[],
  stationCircles: SubwayStationCircle[],
  layerVisibility: SubwayLayerVisibility,
  visualLevel: SubwayVisualLevel,
  focusedLineId?: string,
  theme?: MapTheme,
): LayersList {
  const visualStyle = createSubwayVisualStyle(visualLevel);
  const overview = visualLevel.id === "overview" || visualLevel.id === "network";

  return [
    ...(layerVisibility.isRouteLayerVisible
      ? createSubwayRoutePathLayers(routePaths, visualStyle.route, overview, focusedLineId, theme)
      : []),
    ...(layerVisibility.isStationCircleLayerVisible
      ? createSubwayStationCircleLayers(stationCircles, visualStyle.stationCircle, focusedLineId, theme)
      : []),
  ];
}

/**
 * @description 역사 마커를 주변 노선 경로로 보정해 보통 상하행 선로 사이 중앙에 놓는다.
 */
export function createSubwayDisplayStations(
  stations: SubwayStationMapPoint[],
): SubwayStationMapPoint[] {
  // 역사 마커의 평면 투영에는 구간 분할 전 OSM 선형만 필요하다.
  const routePathsByLineNumber = new Map(SEOUL_SUBWAY_OSM_NETWORK.routes.map(route =>
    [route.lineNumber, route.pathSegments] as const));

  return stations.map((station) => {
    const displayCoordinate = createSubwayStationDisplayCoordinate(
      station,
      routePathsByLineNumber.get(station.lineNumber) ?? [],
    );

    if (displayCoordinate === undefined) {
      return station;
    }

    return {
      ...station,
      longitude: displayCoordinate[0],
      latitude: displayCoordinate[1],
    };
  });
}

// 지도 원거리 평면 아래의 터널만 잘림을 방지한다. 앞에 그린 건물의 깊이는 그대로 비교한다.
class SubwayDepthExtension extends LayerExtension {
  static extensionName = "SubwayDepthExtension";

  getShaders() {
    return { inject: { "vs:#main-end": `
      if (geometry.worldPosition.z < 0.0 && gl_Position.z > gl_Position.w) {
        vec4 ground = gl_Position + project.viewProjectionMatrix[2] * project_size(-geometry.worldPosition.z);
        gl_Position.z = gl_Position.w + max(ground.z - ground.w, 0.0);
      }
    ` } };
  }
}

const subwayDepthExtension = new SubwayDepthExtension();
const subwayDashExtension = new PathStyleExtension({ dash: true });

export const trackLayerProps = {
  beforeId: SUBWAY_STATION_LABEL_LAYER_ID,
  extensions: [subwayDepthExtension],
  // 반투명 띠는 깊이를 쓰지 않는다. 레이어 인덱스에 따른 기본 오프셋도 벽 앞으로 당기지 않게 한다.
  parameters: { depthWriteEnabled: false, depthCompare: "less-equal" as const },
  getPolygonOffset: (): [number, number] => [0, 0],
};

const normalLine = { alpha: 1, size: 1 };
const selectedLine = { alpha: 1.22, size: 1.3 };
const backgroundLine = { alpha: 0.18, size: 0.78 };

function lineEmphasis(lineNumber: SubwayLineNumber, focusedLineId?: string) {
  if (focusedLineId === undefined) return normalLine;
  return String(lineNumber) === focusedLineId ? selectedLine : backgroundLine;
}

function themedLineRgb(lineNumber: SubwayLineNumber, theme?: MapTheme): SubwayRoutePath["color"] {
  return hexToRgb(getCapitalLineColor(lineNumber, theme));
}

function createSubwayRoutePathLayers(
  routePaths: SubwayRoutePath[],
  visualStyle: SubwayRouteVisualStyle,
  overview: boolean,
  focusedLineId?: string,
  theme?: MapTheme,
): LayersList {
  return (["glow", "aura", "body", "highlight"] as const).map(part => {
    const style = visualStyle[part];
    return new PathLayer<SubwayRoutePath, SubwayRouteLayerProps>({
      ...trackLayerProps,
      extensions: [subwayDepthExtension, subwayDashExtension],
      id: `seoul-subway-route-${part}`,
      data: routePaths,
      getPath: route => route.elevatedPath,
      getDashArray: route => (!overview && route.position === "underground" ? [6, 4.5] : [0, 0]),
      dashJustified: true,
      getColor: route => {
        const contrast = trackContrast(route.position);
        const alpha = style.alpha * (overview ? Math.max(0.88, contrast) : contrast);
        // 1호선 코레일 직결·미확인 구간색은 그대로 두고, 기본 호선색만 테마 대비색으로 전환한다.
        const baseColor =
          theme && route.strokeColor === SUBWAY_LINE_COLORS[route.lineNumber]
            ? themedLineRgb(route.lineNumber, theme)
            : route.color;
        const color = part === "highlight" ? brightenRgb(baseColor, 72) : baseColor;
        return withAlpha(color, alpha * lineEmphasis(route.lineNumber, focusedLineId).alpha);
      },
      getWidth: route => {
        const tunnel = !overview && part === "body" && route.position === "underground";
        return style.width * (tunnel ? 0.72 : 1) * lineEmphasis(route.lineNumber, focusedLineId).size;
      },
      updateTriggers: {
        getColor: [style.alpha, overview, focusedLineId, theme],
        getWidth: [style.width, overview, focusedLineId],
        getDashArray: [overview],
      },
      widthUnits: "pixels",
      widthMinPixels: style.minWidth,
      widthMaxPixels: style.maxWidth * (focusedLineId === undefined ? 1 : selectedLine.size),
      capRounded: true,
      jointRounded: true,
      billboard: true,
      positionFormat: "XYZ",
      pickable: false,
    });
  });
}

const stationDotColorsByTheme: Record<MapTheme, Partial<Record<keyof SubwayStationCircleVisualStyle, SubwayStationCircle["color"]>>> = {
  dark: {
    gap: [17, 27, 22],
    core: [17, 27, 22],
    highlight: [232, 245, 238],
  },
  light: {
    gap: [255, 253, 247],
    core: [255, 253, 247],
    highlight: [32, 53, 42],
  },
};

function createSubwayStationCircleLayers(
  stationCircles: SubwayStationCircle[],
  visualStyle: SubwayStationCircleVisualStyle,
  focusedLineId?: string,
  theme?: MapTheme,
): LayersList {
  if (!visualStyle.isVisible) return [];
  const stationDotColors = stationDotColorsByTheme[theme ?? "dark"];

  return (["glow", "border", "gap", "core", "highlight"] as const).map(part => {
    const style = visualStyle[part];
    return new ScatterplotLayer<SubwayStationCircle, SubwayRouteLayerProps>({
      ...trackLayerProps,
      id: `seoul-subway-station-${part}`,
      data: stationCircles,
      getPosition: station => [station.longitude, station.latitude, station.altitude],
      getFillColor: station => withAlpha(
        stationDotColors[part] ?? (theme ? themedLineRgb(station.lineNumber, theme) : station.color),
        style.alpha * lineEmphasis(station.lineNumber, focusedLineId).alpha,
      ),
      getRadius: station => style.radius * lineEmphasis(station.lineNumber, focusedLineId).size,
      updateTriggers: {
        getFillColor: [style.alpha, focusedLineId, theme],
        getRadius: [style.radius, focusedLineId],
      },
      radiusUnits: "pixels",
      radiusMinPixels: style.minRadius,
      radiusMaxPixels: style.maxRadius * (focusedLineId === undefined ? 1 : selectedLine.size),
      stroked: false,
      filled: true,
      pickable: false,
    });
  });
}

export function createSubwayStationCircles(stations: SubwayStationMapPoint[]): SubwayStationCircle[] {
  return stations.map((station) => ({
    id: station.id,
    lineNumber: station.lineNumber,
    longitude: station.longitude,
    latitude: station.latitude,
    altitude: getSubwayStationAltitude(station.id) ?? 0,
    color: hexToRgb(SUBWAY_LINE_COLORS[station.lineNumber]),
  }));
}

let mapPaths: SubwayRoutePath[] | undefined;

export function getSubwayMapPaths() {
  // 지도와 터널이 같은 구간 경계와 레일 고도 배열을 참조한다.
  return mapPaths ??= createSubwayRoutePaths(SUBWAY_LINES);
}

export function createSubwayRoutePaths(
  selectedLineNumbers: readonly SubwayLineNumber[],
  splitSections = true,
): SubwayRoutePath[] {
  return selectedLineNumbers.flatMap((lineNumber) => {
    const osmRoutes = SEOUL_SUBWAY_OSM_NETWORK.routes.filter(
      (route) => route.lineNumber === lineNumber,
    );

    return osmRoutes.flatMap((route) =>
      route.pathSegments.flatMap((pathSegment, index) => {
        const elevatedPath = createElevatedSubwayPath(lineNumber, pathSegment);
        const parts = lineNumber === 1 && splitSections ? splitLine1Path(pathSegment, index) : [{ path: pathSegment }];
        const ranges = splitSections ? trackRanges.network[lineNumber][index] : undefined;
        const spans = ranges?.at(-1)?.[0] === pathSegment.length - 1 ? ranges : undefined;
        let spanIndex = 0;
        let start = 0;
        return parts.flatMap((part) => {
          const strokeColor = "section" in part
            ? getLine1SectionColor(part.section)
            : SUBWAY_LINE_COLORS[lineNumber];
          const color = hexToRgb(strokeColor);
          const end = start + part.path.length - 1;
          const result: SubwayRoutePath[] = [];
          // 운영사 경계와 터널 입구에서 같은 원본 꼭짓점을 공유해 선로가 끊기지 않게 한다.
          while (start < end) {
            const span = spans?.[spanIndex];
            const to = Math.min(end, span?.[0] ?? end);
            result.push({
              id: `${route.id}-${index}-${start}`,
              lineNumber, position: span?.[1] ?? "unknown",
              path: pathSegment.slice(start, to + 1),
              elevatedPath: elevatedPath.vertices.slice(elevatedPath.sourceIndices[start], elevatedPath.sourceIndices[to] + 1),
              strokeColor, color, highlightColor: brightenRgb(color, 72),
            });
            if (to === span?.[0]) spanIndex++;
            start = to;
          }
          return result;
        });
      }),
    );
  });
}

function createSubwayStationDisplayCoordinate(
  station: SubwayStationMapPoint,
  routePaths: SubwayCoordinate[][],
): SubwayCoordinate | undefined {
  const projectedTrackPoints = findNearbyProjectedTrackPoints(
    station,
    routePaths,
  );

  if (projectedTrackPoints.length < 2) {
    return undefined;
  }

  const displayEndpoints = findFarthestProjectedTrackPointPair(
    projectedTrackPoints,
  );

  if (displayEndpoints === undefined) {
    return undefined;
  }

  return createCoordinateMidpoint(
    displayEndpoints[0].coordinate,
    displayEndpoints[1].coordinate,
  );
}

function findNearbyProjectedTrackPoints(
  station: SubwayStationMapPoint,
  routePaths: SubwayCoordinate[][],
): ProjectedSubwayTrackPoint[] {
  const projectedTrackPoints = routePaths
    .map(path => findClosestProjectedTrackPoint(station, path))
    .filter(
      (
        projectedTrackPoint,
      ): projectedTrackPoint is ProjectedSubwayTrackPoint =>
        projectedTrackPoint !== undefined,
    )
    .filter(
      (projectedTrackPoint) =>
        projectedTrackPoint.distanceMeters <=
        STATION_DISPLAY_SEARCH_RADIUS_METERS,
    )
    .sort(
      (firstProjectedTrackPoint, secondProjectedTrackPoint) =>
        firstProjectedTrackPoint.distanceMeters -
        secondProjectedTrackPoint.distanceMeters,
    );

  // 같은 선로에서 나온 거의 동일한 projection point는 하나로 합쳐 후보를 정리한다.
  return projectedTrackPoints.reduce<ProjectedSubwayTrackPoint[]>(
    (distinctProjectedTrackPoints, projectedTrackPoint) => {
      const hasDuplicate = distinctProjectedTrackPoints.some(
        (distinctProjectedTrackPoint) =>
          calculateProjectedPointDistanceMeters(
            projectedTrackPoint,
            distinctProjectedTrackPoint,
          ) < STATION_DISPLAY_POINT_MERGE_DISTANCE_METERS,
      );

      if (hasDuplicate) {
        return distinctProjectedTrackPoints;
      }

      return [...distinctProjectedTrackPoints, projectedTrackPoint];
    },
    [],
  );
}

function findClosestProjectedTrackPoint(
  station: SubwayStationMapPoint,
  path: SubwayCoordinate[],
): ProjectedSubwayTrackPoint | undefined {
  return path.slice(0, -1).reduce<ProjectedSubwayTrackPoint | undefined>(
    (closestProjectedTrackPoint, coordinate, index) => {
      const projectedTrackPoint = projectStationToSegment(
        station,
        coordinate,
        path[index + 1],
      );

      if (
        closestProjectedTrackPoint !== undefined &&
        closestProjectedTrackPoint.distanceMeters <=
          projectedTrackPoint.distanceMeters
      ) {
        return closestProjectedTrackPoint;
      }

      return projectedTrackPoint;
    },
    undefined,
  );
}

function projectStationToSegment(
  station: SubwayStationMapPoint,
  startCoordinate: SubwayCoordinate,
  endCoordinate: SubwayCoordinate,
): ProjectedSubwayTrackPoint {
  // 역 주변 로컬 meter 좌표계에서 투영해 거리 비교가 가능하도록 한다.
  const startPoint = projectCoordinateToStationMeters(startCoordinate, station);
  const endPoint = projectCoordinateToStationMeters(endCoordinate, station);
  const segmentX = endPoint.xMeters - startPoint.xMeters;
  const segmentY = endPoint.yMeters - startPoint.yMeters;
  const segmentLengthSquared = segmentX * segmentX + segmentY * segmentY;

  if (segmentLengthSquared === 0) {
    return {
      coordinate: startCoordinate,
      distanceMeters: Math.hypot(startPoint.xMeters, startPoint.yMeters),
      xMeters: startPoint.xMeters,
      yMeters: startPoint.yMeters,
    };
  }

  // route segment 위에서 역사 좌표와 가장 가까운 점의 위치 비율을 구한다.
  const projectionRatio = Math.max(
    0,
    Math.min(
      1,
      -(startPoint.xMeters * segmentX + startPoint.yMeters * segmentY) /
        segmentLengthSquared,
    ),
  );
  const xMeters = startPoint.xMeters + segmentX * projectionRatio;
  const yMeters = startPoint.yMeters + segmentY * projectionRatio;

  return {
    coordinate: unprojectStationMetersToCoordinate(xMeters, yMeters, station),
    distanceMeters: Math.hypot(xMeters, yMeters),
    xMeters,
    yMeters,
  };
}

function projectCoordinateToStationMeters(
  coordinate: SubwayCoordinate,
  station: SubwayStationMapPoint,
): { xMeters: number; yMeters: number } {
  return {
    xMeters:
      (coordinate[0] - station.longitude) *
      getLongitudeDegreeMeters(station.latitude),
    yMeters: (coordinate[1] - station.latitude) * LATITUDE_DEGREE_METERS,
  };
}

function unprojectStationMetersToCoordinate(
  xMeters: number,
  yMeters: number,
  station: SubwayStationMapPoint,
): SubwayCoordinate {
  return [
    station.longitude + xMeters / getLongitudeDegreeMeters(station.latitude),
    station.latitude + yMeters / LATITUDE_DEGREE_METERS,
  ];
}

function getLongitudeDegreeMeters(latitude: number): number {
  return LATITUDE_DEGREE_METERS * Math.cos((latitude * Math.PI) / 180);
}

/**
 * @description 가까운 projection 후보 중 가장 벌어진 두 점을 선로 양쪽 후보로 보고 선택한다.
 */
function findFarthestProjectedTrackPointPair(
  projectedTrackPoints: ProjectedSubwayTrackPoint[],
): [ProjectedSubwayTrackPoint, ProjectedSubwayTrackPoint] | undefined {
  let farthestProjectedTrackPointPair:
    | [ProjectedSubwayTrackPoint, ProjectedSubwayTrackPoint]
    | undefined;
  let farthestDistanceMeters = 0;

  projectedTrackPoints.forEach((firstProjectedTrackPoint, firstIndex) => {
    projectedTrackPoints
      .slice(firstIndex + 1)
      .forEach((secondProjectedTrackPoint) => {
        const distanceMeters = calculateProjectedPointDistanceMeters(
          firstProjectedTrackPoint,
          secondProjectedTrackPoint,
        );

        if (distanceMeters > farthestDistanceMeters) {
          farthestDistanceMeters = distanceMeters;
          farthestProjectedTrackPointPair = [
            firstProjectedTrackPoint,
            secondProjectedTrackPoint,
          ];
        }
      });
  });

  if (
    farthestDistanceMeters < STATION_DISPLAY_MIN_TRACK_GAP_METERS ||
    farthestDistanceMeters > STATION_DISPLAY_MAX_TRACK_GAP_METERS
  ) {
    return undefined;
  }

  return farthestProjectedTrackPointPair;
}

function calculateProjectedPointDistanceMeters(
  firstProjectedTrackPoint: ProjectedSubwayTrackPoint,
  secondProjectedTrackPoint: ProjectedSubwayTrackPoint,
): number {
  return Math.hypot(
    firstProjectedTrackPoint.xMeters - secondProjectedTrackPoint.xMeters,
    firstProjectedTrackPoint.yMeters - secondProjectedTrackPoint.yMeters,
  );
}

function createCoordinateMidpoint(
  firstCoordinate: SubwayCoordinate,
  secondCoordinate: SubwayCoordinate,
): SubwayCoordinate {
  return [
    (firstCoordinate[0] + secondCoordinate[0]) / 2,
    (firstCoordinate[1] + secondCoordinate[1]) / 2,
  ];
}

function createSubwayVisualStyle(
  visualLevel: SubwayVisualLevel,
): SubwayVisualStyle {
  switch (visualLevel.id) {
    case "overview":
      return {
        route: {
          glow: { width: 4.2, minWidth: 1, maxWidth: 5, alpha: 14 },
          aura: { width: 3, minWidth: 0.8, maxWidth: 3.6, alpha: 42 },
          body: { width: 1.45, minWidth: 0.6, maxWidth: 1.8, alpha: 205 },
          highlight: {
            width: 0.35,
            minWidth: 0.15,
            maxWidth: 0.45,
            alpha: 120,
          },
        },
        stationCircle: createHiddenStationCircleStyle(),
      };

    case "network":
      return {
        route: {
          glow: { width: 5.2, minWidth: 1.1, maxWidth: 5.8, alpha: 16 },
          aura: { width: 3.5, minWidth: 0.9, maxWidth: 4.1, alpha: 48 },
          body: { width: 1.75, minWidth: 0.75, maxWidth: 2.15, alpha: 216 },
          highlight: { width: 0.4, minWidth: 0.18, maxWidth: 0.52, alpha: 135 },
        },
        stationCircle: createHiddenStationCircleStyle(),
      };

    case "station":
      return {
        route: {
          glow: { width: 4.8, minWidth: 1.2, maxWidth: 5.6, alpha: 14 },
          aura: { width: 3.6, minWidth: 1, maxWidth: 4.2, alpha: 48 },
          body: { width: 1.95, minWidth: 0.85, maxWidth: 2.35, alpha: 214 },
          highlight: {
            width: 0.45,
            minWidth: 0.2,
            maxWidth: 0.58,
            alpha: 138,
          },
        },
        stationCircle: {
          isVisible: true,
          glow: { radius: 3.4, minRadius: 1.8, maxRadius: 4.0, alpha: 12 },
          border: { radius: 2.9, minRadius: 1.6, maxRadius: 3.5, alpha: 225 },
          gap: { radius: 1.45, minRadius: 0.7, maxRadius: 1.8, alpha: 215 },
          core: { radius: 1.15, minRadius: 0.55, maxRadius: 1.5, alpha: 240 },
          highlight: {
            radius: 0.45,
            minRadius: 0.2,
            maxRadius: 0.6,
            alpha: 24,
          },
        },
      };

    case "inspection":
      return {
        route: {
          glow: { width: 2.2, minWidth: 0.8, maxWidth: 2.8, alpha: 6 },
          aura: { width: 1.8, minWidth: 0.65, maxWidth: 2.3, alpha: 22 },
          body: { width: 0.95, minWidth: 0.45, maxWidth: 1.25, alpha: 178 },
          highlight: {
            width: 0.18,
            minWidth: 0.08,
            maxWidth: 0.28,
            alpha: 78,
          },
        },
        stationCircle: {
          isVisible: true,
          glow: { radius: 6.4, minRadius: 3.8, maxRadius: 7.2, alpha: 16 },
          border: { radius: 5.2, minRadius: 3, maxRadius: 5.9, alpha: 245 },
          gap: { radius: 3.6, minRadius: 2, maxRadius: 4.2, alpha: 255 },
          core: { radius: 3.1, minRadius: 1.7, maxRadius: 3.6, alpha: 255 },
          highlight: {
            radius: 1,
            minRadius: 0.45,
            maxRadius: 1.2,
            alpha: 32,
          },
        },
      };
  }
}

function createHiddenStationCircleStyle(): SubwayStationCircleVisualStyle {
  return {
    isVisible: false,
    glow: { radius: 0, minRadius: 0, maxRadius: 0, alpha: 0 },
    border: { radius: 0, minRadius: 0, maxRadius: 0, alpha: 0 },
    gap: { radius: 0, minRadius: 0, maxRadius: 0, alpha: 0 },
    core: { radius: 0, minRadius: 0, maxRadius: 0, alpha: 0 },
    highlight: { radius: 0, minRadius: 0, maxRadius: 0, alpha: 0 },
  };
}

const LATITUDE_DEGREE_METERS = 111_320;
const STATION_DISPLAY_SEARCH_RADIUS_METERS = 95;
const STATION_DISPLAY_MIN_TRACK_GAP_METERS = 2;
const STATION_DISPLAY_MAX_TRACK_GAP_METERS = 180;
const STATION_DISPLAY_POINT_MERGE_DISTANCE_METERS = 1;

function hexToRgb(hexColor: string): SubwayRoutePath["color"] {
  const normalizedColor = hexColor.replace("#", "");

  return [
    Number.parseInt(normalizedColor.slice(0, 2), 16),
    Number.parseInt(normalizedColor.slice(2, 4), 16),
    Number.parseInt(normalizedColor.slice(4, 6), 16),
  ];
}

function brightenRgb(
  color: SubwayRoutePath["color"],
  amount: number,
): SubwayRoutePath["color"] {
  return color.map((channel) =>
    Math.min(channel + amount, 255),
  ) as SubwayRoutePath["color"];
}

function withAlpha(
  color: SubwayRoutePath["color"],
  alpha: number,
): [red: number, green: number, blue: number, alpha: number] {
  return [...color, Math.min(255, Math.round(alpha))];
}
