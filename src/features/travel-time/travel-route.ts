import {
  ACCESS_MODES, estimateAccessLeg, haversineMeters, stationConnections, walkSeconds,
  type AccessLeg, type AccessMode, type StationConnection,
} from "./travel-access";
import type { Coordinate } from "./travel-time-data";
import { getBusNetwork } from "./load-bus-network";
import { MinHeap } from "./min-heap";
import { streetKey, type StreetPaths } from "./street-data";
import { TRAVEL_PARAMETERS } from "./travel-time-parameters";
import type { TransferRule, TravelNetwork } from "./travel-network";
export {  nearbyComplexes,  type AccessMode } from "./travel-access";

export type TravelEndpoint =
  | { kind: "station"; complex: string }
  | { kind: "point"; coordinate: Coordinate; label?: string };

/** 역 밖 구간에 허용하는 수단. 버스·따릉이 등의 내부 보행은 해당 수단의 시간에 포함한다. */
export interface TravelOptions { modes: AccessMode[] }
export interface AccessComparison { mode: AccessMode | "auto" | "transit" | "car-only"; route: TravelRoute | null }

export const BREAKDOWN_KEYS = [
  "walkAccess", "entry", "wait", "ride", "transferWalk", "transferWait", "exit", "walkEgress",
] as const;
export type BreakdownKey = (typeof BREAKDOWN_KEYS)[number];
export type Breakdown = Record<BreakdownKey, number>;

export const BREAKDOWN_LABELS: Record<BreakdownKey, string> = {
  walkAccess: "출발지 이동",
  entry: "진입",
  wait: "대기",
  ride: "탑승",
  transferWalk: "환승보행",
  transferWait: "환승대기",
  exit: "진출",
  walkEgress: "도착지 이동",
};

export type RouteLeg =
  | AccessLeg
  | {
    kind: "ride";
    service: string;
    /** 직결 운행으로 이어 탄 노선까지 포함한 계통 목록 */
    services: string[];
    fromPlatform: string;
    toPlatform: string;
    waitSeconds: number;
    assumedWait: boolean;
    assumedRide: boolean;
    express?: boolean;
    seconds: number;
    stops: number;
    approxMeters: number;
    path: Coordinate[];
  }
  | { kind: "transfer"; at: string; fromPlatform: string; toPlatform: string; seconds: number; rule: TransferRule };

export interface TravelRoute {
  totalSeconds: number;
  breakdown: Breakdown;
  legs: RouteLeg[];
  originComplex?: string;
  destinationComplex?: string;
}

type EdgeKind = "entry" | "wait" | "dwell" | "transfer" | "walk-transfer" | "exit";

interface Edge {
  to: string;
  cost: number;
  kind: EdgeKind;
  run?: number;
  rule?: TransferRule;
}

/** 대기시간 = 배차간격 × 0.5 (도시철도 관행) */
export function waitSeconds(headwaySeconds: number) {
  return headwaySeconds * TRAVEL_PARAMETERS.waitRatio.value;
}

interface RailStep { from: string; edge: Edge }
interface RailLabel {
  cost: number;
  node: string;
  start: StationConnection;
  previous?: RailLabel;
  edge?: Edge;
}

function walkTransferSeconds(from: Coordinate, to: Coordinate, straightMeters: number, streets?: StreetPaths) {
  const street = streets?.[streetKey("walk", from, to)];
  if (street?.length) {
    const meters = [from, ...street, to].reduce((sum, point, i, all) =>
      i ? sum + haversineMeters(all[i - 1], point) : sum, 0);
    return meters / TRAVEL_PARAMETERS.walkSpeed.value;
  }
  return walkSeconds(straightMeters);
}

function walkTransferLeg(
  network: TravelNetwork, fromComplexId: string, toComplexId: string, role: AccessLeg["role"], streets?: StreetPaths,
): AccessLeg {
  const from = network.complexes.get(fromComplexId)!;
  const to = network.complexes.get(toComplexId)!;
  const leg = estimateAccessLeg("walk", role, from.coordinate, to.coordinate, to.name, network.band.day, undefined, network.band.hour, streets)!;
  return role === "transfer" || role === "direct" ? { ...leg, fromName: from.name } : leg;
}

// 역 사이 간선은 접근 수단과 무관하므로 후보 역들의 탐색에서 공유한다.
function railEdges(network: TravelNetwork, streets?: StreetPaths) {
  const cached = new Map<string, Edge[]>();
  function build(node: string): Edge[] {
    const type = node[0];
    const key = node.slice(2);
    if (type === "g" || type === "w") {
      const complex = network.complexes.get(key)!;
      const edges: Edge[] = complex.platforms.map(platform => ({ to: `p:${platform}`, cost: TRAVEL_PARAMETERS.entry.value, kind: "entry" }));
      // w: 노드는 역 밖 도보·접근 수단 직후의 게이트 밖이라 연쇄 도보 환승을 허용하지 않는다.
      if (type === "g") {
        for (const link of network.walkTransfers.get(key) ?? []) {
          const target = network.complexes.get(link.to);
          if (!target) continue;
          edges.push({
            to: `w:${link.to}`,
            cost: walkTransferSeconds(complex.coordinate, target.coordinate, link.meters, streets),
            kind: "walk-transfer",
          });
        }
      }
      return edges;
    }
    if (type === "p") {
      return (network.runsFrom.get(key) ?? []).map(index => {
        const run = network.runs[index];
        return { to: `r:${index}`, cost: waitSeconds(run.headwaySeconds), kind: "wait", run: index };
      });
    }
    const index = Number(key);
    const run = network.runs[index];
    const arrived = network.platforms.get(run.to)!;
    const edges: Edge[] = (network.continuations.get(index) ?? []).map(next => ({
      to: `r:${next}`,
      cost: run.dwellSeconds + network.runs[next].seconds,
      kind: "dwell",
      run: next,
    }));
    edges.push({ to: `g:${arrived.complex}`, cost: TRAVEL_PARAMETERS.exit.value, kind: "exit" });
    const sameSeconds = network.sameStationSeconds.get(run.to);
    edges.push(sameSeconds === undefined
      ? { to: `p:${run.to}`, cost: TRAVEL_PARAMETERS.sameStationTransfer.value, kind: "transfer", rule: "same" }
      : { to: `p:${run.to}`, cost: sameSeconds, kind: "transfer", rule: "same-csv" });
    for (const transfer of network.transfers.get(run.to) ?? []) {
      edges.push({ to: `p:${transfer.to}`, cost: transfer.seconds, kind: "transfer", rule: transfer.rule });
    }
    return edges;
  }
  return (node: string) => {
    let edges = cached.get(node);
    if (!edges) {
      edges = build(node);
      cached.set(node, edges);
    }
    return edges;
  };
}

function railSteps(label: RailLabel) {
  const steps: RailStep[] = [];
  while (label.previous && label.edge) {
    steps.push({ from: label.previous.node, edge: label.edge });
    label = label.previous;
  }
  return steps.reverse();
}

// 접근 수단별 다중 출발점 다익스트라. 같은 역 경유가 금지된 조합에는 두 번째로 빠른
// 다른 출발역이 필요하다. 역이 겹치지 않는 탐색은 노드마다 최단 경로 하나만 보관한다.
function railPaths(network: TravelNetwork, edgesFrom: (node: string) => Edge[],
  starts: StationConnection[], endComplexes: Set<string>, walkArrivalAllowed: Set<string>, distinctAt: Set<string>) {
  const remaining = new Set(endComplexes);
  const settled = new Map<string, RailLabel[]>();
  const heap = new MinHeap<RailLabel>();
  const limit = distinctAt.size && starts.length > 1 ? 2 : 1;
  // 역 밖 접근 수단을 탄 출발역은 w: 노드로 시작해 철도 탑승 전 연쇄 도보를 막는다.
  for (const start of starts) {
    const startNode = `${start.leg ? "w" : "g"}:${start.complex.id}`;
    heap.push({ cost: start.leg?.seconds ?? 0, node: startNode, start });
  }
  while (heap.size && remaining.size) {
    const label = heap.pop();
    const { node, cost, start } = label;
    const labels = settled.get(node);
    if (labels) {
      if (labels.length === limit || labels[0].start === start) continue;
      labels.push(label);
    } else {
      settled.set(node, [label]);
    }
    const type = node[0];
    const complexId = node.slice(2);
    const isTarget = (type === "g" && endComplexes.has(complexId)) || (type === "w" && walkArrivalAllowed.has(complexId));
    if (isTarget && (limit === 1 || !distinctAt.has(complexId) || complexId !== start.complex.id || labels)) {
      remaining.delete(complexId);
    }
    if (!remaining.size) break;
    for (const edge of edgesFrom(node)) {
      const known = settled.get(edge.to);
      if (known && (known.length === limit || known[0].start === start)) continue;
      let edgeCost = edge.cost;
      // 승차(wait) 간선은 대기 뒤 첫 구간 주행시간까지 포함한다.
      if (edge.kind === "wait") edgeCost += network.runs[edge.run!].seconds;
      heap.push({ node: edge.to, cost: cost + edgeCost, start, previous: label, edge });
    }
  }
  return settled;
}

function connections(
  network: TravelNetwork, endpoint: TravelEndpoint, role: "access" | "egress", modes: readonly AccessMode[],
  buses: ReturnType<typeof getBusNetwork>, streets?: StreetPaths,
): StationConnection[] {
  if (endpoint.kind === "point") return stationConnections(network, endpoint.coordinate, role, modes, buses, streets);
  const complex = network.complexes.get(endpoint.complex);
  if (!complex) return [];
  const result: StationConnection[] = [{ complex }];
  if (modes.includes("bus") && buses) {
    for (const connection of stationConnections(network, complex.coordinate, role, ["bus"], buses, streets)) {
      if (connection.complex.id !== complex.id) result.push(connection);
    }
  }
  return result;
}

type Choice = { seconds: number; route: () => TravelRoute };
type ComparisonMode = AccessComparison["mode"];

function routeChoices(
  network: TravelNetwork, origin: TravelEndpoint, destination: TravelEndpoint, modes: readonly AccessMode[],
  buses = getBusNetwork(), streets?: StreetPaths,
) {
  const choices = new Map<ComparisonMode, Choice>();
  const consider = (mode: ComparisonMode, seconds: number, route: () => TravelRoute) => {
    if (seconds < (choices.get(mode)?.seconds ?? Infinity)) choices.set(mode, { seconds, route });
  };
  const coordinate = (endpoint: TravelEndpoint) => endpoint.kind === "point"
    ? endpoint.coordinate : network.complexes.get(endpoint.complex)?.coordinate;
  const from = coordinate(origin);
  const to = coordinate(destination);
  if (!from || !to) return choices;

  function direct(mode: "walk" | "car" | "bus", leg: AccessLeg | null) {
    if (!leg) return;
    const route = () => summarizeRoute(network, [], leg);
    consider(mode === "car" ? "car-only" : mode, leg.seconds, route);
    if (mode === "walk" || mode === "bus") consider("transit", leg.seconds, route);
    consider("auto", leg.seconds, route);
  }
  if (origin.kind === "point" && destination.kind === "point" && modes.includes("walk")
    && haversineMeters(from, to) <= TRAVEL_PARAMETERS.accessRadius.value) {
    direct("walk", estimateAccessLeg("walk", "direct", from, to, "목적지", network.band.day, buses, network.band.hour, streets));
  }
  if (modes.includes("car")) direct("car", estimateAccessLeg("car", "direct", from, to, "목적지", network.band.day, buses, network.band.hour, streets));
  if (modes.includes("bus")) direct("bus", estimateAccessLeg("bus", "direct", from, to, "목적지", network.band.day, buses, network.band.hour));

  const starts = connections(network, origin, "access", modes, buses, streets);
  const ends = connections(network, destination, "egress", modes, buses, streets);
  const endComplexes = new Set(ends.map(end => end.complex.id));
  const walkArrivalAllowed = new Set(ends.filter(end => !end.leg).map(end => end.complex.id));
  const edgesFrom = railEdges(network, streets);
  const groups = new Map<AccessMode, StationConnection[]>();
  for (const start of starts) {
    const mode = start.leg?.mode ?? "walk";
    const group = groups.get(mode);
    if (group) group.push(start);
    else groups.set(mode, [start]);
  }
  for (const [first, group] of groups) {
    const startIds = new Set(group.map(s => s.complex.id));
    const needsRail = (end: StationConnection) => first === "car" ||
      Boolean(end.leg && (first !== "walk" || (origin.kind === "point" && end.leg.mode !== "walk")));
    const distinctAt = new Set(ends.filter(end => needsRail(end) && startIds.has(end.complex.id)).map(end => end.complex.id));
    const tree = railPaths(network, edgesFrom, group, endComplexes, walkArrivalAllowed, distinctAt);
    for (const end of ends) {
      const last = end.leg?.mode ?? "walk";
      const candidates = end.leg
        ? (tree.get(`g:${end.complex.id}`) ?? [])
        : [...(tree.get(`g:${end.complex.id}`) ?? []), ...(tree.get(`w:${end.complex.id}`) ?? [])];
      const valid = candidates.filter(item => item.start.complex.id !== end.complex.id || !needsRail(end));
      if (!valid.length) continue;
      const label = valid.reduce((best, item) => item.cost < best.cost ? item : best);
      const seconds = label.cost + (end.leg?.seconds ?? 0);
      const route = () => summarizeRoute(network, railSteps(label), label.start.leg, end.leg, label.start.complex.id, end.complex.id, streets);
      consider("auto", seconds, route);
      if ((first === "walk" || first === "bus") && (last === "walk" || last === "bus")) {
        consider("transit", seconds, route);
      }
      // 환승주차는 출발 쪽에만 적용한다. 나머지 수단별 행에는 반대쪽의 도보를 조합한다.
      if (first === "car" || first === last || last === "walk") consider(first, seconds, route);
      else if (first === "walk") consider(last, seconds, route);
    }
  }
  return choices;
}

export function findTravelRoute(
  network: TravelNetwork, origin: TravelEndpoint, destination: TravelEndpoint, options?: TravelOptions,
): TravelRoute | null {
  // 두 역을 직접 지정하는 기존 호출은 두 게이트 사이 철도 여정이다.
  const modes = !options && origin.kind === "station" && destination.kind === "station"
    ? ["walk"] as const : options?.modes ?? ACCESS_MODES;
  return routeChoices(network, origin, destination, modes).get("auto")?.route() ?? null;
}

/** auto는 단독 주행과 혼합 여정을 포함한 최단, transit은 버스·지하철·도보 대중교통 통합 최단, car는 환승주차, car-only는 단독 주행이다. */
export function compareAccessModes(
  network: TravelNetwork, origin: TravelEndpoint, destination: TravelEndpoint, buses = getBusNetwork(), streets?: StreetPaths,
): AccessComparison[] {
  const choices = routeChoices(network, origin, destination, ACCESS_MODES, buses, streets);
  return (["auto", "transit", ...ACCESS_MODES, "car-only"] as const).map(mode => ({
    mode, route: choices.get(mode)?.route() ?? null,
  }));
}

function summarizeRoute(
  network: TravelNetwork, steps: RailStep[], access?: AccessLeg, egress?: AccessLeg,
  originComplex?: string, destinationComplex?: string, streets?: StreetPaths,
): TravelRoute {
  const breakdown = Object.fromEntries(BREAKDOWN_KEYS.map(key => [key, 0])) as Breakdown;
  const legs: RouteLeg[] = [];
  let rode = false;
  let pendingWait = 0;
  if (access) {
    breakdown.walkAccess = access.seconds;
    if (access.seconds || access.role === "direct") legs.push(access);
  }

  for (const [stepIndex, { from, edge }] of steps.entries()) {
    switch (edge.kind) {
      case "entry":
        breakdown.entry += edge.cost;
        break;
      case "exit":
        breakdown.exit += edge.cost;
        break;
      case "walk-transfer": {
        const hasLaterRide = steps.slice(stepIndex + 1).some(step => step.edge.kind === "wait");
        const role: AccessLeg["role"] = rode
          ? (hasLaterRide ? "transfer" : "egress")
          : (hasLaterRide ? "access" : "direct");
        const leg = walkTransferLeg(network, from.slice(2), edge.to.slice(2), role, streets);
        if (role === "transfer") breakdown.transferWalk += leg.seconds;
        else if (role === "egress") breakdown.walkEgress += leg.seconds;
        else breakdown.walkAccess += leg.seconds;
        legs.push(leg);
        break;
      }
      case "transfer": {
        breakdown.transferWalk += edge.cost;
        const run = network.runs[Number(from.slice(2))];
        const toPlatform = edge.to.slice(2);
        legs.push({
          kind: "transfer",
          at: network.complexes.get(network.platforms.get(toPlatform)!.complex)!.name,
          fromPlatform: run.to,
          toPlatform,
          seconds: edge.cost,
          rule: edge.rule!,
        });
        break;
      }
      case "wait": {
        const wait = edge.cost;
        if (rode) breakdown.transferWait += wait;
        else breakdown.wait += wait;
        pendingWait = wait;
        const run = network.runs[edge.run!];
        breakdown.ride += run.seconds;
        legs.push({
          kind: "ride",
          service: run.service,
          services: [run.service],
          fromPlatform: run.from,
          toPlatform: run.to,
          waitSeconds: pendingWait,
          assumedWait: Boolean(run.assumedHeadway),
          assumedRide: Boolean(run.assumedSpeed),
          express: Boolean(run.express),
          seconds: run.seconds,
          stops: 1,
          approxMeters: run.approxMeters,
          path: [...run.path],
        });
        rode = true;
        break;
      }
      case "dwell": {
        const run = network.runs[edge.run!];
        breakdown.ride += edge.cost;
        const leg = legs.at(-1);
        if (leg?.kind === "ride") {
          leg.toPlatform = run.to;
          leg.assumedRide ||= Boolean(run.assumedSpeed);
          leg.express = Boolean(leg.express || run.express);
          if (!leg.services.includes(run.service)) leg.services.push(run.service);
          leg.seconds += edge.cost;
          leg.stops += 1;
          leg.approxMeters += run.approxMeters;
          leg.path.push(...run.path.slice(1));
        }
        break;
      }
    }
  }
  if (egress) {
    breakdown.walkEgress = egress.seconds;
    if (egress.seconds) legs.push(egress);
  }
  // 같은 승강장에서 다시 같은 계통을 타는 0초 환승은 리스트에서 숨긴다.
  const visibleLegs = legs.filter(leg => !(leg.kind === "transfer" && leg.seconds === 0 && leg.fromPlatform === leg.toPlatform));
  const totalSeconds = BREAKDOWN_KEYS.reduce((sum, key) => sum + breakdown[key], 0);
  return { totalSeconds, breakdown, legs: visibleLegs, originComplex, destinationComplex };
}
