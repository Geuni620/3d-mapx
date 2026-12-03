import { describe, expect, it } from "vitest";
import { DISTRICTS, districtList, districtOverview, railBounds, railProjects } from "./atlas-data";
import { FACILITIES, stationFacilities, STRUCTURES, visibleFacilities } from "../subway/station-facilities";
import { SEOUL_SUBWAY_OSM_NETWORK } from "../subway/osm-subway-network";
import { capitalStations } from "../subway/capital-network";

describe("수도권 개발계획 자료", () => {
  it("사업번호별 계획인구와 고시문 미기재를 보존한다",()=>{
    expect(districtList.find(d=>d.id==="41360MX2019001")?.plannedPopulation).toBe(155184);
    expect(districtList.find(d=>d.id==="41281KL2006002")?.plannedPopulation).toBeNull();
    expect(districtList.every(d=>d.plannedPopulation===null || (Number.isInteger(d.plannedPopulation) && d.plannedPopulation>=0))).toBe(true);
  });
  it("경계가 없는 지구도 목록에 남기고 지정취소 사업은 제외한다", () => {
    expect(new Set(districtList.map(d => d.id)).size).toBe(districtList.length);
    expect(districtList.every(d => d.stage !== "준공" && d.stage !== "지정취소")).toBe(true);
    expect(DISTRICTS.missing.every(d => !d.bounds && !d.center)).toBe(true);
    expect(districtList.find(d => d.id === "41480KH2007003")?.kind).toBe("택지개발");
    expect(districtList.find(d => d.id === "41360MX2019001")?.kind).toBe("공공주택");
  });
  it("대표점은 해당 지구의 수도권 경위도 범위 안에 있다", () => {
    for (const { properties: p } of DISTRICTS.features) {
      const [x, y] = p.center!, [w, s, e, n] = p.bounds!;
      expect(w >= districtOverview[0] && s >= districtOverview[1] && e <= districtOverview[2] && n <= districtOverview[3]).toBe(true);
      expect(w > 124 && e < 130 && s > 35 && n < 39 && x >= w && x <= e && y >= s && y <= n).toBe(true);
    }
  });
  it("선형 미확보 노선은 확인된 역만 표시하거나 자료 목록에 남긴다", () => {
    const ui = railProjects.find(p => p.id === "ui-banghak")!;
    expect(ui.paths).toEqual([]);
    expect(ui.points.map(s => s.name)).toEqual(["솔밭공원", "방학"]);
    expect(railBounds(ui)).toBeDefined();
    expect(railBounds(railProjects.find(p => p.id === "GOYANG_EP")!)).toBeDefined();
    const changneung=railProjects.find(p=>p.id==="gtxa-changneung")!;
    expect(changneung.stage).toBe("공사 중");
    expect(changneung.points).toHaveLength(1);
    expect(railProjects.find(p=>p.id==="gtxa-pyeongtaek")?.paths).toEqual([]);
    const goyang=railProjects.find(p=>p.id==="GOYANG_EP")!;
    expect(goyang.stage).toBe("실시설계");
    expect(goyang.points.map(s=>s.name)).toEqual(["새절","창릉","화정"]);
    expect(railProjects).toHaveLength(25);
  });
});

describe("호선별 여객시설 연결", () => {
  const stations = SEOUL_SUBWAY_OSM_NETWORK.stations;
  it("공유 시설은 지도에 한 번만 올라가고 원본 역 ID로 조회된다", () => {
    const ids = new Set(stations.map(s => s.osmNodeId));
    const allIds = new Set(capitalStations.map(s=>s.id));
    expect(FACILITIES.features.every(f => (f.properties.stations.length || f.properties.regional?.length) &&
      f.properties.stations.every(id => ids.has(id)) && (f.properties.regional ?? []).every(id=>allIds.has(id)))).toBe(true);
    expect(visibleFacilities(capitalStations).features).toHaveLength(FACILITIES.features.length);
    expect(visibleFacilities([]).features).toEqual([]);
  });
  it("교차하는 두 호선의 심도와 고가 승강장 높이 부호를 보존한다", () => {
    const station = (line: number, name: string) => stations.find(s => s.name === name && s.lineNumber === line)!.id;
    expect(STRUCTURES[station(2, "당산")]?.depth).toBe(-11.27);
    expect(STRUCTURES[station(2, "합정")]?.floor).toBe("B2");
    expect(STRUCTURES[station(6, "합정")]?.floor).toBe("B4");
    expect(stationFacilities(station(2, "당산")).filter(f => f.properties.kind === "platform")).toHaveLength(2);
  });
});
