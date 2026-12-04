import type { ModeComparison } from "./travel-access";
import type { TravelNetwork } from "./travel-network";
import { findTravelRoute, type TravelEndpoint } from "./travel-route";

// PR A 연동 전에는 기존 엔진의 결과만 제공한다. 다수단 예시는 테스트에만 둔다.
export function compareAvailableModes(network: TravelNetwork, origin: TravelEndpoint, destination: TravelEndpoint): ModeComparison[] {
  return [{ mode: "auto", route: findTravelRoute(network, origin, destination) }];
}
