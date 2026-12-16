import { describe, expect, it } from "vitest";
import { resolveXray, xrayEntry } from "./xray-state";
import { inspectionCamera } from "./xray-camera";
import type { Map as MapLibreMap } from "maplibre-gl";
import { vi } from "vitest";

describe("지하 엑스레이", () => {
  it("선두가 지하에 들어가고 나올 때만 자동 전환한다", () => {
    expect((["surface", "underground", "open", "unknown", undefined] as const).map(p => resolveXray(p, null)))
      .toEqual([{active:false,reason:null}, {active:true,reason:"auto"}, {active:false,reason:null},
        {active:false,reason:null}, {active:false,reason:null}]);
  });
  it("수동 끄기와 독립적인 수동 보기를 지원한다", () => {
    expect(resolveXray("underground", false)).toEqual({active:false,reason:null});
    expect(resolveXray(undefined, true)).toEqual({active:true,reason:"manual"});
  });
  it("명시적인 재현 링크로만 세션을 시작한다", () => {
    expect(xrayEntry(new URLSearchParams("xray=1"))).toEqual({mode:"manual"});
    expect(xrayEntry(new URLSearchParams("station=id&follow=1"))).toEqual({mode:"nearby"});
    expect(xrayEntry(new URLSearchParams("xray=0"))).toBeNull();
    expect(xrayEntry(new URLSearchParams())).toBeNull();
  });
  it("현재 프레임에서 진입·이탈하고 카메라 소유권과 원래 시점을 복원한다", () => {
    vi.stubGlobal("matchMedia", () => ({matches:false}));
    const initial = { center:[127,37.5] as [number,number], pitch:52, bearing:0, elevation:0, zoom:17.8 };
    let pose = {...initial}, maxPitch = 75;
    const previous = () => ({});
    const map = { getCanvas: () => ({clientWidth:1180, clientHeight:760}), transform:{cameraToCenterDistance:900,tileSize:512}, getCenter: () => ({toArray: () => pose.center}), getPitch: () => pose.pitch,
      getCenterElevation: () => pose.elevation, getBearing: () => pose.bearing, getZoom: () => pose.zoom,
      getMaxPitch: () => maxPitch, setMaxPitch: (v:number) => { maxPitch=v; }, stop() {},
      transformCameraUpdate:previous, jumpTo: (v:typeof initial) => {pose=v;} };
    try {
      const camera = inspectionCamera(map as unknown as MapLibreMap);
      const track = {...initial,elevation:-43};
      camera.update(track,true,0,true);
      camera.update(track,true,750,true);
      expect(pose.pitch).toBeGreaterThan(initial.pitch);
      expect(pose.pitch).toBeLessThan(87);
      const mid = pose;
      camera.update(track,false,800,true);
      expect(pose).toEqual(mid);
      camera.update({...track,elevation:0},false,2300,true);
      expect(pose).toEqual(initial);
      camera.release();
      expect(map.transformCameraUpdate).toBe(previous);
      expect(maxPitch).toBe(75);
    } finally { vi.unstubAllGlobals(); }
  });

  it("지상 구간(1호선 등)에서 수동 엑스레이를 켜도 카메라가 땅 밑(90도 초과)으로 뒤집히지 않는다", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const initial = { center: [127, 37.5] as [number, number], pitch: 52, bearing: 0, elevation: 0, zoom: 17.8 };
    let pose = { ...initial }, maxPitch = 75;
    const map = {
      getCanvas: () => ({ clientWidth: 1180, clientHeight: 760 }),
      transform: { cameraToCenterDistance: 900, tileSize: 512 },
      getCenter: () => ({ toArray: () => pose.center }),
      getPitch: () => pose.pitch,
      getCenterElevation: () => pose.elevation,
      getBearing: () => pose.bearing,
      getZoom: () => pose.zoom,
      getMaxPitch: () => maxPitch,
      setMaxPitch: (v: number) => { maxPitch = v; },
      stop() {},
      transformCameraUpdate: undefined,
      jumpTo: (v: typeof initial) => { pose = v; },
    };
    try {
      const camera = inspectionCamera(map as unknown as MapLibreMap);
      camera.update({ ...initial, elevation: 0 }, true, 0, true);
      expect(pose.pitch).toBeLessThan(80);
      expect(pose.elevation).toBeGreaterThanOrEqual(0);
      camera.update({ ...initial, elevation: -10 }, true, 1000, true);
      expect(pose.pitch).toBeLessThanOrEqual(89);
      camera.update({ ...initial, elevation: -20 }, true, 2000, true);
      expect(pose.pitch).toBeGreaterThanOrEqual(60);
      expect(pose.pitch).toBeLessThanOrEqual(75);
      camera.release();
    } finally { vi.unstubAllGlobals(); }
  });
});
