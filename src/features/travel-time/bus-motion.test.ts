import { describe, expect, it } from "vitest";
import { BusNetwork, type PackedBusNetwork } from "./bus-network";
import { departures, prepareBusPaths, sampleBusPose, smoothBusRouteCoordinates, visitActiveBuses } from "./bus-motion";
import { Matrix4, Vector3 } from "three";
import { busMatrix, createBusGeometry } from "./bus-model";
import { busBodyForRoute, busDimensions, type BusBody } from "./bus-body-types";

const fixture: PackedBusNetwork = { version:1, stops: [[1,"A","",12700000,3750000],[2,"B","",12702000,3750000]],
  patterns:[[0,1,"1","간선",[[10,300,1380],[null,1380,60],null],[3,7]]] };
function prepared() {
  const net = new BusNetwork(fixture);
  net.attachShapes({version:1,networkPatterns:1,networkSha256:"",shapes:[[0,[12700000,3750000,1000,400,1000,-400],[0,2]]]});
  return prepareBusPaths(net);
}
describe("배차 기반 버스", () => {
  it("공식 노선 유형으로 차체를 선택하고 원본 번호는 그대로 유지한다", () => {
    for (const type of ["간선","지선","일반","순환","미분류"]) expect(busBodyForRoute(type)).toBe("city");
    for (const type of ["좌석","광역","광역급행","직행좌석","시외","시외버스"]) expect(busBodyForRoute(type)).toBe("coach");
    expect(busBodyForRoute("마을")).toBe("village");
    expect(busBodyForRoute("공항")).toBe("airport");
    expect(busBodyForRoute("한강")).toBe("ferry");
    for (const [number,type] of [["성동02","마을"],["M5443","광역급행"],["6001","공항"]]) {
      const net=new BusNetwork({...fixture,patterns:[[0,1,number,type,fixture.patterns[0][4],[3,7]]]});
      net.attachShapes({version:1,networkPatterns:1,networkSha256:"",shapes:[[0,[12700000,3750000,2000,0],[0,1]]]});
      expect(prepareBusPaths(net).routes[0]).toMatchObject({body:busBodyForRoute(type),routeName:number});
    }
  });
  it("유형별 차체의 번호판은 전면 한 장만 사용하며 진행 방향을 향한다", () => {
    for (const kind of Object.keys(busDimensions) as BusBody[]) {
      const mesh=createBusGeometry(kind);
      try {
        mesh.body.computeBoundingBox();
        const box=mesh.body.boundingBox!;
        expect(Math.abs(box.max.x-box.min.x-busDimensions[kind].length)).toBeLessThan(1);
        expect(box.min.z).toBeGreaterThanOrEqual(-.001);
        const normals=mesh.signs.getAttribute("normal");
        expect(normals.count).toBe(6);
        expect(normals.getX(0)).toBeGreaterThan(.8);
      } finally { Object.values(mesh).forEach(part=>part.dispose()); }
    }
  });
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

  it("차량 앞쪽은 앞으로 이동한 도로 지점을 향하고 지붕은 양방향 모두 지면 위에 있다", () => {
    const paths=prepared(), route=paths.routes[0], matrix=new Matrix4();
    for (const distance of [20,paths.vertices[6]+20]) {
      const pose=sampleBusPose(paths.vertices,route,distance);
      const next=sampleBusPose(paths.vertices,route,distance+1);
      for (const sign of [-1,1]) {
        busMatrix(matrix,{...pose,dx:sign*pose.dx,dy:sign*pose.dy},1);
        const front=new Vector3(1,0,0).transformDirection(matrix);
        const forward=new Vector3(sign*(next.x-pose.x),-sign*(next.y-pose.y),0).normalize();
        expect(front.dot(forward)).toBeCloseTo(1,6);
        expect(new Vector3(0,0,1).transformDirection(matrix).z).toBe(1);
        expect(matrix.determinant()).toBeCloseTo(1,6);
      }
    }
    const geometry=createBusGeometry();
    try {
      geometry.detail.computeBoundingBox();
      expect(geometry.detail.boundingBox!.min.z).toBeCloseTo(0,5);
      expect(geometry.detail.boundingBox!.max.z).toBeGreaterThan(3);
    } finally { Object.values(geometry).forEach(part=>part.dispose()); }
  });

  it("승하차 구간만 보아도 선택한 차량의 번호와 원래 방향의 행선지를 표시한다", () => {
    const net=new BusNetwork({version:1,stops:[
      [1,"기점","",12700000,3750000],[2,"중간","",12701000,3750000],[3,"종점","",12702000,3750000],
    ],patterns:[
      [0,123,"271","간선",[[10,300,1380],null,null],[3,7,11]],
      [0,123,"271","간선",[[10,300,1380],null,null],[11,7,3]],
    ]});
    const downstream = net.search([127,37.5],false,"DAY",8)([127.01,37.5])!.ride;
    const partial = prepareBusPaths(net,[downstream]);
    expect(downstream.alight.name).toBe("중간");
    expect(partial.routes[0]).toMatchObject({routeName:"271",destination:"종점"});
    const displayed:string[]=[];
    visitActiveBuses(partial,5*3600+10,"DAY",partial.routes[0].bounds,route=>displayed.push(route.routeName));
    expect(displayed).toEqual(["271"]);
    expect([...net.vehiclePaths()].map(p=>p.destination)).toEqual(["종점","기점"]);
    const outbound=net.direction(partial.routes[0].patternIndex)!;
    expect(outbound.stops.map(s=>s.name)).toEqual(["기점","중간","종점"]);
    expect(outbound.approximate).toBe(true);
    expect(net.direction(1)!.stops.map(s=>s.name)).toEqual(["종점","중간","기점"]);
    expect(net.direction(-1)).toBeNull();
  });

  it("활성 방향의 도로는 승차한 구간 뒤의 정류장까지 따라가고 비여객 경유점은 목록에서 뺀다", () => {
    const net=new BusNetwork({version:1,stops:[
      [1,"기점","",12700000,3750000],[2,"통과","",12700500,3750100],[3,"종점","",12701000,3750000],
    ],patterns:[[0,1,"707","간선",[[10,300,1380],null,null],[3,4,11]]]});
    net.attachShapes({version:1,networkPatterns:1,networkSha256:"",shapes:[[0,[12700000,3750000,500,100,500,-100],[0,1,2]]]});
    const direction=net.direction(0)!;
    expect(direction.stops.map(s=>s.name)).toEqual(["기점","종점"]);
    expect(direction.path).toEqual([[127,37.5],[127.005,37.501],[127.01,37.5]]);
    expect(direction.approximate).toBe(false);
  });

  it("꺾이는 코너에서 버스가 2차 베지에 호로 부드럽게 회전하고 노선선도 둥글려진다", () => {
    const net = new BusNetwork(fixture);
    net.attachShapes({
      version: 1,
      networkPatterns: 1,
      networkSha256: "",
      shapes: [[0, [12700000, 3750000, 1000, 0, 0, 1000], [0, 2]]],
    });
    const paths = prepareBusPaths(net);
    const route = paths.routes[0];
    const cornerDist = paths.vertices[6];
    const before = sampleBusPose(paths.vertices, route, cornerDist - 6);
    const atCorner = sampleBusPose(paths.vertices, route, cornerDist);
    const after = sampleBusPose(paths.vertices, route, cornerDist + 6);
    // 꼭짓점을 정확히 찍고 팍 꺾이지 않고 안쪽 곡선 호를 그리며 방향이 점진적으로 회전한다.
    const angle = (p: { dx: number; dy: number }) => Math.atan2(p.dy, p.dx);
    expect(Math.abs(atCorner.x - paths.vertices[4]) + Math.abs(atCorner.y - paths.vertices[5])).toBeGreaterThan(1);
    expect(Math.abs(angle(atCorner) - angle(before))).toBeGreaterThan(0.1);
    expect(Math.abs(angle(after) - angle(atCorner))).toBeGreaterThan(0.1);
    const smoothed = smoothBusRouteCoordinates([[127, 37.5], [127.01, 37.5], [127.01, 37.51]]);
    expect(smoothed.length).toBeGreaterThan(3);
  });
});
