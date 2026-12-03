import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guideStations, photographedStations, photosForStation, photoSource, photoUrl, stationPhotos } from "../subway/station-photographs";
import { observationByStation, observationsByStation, stationFieldObservations } from "../subway/station-field-observations";
import { FACILITIES, facilityStationIds, hasPhotoEdges, STRUCTURES, visibleFacilities } from "../subway/station-facilities";
import { floorSprites, platformFloor, surfacesForPhoto } from "../subway/station-surfaces";
import { SEOUL_SUBWAY_OSM_NETWORK } from "../subway/osm-subway-network";
import { capitalStations } from "../subway/capital-network";
import { entranceForPhoto } from "./station-photo-entrance";
import { publicEntrance, publicMetrics, registeredPlatforms } from "../subway/station-public-metrics";
import registeredEdges from "../subway/data/registered-platform-edges.json";
import { canopyByEntrance } from "../subway/station-canopies";
import samples from "../subway/data/station-surface-samples.json";
import edges from "../subway/data/photo-platform-edges-2026.json";

const stations = SEOUL_SUBWAY_OSM_NETWORK.stations;
it("원출처가 다른 촬영본의 링크와 가공 내역을 재질까지 보존한다",()=>{
  const photo=photosForStation("EVER:기흥").find(p=>p.license==="공공누리 제1유형")!;
  expect(photoSource(photo)).toBe(photo.sourceUrl);
  expect(new URL(photoSource(photo)).hostname).toBe("www.yongin.go.kr");
  expect(photo.stations).toEqual(["EVER:기흥"]);
  expect(surfacesForPhoto(photo.page).map(s=>s.surface).sort()).toEqual(["sign","wall"]);
  const credit=readFileSync("public/station-surfaces-2026/credits.txt","utf8");
  expect(credit).toContain(photo.sourceUrl);
  expect(credit).toContain(photo.editNote);
  for(const entry of stationPhotos.filter(p=>p.page<0)) {
    expect(entry.sourceUrl).toMatch(/^https:\/\//);
    expect(entry.author && entry.editNote).toBeTruthy();
  }
});
describe("2026년 역사 이미지 근거", () => {
  it("원문 취재로 확인한 공개 공간의 날짜·역 ID·모형과 전광판 공표 치수를 검증한다",()=>{
    const ids=new Set(capitalStations.map(s=>s.id));
    for (const record of stationFieldObservations) {
      expect(ids.has(record.station)).toBe(true);
      for (const station of [record.station, ...(record.sharedStations ?? [])]) {
        expect(observationsByStation.get(station)).toContain(record);
      }
      expect(record.dated).toMatch(/^2026년/);
      expect(record.dateBasis && record.author && record.scale).toBeTruthy();
      expect(new URL(record.source).protocol).toBe("https:");
      const file=readFileSync("public/station-models/"+record.file);
      expect(file.toString("ascii",0,4)).toBe("glTF");
      expect(file.readUInt32LE(8)).toBe(file.length);
      const model=JSON.parse(file.toString("utf8",20,20+file.readUInt32LE(12)));
      expect(model.asset.copyright).toContain(record.source);
      if (record.key==="munjeong-sunken-plaza") {
        const faces=model.meshes[0].primitives as {material:number;attributes:{POSITION:number}}[];
        const screen=faces.find(p=>model.materials[p.material].name==="title")!;
        const position=model.accessors[screen.attributes.POSITION];
        expect(position.max[0]-position.min[0]).toBeCloseTo(16);
        expect(position.max[1]-position.min[1]).toBeCloseTo(4.8);
      }
    }
    expect(observationByStation.get("IC2:가정")?.exit).toBe("2");
    expect(photographedStations.has("IC2:가정")).toBe(false);
    expect(observationByStation.get("IC2:서해구청")?.key).toBe("seohaegucheong-piano");
    expect(photographedStations.has("IC2:서해구청")).toBe(true);
  });
  it("촬영본에 표시된 GTX-A 공용공간과 노선이 다른 승강장을 구분한다", () => {
    const photos=photosForStation("GTXA:연신내");
    expect(photos.map(p=>p.page)).toEqual(expect.arrayContaining([194866979,194866981,194578684]));
    expect(photos.every(p=>p.subject==="공용 출입구" || p.subject==="공용 환승공간")).toBe(true);
    const entrance=photos.find(p=>p.page===194866981)!;
    expect(entranceForPhoto(entrance)).toMatchObject({osm:"node/3401440831",ref:"7"});
    expect(publicEntrance(entrance.stations,"7")).toMatchObject({width:3,manager:"GTX-A",year:2025});
    expect(entranceForPhoto({...entrance,file:"연신내역 6번 출구 및 7번 출구.jpg"})).toBeUndefined();
    const sharedHall=photos.find(p=>p.page===194578684)!;
    expect(sharedHall.stations).toEqual(["osm-node-6041674922","GTXA:연신내"]);
    expect(entranceForPhoto(sharedHall)).toBeUndefined();
  });
  it("공사 등록 폭·미측정·미설치를 보존하고 출구와 대조한 차양만 지도에 연결한다",()=>{
    const data=Object.values(publicMetrics.stations).filter(d=>d!==undefined);
    const exits=data.flatMap(s=>Object.values(s.entrances ?? {}));
    expect(data.filter(s=>s.platformArea!=null)).toHaveLength(277);
    expect(data.filter(s=>s.exitCount!=null)).toHaveLength(276);
    expect(exits).toHaveLength(1447);
    expect(exits.filter(e=>e.width===null)).toHaveLength(13);
    expect(exits.filter(e=>e.type==="미설치")).toHaveLength(292);
    expect(canopyByEntrance.get("node/3403232529")?.properties.osm).toBe("way/617983154");
    for (const canopy of canopyByEntrance.values()) {
      const ring=canopy.geometry.coordinates[0];
      expect(ring[0]).toEqual(ring.at(-1));
      for (const id of canopy.properties.stations) {
        const row=publicEntrance([id],canopy.properties.ref);
        expect(row).toBeDefined();
        expect(row?.type).not.toBe("미설치");
      }
    }
  });
  it("촬영일·저작자·원본을 확인한 사진과 실제 배포 이미지가 대응한다", () => {
    const ids = new Set(capitalStations.map(s => s.id));
    expect(new Set(stationPhotos.map(p => p.page)).size).toBe(stationPhotos.length);
    for (const p of stationPhotos) {
      expect(p.taken >= "2026-01-01" && p.taken <= "2026-12-03").toBe(true);
      expect(p.author && p.file && p.note).toBeTruthy();
      expect(existsSync(`public${photoUrl(p)}`)).toBe(true);
      expect(p.stations.every(id => ids.has(id))).toBe(true);
      if (p.stations.length > 1) expect(["공용 환승공간","공용 연결통로","공용 출입구","공용 승강장"]).toContain(p.subject);
    }
  });
  it("공식 안내도와 실사 수록 여부를 독립적으로 판단한다", () => {
    for (const id of guideStations) expect(existsSync(`public/station-guides-2026/${id}.webp`)).toBe(true);
    const chungmuro = stations.find(s => s.lineNumber === 3 && s.name === "충무로")!;
    expect(guideStations.has(chungmuro.id)).toBe(true);
    expect(photographedStations.has(chungmuro.id)).toBe(false);
    const dangsan = stations.find(s => s.lineNumber === 2 && s.name === "당산")!;
    expect(photosForStation(dangsan.id)[0].platform?.roof).toBe("skylight");
    expect(hasPhotoEdges(dangsan.id)).toBe(true);
  });
  it("안전문은 사진이 있는 단일 호선의 실제 승강장 변에 연결한다", () => {
    for (const [way, indices] of Object.entries(edges)) {
      const f = FACILITIES.features.find(entry => entry.properties.osm === way)!;
      expect(f.properties.kind).toBe("platform");
      const ids = facilityStationIds(f);
      expect(ids).toHaveLength(1);
      const id = ids[0];
      expect(photosForStation(id).some(p => p.platform?.screenDoors)).toBe(true);
      const ringSize = f.geometry.type === "Polygon" ? f.geometry.coordinates[0].length : 0;
      expect(indices.every(i => i >= 0 && i + 1 < ringSize)).toBe(true);
    }
    const jayang = stations.find(s => s.lineNumber === 7 && s.name === "자양")!;
    const data = visibleFacilities([jayang]);
    expect(data.features.find(f => f.properties.osm === "way/946455007")?.properties.facadeColor).toBeDefined();
    expect(STRUCTURES[jayang.id]?.floor).toBe("고가");
  });
  it("보정한 재질을 원본에 연결하고 공용 도형에는 공용 승강장 촬영본만 배정한다", () => {
    expect(existsSync("public/station-surfaces-2026/platform-floors.webp")).toBe(true);
    for (const photo of stationPhotos) for (const material of surfacesForPhoto(photo.page)) {
      expect(material.aspect).toBeGreaterThan(0);
      expect(existsSync("public/station-surfaces-2026/"+material.file)).toBe(true);
      if (material.surface==="floor") expect(floorSprites[material.page]?.width).toBeGreaterThan(0);
    }
    expect(platformFloor(["GJ:대곡","SH:대곡"])).toBeDefined();
    expect(platformFloor(["GJ:대곡","GTXA:대곡"])).toBeUndefined();
  });
  it("사진의 네 모서리와 생성 재질이 각각 유효한 관찰면에 대응한다",()=>{
    const seen=new Set<string>();
    for (const s of samples) {
      const key=`${s.page}-${s.surface}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      expect(s.corners).toHaveLength(4);
      expect(s.corners.every(p=>p.length===2 && p.every(v=>v>=0 && v<=100))).toBe(true);
      const area=s.corners.reduce((sum,[x,y],index)=>{
        const [nextX,nextY]=s.corners[(index+1)%4];
        return sum+x*nextY-y*nextX;
      },0);
      expect(area).toBeGreaterThan(0);
      expect(surfacesForPhoto(s.page).some(m=>m.surface===s.surface)).toBe(true);
    }
    const files=readdirSync("public/station-surfaces-2026").filter(name=>name.endsWith(".webp") && name!=="platform-floors.webp");
    expect(files.toSorted()).toEqual([...seen].map(key=>key+".webp").toSorted());
  });
  it("공단 등록자료가 뒷받침하는 실제 승강장 변은 사진 근거와 별도로 검증한다",()=>{
    const stops=Object.values(registeredPlatforms.stations).filter(s=>s!==undefined);
    expect(stops).toHaveLength(734);
    expect(stops.reduce((sum,s)=>sum+s.count,0)).toBe(1535);
    const byOsm=new Map(FACILITIES.features.map(f=>[f.properties.osm,f]));
    for (const [osm,indices] of Object.entries(registeredEdges)) {
      expect(osm in edges).toBe(false);
      const f=byOsm.get(osm)!;
      expect(f.geometry.type).toBe("Polygon");
      expect(facilityStationIds(f)).toHaveLength(1);
      const stop=registeredPlatforms.stations[facilityStationIds(f)[0]]!;
      const refs=f.properties.ref.split(";").filter(Boolean);
      expect(stop.allScreens || (refs.length>0 && refs.every(ref=>stop.confirmedScreenRefs.includes(ref)))).toBe(true);
      const length=f.geometry.type==="Polygon" ? f.geometry.coordinates[0].length : 0;
      expect(indices.length>0 && indices.every(i=>Number.isInteger(i) && i>=0 && i+1<length)).toBe(true);
    }
  });
});
