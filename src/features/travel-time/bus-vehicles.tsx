import { useEffect, useRef, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../app/seoul-daylight";
import { useTrainClockStore } from "../night-pulse/train-clock";
import { getLine2ServiceDay, getSubwayServiceMidnight } from "../subway/subway-service-day";
import { startSubwayOverlayFrames } from "../subway/subway-overlay-frames";
import { loadBusNetwork, loadBusShapes } from "./load-bus-network";
import type { BusRide } from "./bus-network";
import { prepareBusPaths, type BusPaths } from "./bus-motion";
import { createBusRenderer } from "./bus-motion-layer";
import type { TimeBand } from "./travel-bands";

let fullNetwork: BusPaths | undefined;

export default function BusVehicles({ theme, rides, band }: { theme: MapTheme; rides?: BusRide[]; band?: TimeBand }) {
  const { current } = useMap();
  const clock = useTrainClockStore();
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("준비 중");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const map = current?.getMap(), container = host.current;
    if (!map || !container) return;
    let active = true;
    let release: (() => void) | undefined;
    setStatus("준비 중");
    async function attach() {
      const network = await loadBusNetwork();
      const shaped = await loadBusShapes();
      if (!active) return;
      if (!rides && !shaped) throw new Error("도로 형상 없음");
      const data = rides ? prepareBusPaths(network, rides) : fullNetwork ??= prepareBusPaths(network);
      const element = document.createElement("canvas");
      element.className = "bus-motion-canvas";
      const renderer = createBusRenderer(element, map!, data, theme);
      container!.append(element);
      const startSecond = (clock.initialTime - getSubwayServiceMidnight(clock.initialTime)) / 1000;
      let lastTime = -1;
      const stop = startSubwayOverlayFrames(map!, changed => {
        const time = clock.now();
        if (!changed && lastTime === time) return;
        lastTime = time;
        const serviceSecond = (time - getSubwayServiceMidnight(time)) / 1000;
        const second = band ? band.hour * 3600 + startSecond % 3600 + (time - clock.initialTime) / 1000 : serviceSecond;
        renderer.draw(second, band?.day ?? getLine2ServiceDay(time));
      });
      release = () => { stop(); renderer.dispose(); element.remove(); };
      setStatus(rides?.some(ride => ride.shape === "stops") ? "정류장 연결 근사" : "");
    }
    void attach().catch(() => { if (active) setStatus("표시 실패"); });
    return () => { active = false; release?.(); };
  }, [current, clock, theme, rides, band, attempt]);
  return <>
    <div ref={host} role="img" aria-label="배차 기반 버스 위치"/>
    <small className="bus-motion-key" title={rides ? undefined : "버스 노선망 일부는 정류장 연결 근사 · 차량은 도로 형상 위에 표시"}><i/>버스 · 앱 추정 · 배차 기반 운행{status && " · " + status}
      {status === "표시 실패" && <button type="button" onClick={() => setAttempt(n => n+1)}>다시 시도</button>}</small>
  </>;
}
