import { describe,expect,it } from "vitest";
import { readFileSync } from "node:fs";
import { capitalStations, initialCapitalSelection, KORAIL_REGISTRY, lineGeometry, operatingLineById, operatingLines } from "./capital-network";
import { REGIONAL_LINES, REGIONAL_TIMINGS } from "../travel-time/travel-regional";
import { FACILITIES, facilityStationIds, stationFacilities } from "./station-facilities";
import { siteForPhoto, stationSites } from "./station-sites";
import { stationPhotos } from "./station-photographs";
import incheonExits from "./data/incheon-entrances.json";
import { stationArea } from "./station-area";

describe("수도권 전철의 일반 지도와 운행망",()=>{
  it("전체 시점은 공개 시설을 모두 포함하고 출구 위치와 관찰된 외관을 구분한다",()=>{
    const areas=capitalStations.map(stationArea);
    for (const area of areas) {
      const [w,s,e,n]=area.bounds;
      expect([w,s,e,n].every(Number.isFinite)).toBe(true);
      for (const f of area.facilities) {
        const g=f.geometry;
        const points=g.type==="Point" ? [g.coordinates] : g.type==="Polygon" ? g.coordinates.flat() : g.coordinates;
        expect(points.every(([lon,lat])=>lon>=w && lon<=e && lat>=s && lat<=n)).toBe(true);
      }
    }
    const byId=new Map(areas.map(a=>[a.station.id,a]));
    expect(byId.get("IC2:가정")?.hasShape).toBe(false);
    expect(byId.get("GTXA:구성")?.hasShape).toBe(true);
    expect(byId.get("osm-node-6036161689")?.elevation).toBeCloseTo(-18.09);
    expect(byId.get("osm-node-6033312681")?.elevation).toBeCloseTo(11.27);
    expect(byId.get("osm-node-5937884688")?.section).toMatchObject({hall:5829,platform:1892,layout:"섬식",depth:12.16});
  });
  it("24개 여객 노선의 호선별 역과 코레일 등록 구간을 빠짐없이 연결한다",()=>{
    const ids=new Set(capitalStations.map(s=>s.id));
    expect(operatingLines).toHaveLength(24);
    expect(ids.size).toBe(800);
    expect(ids.size).toBe(capitalStations.length);
    expect(Object.keys(KORAIL_REGISTRY.sections)).toHaveLength(12);
    const rows=Object.values(KORAIL_REGISTRY.sections).flat();
    expect(rows).toHaveLength(303);
    expect(rows.every(id=>ids.has(id))).toBe(true);
    const operatorRows=Object.values(KORAIL_REGISTRY.operators).flat();
    expect(operatorRows).toHaveLength(791);
    expect(new Set(operatorRows).size).toBe(786);
    expect(operatorRows.every(id=>ids.has(id))).toBe(true);
    expect(operatingLineById.get("1")!.stations.map(s=>s.name)).toEqual(expect.arrayContaining(["광명","서동탄","연천","신창","인천"]));
    expect(operatingLineById.get("GJ")!.limitedPaths).toHaveLength(1);
  });
  it("GTX-A 남북 구간을 연결하지 않고 성남역을 남부 양방향에 포함한다",()=>{
    const line=REGIONAL_LINES.find(l=>l.id==="GTXA")!;
    expect(line.stations).toHaveLength(9);
    expect(line.services.map(s=>s.stops.length).sort()).toEqual([4,4,5,5]);
    for (const s of line.services.filter(service=>service.stops.includes("GTXA:동탄"))) expect(s.stops).toContain("GTXA:성남");
    expect(line.runs.some(r=>r.from==="GTXA:수서" && r.to==="GTXA:성남")).toBe(true);
    expect(line.runs.some(r=>r.from==="GTXA:서울역" && r.to==="GTXA:수서")).toBe(false);
    expect(lineGeometry([operatingLineById.get("GTXA")!]).features).toHaveLength(7);
    expect(REGIONAL_TIMINGS.AREX.runs.some(r=>r[0]==="AREX:디지털미디어시티")).toBe(true);
  });
  it("역 ID로 연결된 광역 시설을 중복 없이 선택하고 잘못된 링크는 무시한다",()=>{
    expect(initialCapitalSelection("?line=GTXA").line).toBe("GTXA");
    expect(initialCapitalSelection("?station=GTXA%3A성남").station).toBe("GTXA:성남");
    expect(initialCapitalSelection("?line=BAD&station=BAD")).toEqual({line:null,station:null});
    expect(stationFacilities("GTXA:성남").length).toBeGreaterThan(0);
    expect(new Set(FACILITIES.features.map(f=>f.properties.osm)).size).toBe(FACILITIES.features.length);
  });
  it("환승역 단지의 출입구와 개별 승강장의 귀속을 구분하고 실제 내부 구멍을 보존한다",()=>{
    expect(capitalStations.every(s=>stationFacilities(s.id).length>0)).toBe(true);
    const shared=stationFacilities("GTXA:연신내").filter(f=>!facilityStationIds(f).includes("GTXA:연신내"));
    expect(shared.length).toBeGreaterThan(0);
    expect(shared.every(f=>f.properties.kind==="entrance" && f.properties.interchange?.group===18470257)).toBe(true);
    expect(stationFacilities("osm-node-7171445626").filter(f=>f.properties.kind==="entrance")).toHaveLength(8);
    const platform=stationFacilities("SB:복정").find(f=>f.properties.osm==="relation/16662585")!;
    expect(platform.geometry.type==="Polygon" && platform.geometry.coordinates.length>1).toBe(true);
    expect(facilityStationIds(platform)).toEqual(["SB:복정"]);
  });
  it("현장 사진을 실은 지도 모형을 같은 GLB에서 읽고 원본과 출입구를 찾을 수 있다",()=>{
    const pages=new Set(stationPhotos.map(p=>p.page));
    for (const site of stationSites) {
      const bytes=readFileSync("public/station-models/"+site.file);
      expect(bytes.toString("ascii",0,4)).toBe("glTF");
      expect(bytes.readUInt32LE(8)).toBe(bytes.length);
      const gltf=JSON.parse(bytes.toString("utf8",20,20+bytes.readUInt32LE(12)));
      expect(gltf.images.length).toBeGreaterThan(0);
      if (site.key==="guseong") {
        const material=(name:string)=>gltf.materials.find((m:{name:string})=>m.name===name);
        expect(material("glazing").alphaMode).toBe("BLEND");
        expect(material("station-letters").alphaMode).toBe("MASK");
        expect(material("entrance-sign")).toBeDefined();
        expect(material("facade")).toBeUndefined();
      }
      if (site.key==="myongji") {
        expect(gltf.materials.some((m:{name:string})=>m.name==="skylight")).toBe(true);
        const tops=gltf.meshes[0].primitives.map((p:{attributes:{POSITION:number}})=>gltf.accessors[p.attributes.POSITION].max[1]);
        expect(Math.max(...tops)).toBeGreaterThan(15);
      }
      if (site.key==="soraepogu") {
        expect(site.photoViews?.[181704102]?.direction[2]).toBeGreaterThan(.9);
        expect(site.photoViews?.[181704087]?.direction[2]).toBeLessThan(-.9);
      }
      for (const page of site.referencePages ?? [site.page]) {
        expect(pages.has(page)).toBe(true);
        expect(siteForPhoto.get(page)?.file).toBe(site.file);
      }
      const [lon,lat]=site.anchor;
      expect(lon>=site.bounds[0] && lon<=site.bounds[2] && lat>=site.bounds[1] && lat<=site.bounds[3]).toBe(true);
    }
    expect(Object.keys(incheonExits.stops)).toHaveLength(70);
    expect(Object.values(incheonExits.stops).flat()).toHaveLength(323);
  });
});
