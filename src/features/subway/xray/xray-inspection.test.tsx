// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { TimetableTrip } from "../subway-timetable";
import type { TrackPosition } from "../track-position";
import XrayInspection from "./xray-inspection";

const f = vi.hoisted(() => {
  const map = { getCanvas: () => ({clientWidth:1180}), getZoom: () => 17, getBearing: () => 0, getCenter: () => ({toArray: () => [127,37.5]}), on:vi.fn(), off:vi.fn() };
  return { ref:{getMap:() => map}, set:vi.fn(), dispose:vi.fn(), release:vi.fn(), position:"surface" as TrackPosition,
    clock:{now:() => 1000}, train:[8,0,3600,0,6,0] satisfies TimetableTrip };
});
vi.mock("react-map-gl/maplibre", () => ({useMap:() => ({current:f.ref})}));
vi.mock("../../night-pulse/train-clock", () => ({useTrainClockStore:() => f.clock,useTrainTime:() => ({time:1000})}));
vi.mock("./xray-camera", () => ({inspectionCamera:() => ({update:vi.fn(),release:f.release})}));
vi.mock("./xray-surface", () => ({xraySurface:() => ({set:f.set,dispose:f.dispose})}));
vi.mock("./inspection-train", () => ({trainFrame:() => ({position:f.position}), trainInfo:() => ({title:"모란행",line:8,stops:[],depthAt:() => null})}));
afterEach(() => {cleanup();vi.unstubAllGlobals();});

it("추적 세션에서 지하 진입·이탈, 수동 해제 유지, 재진입과 자원 정리를 연결한다", () => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const props = {request:{train:f.train},theme:"light" as const,close:vi.fn()};
  const ui = render(<XrayInspection {...props}/>);
  const state = () => screen.getByRole("complementary").dataset;
  const move = (position:TrackPosition) => { f.position=position; ui.rerender(<XrayInspection {...props}/>); };
  expect(state().xray).toBe("false");
  move("underground");
  expect(state().reason).toBe("auto");
  fireEvent.click(screen.getByRole("button",{name:"엑스레이"}));
  move("underground");
  expect(state().xray).toBe("false");
  move("surface");
  move("underground");
  expect(state().reason).toBe("auto");
  move("open");
  expect(state().xray).toBe("false");
  fireEvent.click(screen.getByRole("button",{name:"엑스레이"}));
  expect(state().reason).toBe("manual");
  ui.unmount();
  expect(f.dispose).toHaveBeenCalledOnce();
  expect(f.release).toHaveBeenCalledOnce();
});
