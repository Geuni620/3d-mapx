import { useEffect } from "react";
import { Marker } from "maplibre-gl";
import { useMap } from "react-map-gl/maplibre";
import { useTrainClock } from "../features/night-pulse/train-clock";
import { line2DirectionName } from "../features/subway/line-2-presentation";
import type { ScheduledTrain } from "../features/subway/line-2-timetable";
import { createSubwayScreenProjector } from "../features/subway/subway-screen-projection";
import { SUBWAY_TRAIN_CAR_LENGTH_METERS } from "../features/subway/subway-train-dimensions";

export function Line2TrainMarker({ train, approach = false }: { train: ScheduledTrain; approach?: boolean }) {
  const { current: mapRef } = useMap();
  const now = useTrainClock();
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;
    const element = document.createElement("div");
    element.className = approach ? "line2-train-marker line2-approach-marker" : "line2-train-marker";
    element.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = `${line2DirectionName(train)} ${train.number}`;
    const accent = document.createElement("i");
    accent.className = "line2-active-car";
    element.append(accent, label);
    const marker = new Marker({ element, anchor: "center" });
    const project = createSubwayScreenProjector(map);
    let frame = 0;
    let lastTime = NaN;
    const place = () => {
      lastTime = now();
      const { lead } = train.getLeadPose(lastTime);
      const ground = map.project(lead.coordinate);
      const rail = project(lead.coordinate, train.sampler.elevationAt?.(lead.distanceMeters));
      marker.setLngLat(lead.coordinate).setOffset([rail.x - ground.x, rail.y - ground.y]);
      const carEnd = (offset: number) => {
        const distance = lead.distanceMeters + offset;
        return project(train.sampler.sample(distance).coordinate, (train.sampler.elevationAt?.(distance) ?? 0) + 3.45);
      };
      const front = carEnd(SUBWAY_TRAIN_CAR_LENGTH_METERS / 2);
      const rear = carEnd(-SUBWAY_TRAIN_CAR_LENGTH_METERS / 2);
      const angle = Math.atan2(front.y - rear.y, front.x - rear.x);
      const length = Math.max(14, Math.hypot(front.x - rear.x, front.y - rear.y));
      accent.style.width = `${length}px`;
      accent.style.transform = `translate(${(front.x + rear.x) / 2 - rail.x}px, ${(front.y + rear.y) / 2 - rail.y}px) translate(-50%, -50%) rotate(${angle}rad)`;
    };
    function update() {
      if (!document.hidden && now() !== lastTime) place();
      frame = requestAnimationFrame(update);
    }
    place();
    marker.addTo(map);
    map.on("move", place);
    frame = requestAnimationFrame(update);
    return () => { cancelAnimationFrame(frame); map.off("move", place); marker.remove(); };
  }, [mapRef, now, train, approach]);
  return null;
}
