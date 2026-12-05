import { describe, expect, it } from "vitest";
import { BusNetwork, type PackedBusNetwork } from "./bus-network";
import { departures, prepareBusPaths } from "./bus-motion";

const fixture: PackedBusNetwork = { version:1, stops: [[1,"A","",12700000,3750000],[2,"B","",12702000,3750000]],
  patterns:[[0,1,"1","간선",[[10,300,1380],[null,1380,60],null],[3,7]]] };
function prepared() {
  const net = new BusNetwork(fixture);
  net.attachShapes({version:1,networkPatterns:1,networkSha256:"",shapes:[[0,[12700000,3750000,1000,400,1000,-400],[0,2]]]});
  return prepareBusPaths(net);
}
describe("배차 기반 버스", () => {
  it("도로 꼭짓점과 누적 거리로 경로를 만들고 유형별 엔진 속도를 쓴다", () => {
    const {vertices, routes} = prepared();
    expect(vertices[6]).toBeGreaterThan(0);
    expect(routes[0].to).toBeCloseTo(vertices[10]);
    expect(routes[0].speed).toBeCloseTo(17.3/3.6);
  });
  it("요일별 배차와 막차, 다음날로 넘어가는 운행창, 운휴를 구분한다", () => {
    const route = prepared().routes[0];
    expect(departures(route,"DAY")).toMatchObject({start:18000,end:82800,interval:600});
    expect(departures(route,"SAT")).toMatchObject({end:90000,interval:14.4*60});
    expect(departures(route,"END")).toBeUndefined();
  });
  it("도로 미매칭 패턴도 배경 노선망에 포함하되 광역 차량은 도로 자료에만 올린다", () => {
    const paths = prepareBusPaths(new BusNetwork(fixture));
    expect(paths.roads.length).toBeGreaterThan(0);
    expect(paths.routes).toHaveLength(0);
  });
});
