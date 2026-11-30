import { useEffect } from "react";
import { Marker } from "maplibre-gl";
import { useMap } from "react-map-gl/maplibre";
import { useTrainClock } from "../features/night-pulse/train-clock";
import { line2DirectionName } from "../features/subway/line-2-presentation";
import type { ScheduledTrain } from "../features/subway/line-2-timetable";
import { createSubwayScreenProjector } from "../features/subway/subway-screen-projection";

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
    element.append(label);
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
