import { describe,expect,it,vi } from "vitest";
import { Box3 } from "three";
import { capitalStations } from "./capital-network";
import { mapStationsIn,solidsForStation,stationById } from "./station-map-geometry";
import { boardingFor, placementsFor } from "./station-map-placements";
import { createBoardingModel } from "./station-boarding-model";
import { stationMapLevel } from "./station-map-level";
import { mapEntry } from "../atlas/map-navigation";

describe("수도권 지도 위 역사 입체",()=>{
  it("구의역 승강장과 궤도는 등록 높이에 놓이고 교각은 지면에서 시작한다",()=>{
    const s=stationById.get("osm-node-5933687293")!;
    const features=solidsForStation(s,true);
    const top=(part:string)=>features.filter(f=>f.properties.part.startsWith(part)).map(f=>f.properties.top);
    expect(stationMapLevel(s.id)).toMatchObject({top:14.6,rail:13.5,elevated:true});
    expect(top("platform:")).toEqual([14.6,14.6]);
    expect(top("track-deck")[0]).toBeCloseTo(13.38);
    expect(top("rail")).toEqual([13.5,13.5,13.5,13.5]);
    expect(features.some(f=>f.properties.part==="viaduct-foot" && f.properties.base===0)).toBe(true);
    expect(top("entrance-base:").every(h=>h<1)).toBe(true);
    expect(boardingFor(s).base).toBeCloseTo(14.655);
  });
  it("구반포역과 환승역은 지상 출구와 호선별 입체 단면을 각자의 좌표에서 표시한다",()=>{
    const s=stationById.get("L9:구반포")!,low=solidsForStation(s,false),high=solidsForStation(s,true);
    expect(stationMapLevel(s.id)).toMatchObject({floor:-3,layout:"상대식",elevated:false});
    expect(low.filter(f=>f.properties.part==="platform")).toHaveLength(2);
    expect(high.filter(f=>f.properties.part.startsWith("entrance-base:"))).toHaveLength(3);
    expect(low.length).toBeLessThan(high.length);
    const nearby=mapStationsIn([s.longitude-.003,s.latitude-.003,s.longitude+.003,s.latitude+.003]);
    expect(nearby.map(v=>v.id)).toContain(s.id);
    expect(nearby.length).toBeLessThan(10);
    expect(boardingFor(stationById.get("GTXA:성남")!).anchor).not.toEqual(boardingFor(stationById.get("GG:성남")!).anchor);
    expect(mapEntry("?station=L9%3A구반포&view=platform")).toMatchObject({selection:{kind:"station",id:s.id},reference:"boarding",closeup:true});
  });
  it("성남의 지도 위 승차 예시는 선두 외곽이 승강장 끝에 도달한 뒤 문을 열고, 닫은 뒤 출발한다",async()=>{
    const station=stationById.get("GTXA:성남")!,berth=boardingFor(station);
    vi.stubGlobal("document",{createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})});
    try {
      const model=await createBoardingModel(station,berth,"#905a83");
      try {
        const car=model.group.getObjectByName("arriving-car")!;
        const nose=()=>{model.group.updateMatrixWorld(true);return new Box3().setFromObject(car).max.x;};
        expect(model.animate(5)).toBe("진입 중");
        expect(nose()).toBeLessThan(berth.noseDistance!);
        expect(model.animate(6)).toBe("정차");
        expect(nose()).toBeCloseTo(berth.noseDistance!,4);
        expect(model.animate(10)).toBe("문 열림");
        expect(nose()).toBeCloseTo(berth.noseDistance!,4);
        expect(model.animate(21.9)).toBe("정차");
        expect(model.animate(23)).toBe("출발");
        expect(nose()).toBeGreaterThan(berth.noseDistance!);
      } finally {model.dispose();}
    } finally {vi.unstubAllGlobals();}
  });
  it("계양 두 노선에서 같은 1번 출구 모형, 촬영일·출처와 지리 좌표를 연다",()=>{
    const model=(id:string)=>placementsFor(stationById.get(id)!).find(p=>p.key==="gyeyang-shared-frontage")!;
    const a=model("AREX:계양"), b=model("IC1:계양");
    expect(a.exitId).toBe("node/3152004141");
    expect(a.rotation).toBe(0);
    expect(a.anchor[0]).toBeCloseTo(126.7363621,7);
    expect((37.5713082-a.anchor[1])*111320).toBeCloseTo(1.4,3);
    expect([a.file,a.anchor,a.rotation,a.source]).toEqual([b.file,b.anchor,b.rotation,b.source]);
    expect(a.photoCredit).toBe("인천교통공사 · 2026년 10월 15일");
  });
  it("모든 호선별 역사에 역 자체의 부피가 있으며 각 입체는 양의 두께를 가진다",()=>{
    const invalid:string[]=[];
    for(const s of capitalStations) {
      const f=solidsForStation(s,false);
      if(!f.length || f.some(v=>!Number.isFinite(v.properties.top) || v.properties.top<=v.properties.base || v.properties.base<0))invalid.push(s.id);
    }
    expect(invalid).toEqual([]);
  });
});
