import type { SubwayCoordinate } from "./osm-subway-network";
import type { SubwayRouteSampler } from "./subway-route-sampler";
import { SUBWAY_TRAIN_CAR_SPACING_METERS } from "./subway-train-dimensions";
import { DETAIL_START } from "./line-2-main-simulation";
import { trackContrast, type TrackPosition } from "./track-position";

export type Pixel = { x: number; y: number };
export type Viewport = { width: number; height: number };
export type Project = (coordinate: SubwayCoordinate, altitude?: number) => Pixel & { clipped?: boolean };
export type CarSegment = { front: Pixel; rear: Pixel; position?: TrackPosition };

const CAR_PIXELS = 2;
const CAB_PIXELS = 4;
const BODY_WIDTH = 6.8;
const MAX_LENGTH = 10 * CAR_PIXELS + CAB_PIXELS + 2;
const SIZE_BLEND_START = 14.3;
const CAR_HALF_METERS = 9.5;
const CAR_HALF_WIDTH_METERS = 1.56;
export const PULSE_CAR_ZOOM = 13.6;

export function pulseHeadRadius(zoom: number, viewport: Viewport) {
  return Math.min(8, Math.max(3.1, (zoom - 9.5) * 1.25)) * (viewport.width <= 560 ? .75 : 1);
}

export interface OverviewTrainIcon {
  position?: TrackPosition;
  front: Pixel;
  rear: Pixel;
  angle: number;
  carCount: number;
  bodyLength: number;
  bodyWidth: number;
  frontOverhang: number;
  symbolDetail?: number;
  cars?: CarSegment[];
}

export function trainIconSegments(icon: OverviewTrainIcon): CarSegment[] {
  if (icon.cars?.length) return icon.cars;
  return [{
    rear: icon.rear,
    front: {
      x: icon.front.x + Math.cos(icon.angle) * icon.frontOverhang,
      y: icon.front.y + Math.sin(icon.angle) * icon.frontOverhang,
    },
  }];
}

function distanceToSegment(point: Pixel, start: Pixel, end: Pixel) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const x = point.x - start.x;
  const y = point.y - start.y;
  const along = lengthSquared ? Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared)) : 0;
  return Math.hypot(x - along * dx, y - along * dy);
}

// 화면 픽셀 기준으로 차체 양 끝과 연결부까지 잡는다. 경계에서는 기존 편성에 작은 여유를 준다.
export function trainHitScore(point: Pixel, icon: OverviewTrainIcon, retained: boolean, intent: "hover" | "select" = "select") {
  let distance = Infinity;
  let previousRear: Pixel | undefined;
  for (const { front, rear } of trainIconSegments(icon)) {
    distance = Math.min(distance, distanceToSegment(point, front, rear));
    if (previousRear) distance = Math.min(distance, distanceToSegment(point, previousRear, front));
    previousRear = rear;
  }
  const radius = intent === "hover" ? Math.max(7, icon.bodyWidth / 2 + 3) : Math.max(14, icon.bodyWidth / 2 + 8);
  if (distance > radius + (retained ? (intent === "hover" ? 1 : 4) : 0)) return Infinity;
  return distance - (retained ? 2 : 0);
}

// 축소 시 편성 기호를 쓰고, 3D 전환 전에 지도에 투영한 차체 크기에 맞춘다.
export function sampleOverviewTrainIcon(
  sampler: SubwayRouteSampler,
  frontDistanceMeters: number,
  carCount: number,
  project: Project,
  viewport: Viewport,
  zoom = 13,
  coordinate = sampler.sample(frontDistanceMeters).coordinate,
  { pulse = false }: { pulse?: boolean } = {},
): OverviewTrainIcon | undefined {
  const heightAt = sampler.elevationAt;
  const projectAt = (distance: number) => project(sampler.sample(distance).coordinate, heightAt?.(distance));
  const frontAltitude = heightAt?.(frontDistanceMeters);
  const position = sampler.trackPositionAt?.(frontDistanceMeters) ?? "unknown";
  const front = project(coordinate, frontAltitude);
  const margin = zoom > SIZE_BLEND_START ? MAX_LENGTH + 450 * 2 ** (zoom - 16) : MAX_LENGTH;
  if (front.clipped || front.x < -margin || front.y < -margin ||
      front.x > viewport.width + margin || front.y > viewport.height + margin) {
    return undefined;
  }
  if (pulse && zoom < PULSE_CAR_ZOOM) {
    const diameter = pulseHeadRadius(zoom, viewport) * 2;
    return { front, rear: front, angle: 0, carCount, bodyLength: 0, bodyWidth: diameter, frontOverhang: 0, position };
  }
  const behind = projectAt(frontDistanceMeters - 10);
  const ahead = projectAt(frontDistanceMeters + 10);
  const tangent = Math.atan2(ahead.y - behind.y, ahead.x - behind.x);
  let angle = tangent;
  const compactScale = viewport.width <= 560 ? .72 : 1;
  const symbolDetail = Math.max(0, Math.min(1, (zoom - 11.5) / 1.5));
  const carPixels = (0.8 + (CAR_PIXELS - 0.8) * symbolDetail) * compactScale;
  const cabPixels = (2 + (CAB_PIXELS - 2) * symbolDetail) * compactScale;
  let tail = carCount * carPixels;
  let frontOverhang = cabPixels;
  let bodyWidth = (3.6 + (BODY_WIDTH - 3.6) * symbolDetail) * compactScale;
  let cars: CarSegment[] | undefined;
  if (pulse || zoom > SIZE_BLEND_START) {
    const t = pulse ? 1 : Math.min(1, (zoom - SIZE_BLEND_START) / (DETAIL_START - SIZE_BLEND_START));
    const blend = t * t * (3 - 2 * t);
    const nose = projectAt(frontDistanceMeters + CAR_HALF_METERS);
    const end = projectAt(
      frontDistanceMeters - (carCount - 1) * SUBWAY_TRAIN_CAR_SPACING_METERS - CAR_HALF_METERS,
    );
    const length = Math.hypot(nose.x - end.x, nose.y - end.y);
    if (length > 0.1) {
      const physicalAngle = Math.atan2(nose.y - end.y, nose.x - end.x);
      const turn = Math.atan2(Math.sin(physicalAngle - angle), Math.cos(physicalAngle - angle));
      angle += blend * turn;
      const overhang = Math.min(length, Math.hypot(nose.x - front.x, nose.y - front.y));
      frontOverhang += blend * (overhang - frontOverhang);
      tail += blend * (length - overhang - tail);
      const heading = sampler.sample(frontDistanceMeters).headingRadians;
      const [lng, lat] = coordinate;
      const side = project([
        lng + Math.cos(heading) * CAR_HALF_WIDTH_METERS / (111320 * Math.cos(lat * Math.PI / 180)),
        lat - Math.sin(heading) * CAR_HALF_WIDTH_METERS / 111320,
      ], frontAltitude);
      const width = Math.max(1.5, 2 * Math.abs(
        (side.x - front.x) * Math.sin(physicalAngle) - (side.y - front.y) * Math.cos(physicalAngle),
      ));
      bodyWidth += blend * (width - bodyWidth);
      // 3D와 같은 차량 피치를 따라 각 차량의 양끝을 별도로 투영한다.
      const compactPitch = (carCount * carPixels + cabPixels) / carCount;
      const cos = Math.cos(tangent);
      const sin = Math.sin(tangent);
      const point = (distance: number, offset: number) => {
        const target = projectAt(distance);
        const x = front.x + cos * offset;
        const y = front.y + sin * offset;
        return { x: x + (target.x - x) * blend, y: y + (target.y - y) * blend };
      };
      cars = [];
      for (let i = 0; i < carCount; i++) {
        const center = frontDistanceMeters - i * SUBWAY_TRAIN_CAR_SPACING_METERS;
        cars.push({
          position: sampler.trackPositionAt?.(center) ?? "unknown",
          front: point(center + CAR_HALF_METERS, cabPixels - i * compactPitch),
          rear: point(center - CAR_HALF_METERS, cabPixels - (i + 1) * compactPitch),
        });
      }
    }
  }
  return {
    position,
    front,
    rear: { x: front.x - Math.cos(angle) * tail, y: front.y - Math.sin(angle) * tail },
    angle,
    carCount,
    bodyLength: tail + frontOverhang,
    bodyWidth,
    frontOverhang,
    symbolDetail,
    cars,
  };
}

export function drawOverviewTrainIcon(
  context: CanvasRenderingContext2D,
  icon: OverviewTrainIcon,
  { color, dwelling, opacity = 1, selected = false, departureGlow = 0 }:
    { color: string; dwelling: boolean; opacity?: number; selected?: boolean; departureGlow?: number },
) {
  if (icon.cars?.length) {
    drawOverviewCars(context, icon.cars, icon.bodyWidth, color, dwelling, opacity, selected);
    return;
  }
  const position = icon.position ?? "unknown";
  opacity *= trackContrast(position);
  const tail = icon.frontOverhang - icon.bodyLength;
  const carPixels = -tail / icon.carCount;
  context.save();
  context.globalAlpha = opacity;
  context.translate(icon.front.x, icon.front.y);
  context.rotate(icon.angle);
  context.scale(1, icon.bodyWidth / BODY_WIDTH);
  context.beginPath();
  context.roundRect(tail, -BODY_WIDTH / 2, icon.bodyLength, BODY_WIDTH, 2);
  const detail = icon.symbolDetail ?? 1;
  if (detail < 1) {
    context.strokeStyle = selected ? "#ffdfa1" : "#14251f";
    context.lineWidth = 1.5;
    context.stroke();
    context.fillStyle = color;
    context.fill();
    context.fillStyle = dwelling ? "#ffd394" : "#e2eee8";
    context.fillRect(icon.frontOverhang - 2.2, -1.8, 1.4, 3.6);
    if (detail === 0) {
      context.restore();
      return;
    }
    context.globalAlpha = opacity * detail;
  }
  context.strokeStyle = selected ? "#ffdfa1" : "#1a2028";
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = "#e1e5eb";
  context.fill();
  context.fillStyle = color;
  context.fillRect(tail + 1.4, 0.8, Math.max(0, icon.bodyLength - 2.8), 1.6);
  context.fillStyle = dwelling ? "#ffb65f" : "#273547";
  context.beginPath();
  for (let car = 0; car < icon.carCount; car++) {
    context.rect(tail + carPixels * (car + 0.2), -2, Math.min(3, carPixels * 0.58), 1.8);
  }
  context.fill();
  if (departureGlow > 0) {
    context.globalAlpha = opacity * departureGlow;
    context.fillStyle = "#ffda8b";
    context.fillRect(0.6, -1.5, 2, 3);
  }
  context.restore();
}

function drawOverviewCars(
  context: CanvasRenderingContext2D, cars: CarSegment[], width: number,
  color: string, dwelling: boolean, opacity: number, selected: boolean,
) {
  const fill = new Path2D();
  const stripes = new Path2D();
  const windows = new Path2D();
  const tunnelCars = new Path2D();
  const unknownCars = new Path2D();
  for (const { front, rear, position = "unknown" } of cars) {
    const length = Math.hypot(front.x - rear.x, front.y - rear.y);
    if (length < 0.2) continue;
    if (position === "underground" || position === "unknown") {
      const outline = position === "underground" ? tunnelCars : unknownCars;
      outline.moveTo(rear.x, rear.y);
      outline.lineTo(front.x, front.y);
      continue;
    }
    const cx = (front.x + rear.x) / 2;
    const cy = (front.y + rear.y) / 2;
    const angle = Math.atan2(front.y - rear.y, front.x - rear.x);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const matrix = new DOMMatrix([cos, sin, -sin, cos, cx, cy]);
    const halfLength = (length - Math.min(0.85, length * 0.12)) / 2;
    const car = new Path2D();
    car.roundRect(-halfLength, -width / 2, halfLength * 2, width, Math.min(1.4, width / 3));
    fill.addPath(car, matrix);
    const stripe = new Path2D();
    stripe.rect(-halfLength, width * 0.13, halfLength * 2, width * 0.2);
    stripes.addPath(stripe, matrix);
    const windowPath = new Path2D();
    windowPath.rect(-halfLength / 2, -width * 0.32, halfLength, width * 0.21);
    windows.addPath(windowPath, matrix);
  }
  context.save();
  context.globalAlpha = opacity;
  context.strokeStyle = selected ? "#ffdfa1" : "#1a2028";
  context.lineWidth = 0.8;
  context.stroke(fill);
  context.fillStyle = "#e1e5eb";
  context.fill(fill);
  context.fillStyle = color;
  context.fill(stripes);
  context.fillStyle = dwelling ? "#ffb65f" : "#273547";
  context.fill(windows);
  // 지하 열차는 어두운 배경에서도 지상 열차와 즉시 구분되도록 시안 틴트 투시(고스트) + 점선 윤곽으로 그린다.
  context.lineCap = "round";
  context.strokeStyle = "rgba(56, 189, 248, 0.22)";
  context.lineWidth = Math.max(3.6, width * 1.15);
  context.globalAlpha = opacity;
  context.stroke(tunnelCars);

  context.strokeStyle = selected ? "#ffdfa1" : "#7dd3fc";
  context.lineWidth = Math.max(2.0, width * 0.74);
  context.globalAlpha = opacity * 0.72;
  context.setLineDash([4.5, 3]);
  context.stroke(tunnelCars);

  context.strokeStyle = selected ? "#ffdfa1" : color;
  context.lineWidth = Math.max(1.2, width * 0.42);
  context.globalAlpha = opacity * 0.85;
  context.setLineDash([4.5, 3]);
  context.stroke(tunnelCars);
  context.setLineDash([]);

  context.strokeStyle = selected ? "#ffdfa1" : color;
  context.lineWidth = Math.max(1.5, width * 0.62);
  context.globalAlpha = opacity * trackContrast("unknown");
  context.stroke(unknownCars);
  context.restore();
}
