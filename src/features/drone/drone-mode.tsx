import { useEffect, useRef, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { MapTheme } from "../../app/seoul-daylight";
import { computeDroneCamera, createDroneCameraRig } from "./drone-camera";
import { createDroneCustomLayer, DRONE_LAYER_ID } from "./drone-custom-layer";
import {
  clamp,
  createDroneFromPreset,
  createDroneState,
  createEmptyDroneInput,
  DRONE_DEFAULT_ALTITUDE,
  DRONE_MAX_ALTITUDE,
  DRONE_MAX_GIMBAL_PITCH,
  DRONE_MIN_ALTITUDE,
  DRONE_MIN_GIMBAL_PITCH,
  DRONE_PRESETS,
  droneSpeedKmh,
  formatCompassHeading,
  normalizeAngle,
  stepDroneState,
  type DroneCameraView,
  type DronePreset,
  type DroneState,
} from "./drone-physics";
import "./drone-mode.css";

interface DroneTelemetry {
  altitude: number;
  speedKmh: number;
  headingDegrees: number;
  cardinal: string;
  boost: boolean;
}

function readTelemetry(state: Readonly<DroneState>, boost: boolean): DroneTelemetry {
  const compass = formatCompassHeading(state.heading);
  return {
    altitude: Math.round(state.altitude),
    speedKmh: Math.round(droneSpeedKmh(state)),
    headingDegrees: compass.degrees,
    cardinal: compass.cardinal,
    boost,
  };
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export default function DroneMode({ theme, onClose }: { theme: MapTheme; onClose: () => void }) {
  const { current: mapRef } = useMap();
  const [cameraView, setCameraView] = useState<DroneCameraView>("chase");
  const [activePresetId, setActivePresetId] = useState<string>(DRONE_PRESETS[0].id);
  const [telemetry, setTelemetry] = useState<DroneTelemetry>(() =>
    readTelemetry(createDroneFromPreset(DRONE_PRESETS[0]), false),
  );

  const stateRef = useRef<DroneState>(createDroneFromPreset(DRONE_PRESETS[0]));
  const inputRef = useRef(createEmptyDroneInput());
  const cameraViewRef = useRef<DroneCameraView>(cameraView);
  const themeRef = useRef<MapTheme>(theme);
  const onCloseRef = useRef(onClose);
  const rigRef = useRef(createDroneCameraRig(stateRef.current.heading));

  cameraViewRef.current = cameraView;
  themeRef.current = theme;
  onCloseRef.current = onClose;

  function jumpToPreset(preset: DronePreset) {
    const next = createDroneFromPreset(preset);
    stateRef.current = next;
    rigRef.current = createDroneCameraRig(next.heading);
    setActivePresetId(preset.id);
    setTelemetry(readTelemetry(next, inputRef.current.boost));
  }

  function toggleCameraView() {
    setCameraView(previous => (previous === "chase" ? "fpv" : "chase"));
  }

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;

    // 이미 서울 상세 줌에 들어와 있다면 현재 위치에서 바로 이륙하고, 광역 화면이면 당산철교에서 시작한다.
    const currentZoom = map.getZoom();
    const currentCenter = map.getCenter();
    const inSeoul =
      currentCenter.lng >= 126.75 &&
      currentCenter.lng <= 127.25 &&
      currentCenter.lat >= 37.4 &&
      currentCenter.lat <= 37.72;

    if (currentZoom >= 13.5 && inSeoul) {
      const start = createDroneState(currentCenter.lng, currentCenter.lat, DRONE_DEFAULT_ALTITUDE, map.getBearing());
      stateRef.current = start;
      rigRef.current = createDroneCameraRig(start.heading);
      setActivePresetId("");
      setTelemetry(readTelemetry(start, false));
    } else {
      const preset = DRONE_PRESETS[0];
      const start = createDroneFromPreset(preset);
      stateRef.current = start;
      rigRef.current = createDroneCameraRig(start.heading);
      setActivePresetId(preset.id);
      setTelemetry(readTelemetry(start, false));
    }

    const savedMaxPitch = map.getMaxPitch();
    const handlers = [map.dragPan, map.scrollZoom, map.keyboard, map.doubleClickZoom, map.dragRotate];
    const enabledBefore = handlers.map(handler => handler.isEnabled());
    map.stop();
    map.setMaxPitch(85);
    for (const handler of handlers) handler.disable();

    const customLayer = createDroneCustomLayer(() => ({
      state: stateRef.current,
      cameraView: cameraViewRef.current,
      theme: themeRef.current,
    }));

    const attachLayer = () => {
      if (!map.getLayer("background") || map.getLayer(DRONE_LAYER_ID)) return;
      map.addLayer(customLayer);
    };
    attachLayer();
    map.on("style.load", attachLayer);

    const setKeyState = (code: string, pressed: boolean) => {
      const input = inputRef.current;
      switch (code) {
        case "KeyW":
        case "ArrowUp":
          input.forward = pressed;
          return true;
        case "KeyS":
        case "ArrowDown":
          input.backward = pressed;
          return true;
        case "KeyA":
          input.strafeLeft = pressed;
          return true;
        case "KeyD":
          input.strafeRight = pressed;
          return true;
        case "KeyQ":
        case "ArrowLeft":
          input.yawLeft = pressed;
          return true;
        case "KeyE":
        case "ArrowRight":
          input.yawRight = pressed;
          return true;
        case "Space":
          input.ascend = pressed;
          return true;
        case "ShiftLeft":
        case "ShiftRight":
        case "KeyX":
          input.descend = pressed;
          return true;
        case "KeyF":
          input.boost = pressed;
          return true;
        case "KeyR":
          input.gimbalUp = pressed;
          return true;
        case "KeyT":
          input.gimbalDown = pressed;
          return true;
        default:
          return false;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (event.code === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.code === "KeyC" && !event.repeat) {
        event.preventDefault();
        setCameraView(previous => (previous === "chase" ? "fpv" : "chase"));
        return;
      }
      if (setKeyState(event.code, true)) {
        event.preventDefault();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      setKeyState(event.code, false);
    };

    const clearInputs = () => {
      inputRef.current = createEmptyDroneInput();
    };

    // 캔버스 드래그로 방향(Yaw)과 짐벌 각도를, 휠로 고도를 바로 조절할 수 있게 한다.
    const canvas = map.getCanvas();
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      const current = stateRef.current;
      stateRef.current = {
        ...current,
        heading: normalizeAngle(current.heading + dx * 0.0032),
        gimbalPitch: clamp(current.gimbalPitch + dy * 0.0034, DRONE_MIN_GIMBAL_PITCH, DRONE_MAX_GIMBAL_PITCH),
      };
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const current = stateRef.current;
      const deltaMeters = -Math.sign(event.deltaY) * Math.min(28, Math.max(6, Math.abs(event.deltaY) * 0.14));
      stateRef.current = {
        ...current,
        altitude: clamp(current.altitude + deltaMeters, DRONE_MIN_ALTITUDE, DRONE_MAX_ALTITUDE),
      };
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clearInputs);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    let frameId = 0;
    let previousStamp = performance.now();
    let lastHudStamp = 0;

    const tick = (stamp: number) => {
      const dt = Math.min(0.05, Math.max(0, (stamp - previousStamp) / 1000));
      previousStamp = stamp;

      if (!document.hidden) {
        if (!map.getLayer(DRONE_LAYER_ID)) attachLayer();
        const nextState = stepDroneState(stateRef.current, inputRef.current, dt);
        stateRef.current = nextState;

        const nextCamera = computeDroneCamera(map, nextState, rigRef.current, cameraViewRef.current, dt);
        if (nextCamera) {
          map.jumpTo(nextCamera);
        }
        map.triggerRepaint();

        if (stamp - lastHudStamp >= 100) {
          lastHudStamp = stamp;
          setTelemetry(readTelemetry(nextState, inputRef.current.boost));
        }
      }
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearInputs);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      map.off("style.load", attachLayer);
      if (map.getLayer(DRONE_LAYER_ID)) map.removeLayer(DRONE_LAYER_ID);

      map.setMaxPitch(savedMaxPitch);
      // 드론이 비행해 온 현재 지점에 수평 카메라로 자연스럽게 착지시킨다.
      map.jumpTo({
        center: [stateRef.current.lng, stateRef.current.lat],
        elevation: 0,
        roll: 0,
        pitch: Math.min(savedMaxPitch, Math.max(0, map.getPitch())),
      });
      handlers.forEach((handler, index) => {
        if (enabledBefore[index]) handler.enable();
      });
    };
  }, [mapRef]);

  return (
    <>
      {cameraView === "fpv" && <div className="drone-fpv-reticle" aria-hidden="true" />}
      <section className="drone-hud" aria-label="드론 비행 계기 및 조작">
        <div className="drone-hud-row">
          <dl className="drone-telemetry">
            <div>
              <dt>고도</dt>
              <dd>{telemetry.altitude}m</dd>
            </div>
            <div>
              <dt>속도</dt>
              <dd>
                {telemetry.speedKmh} km/h{telemetry.boost ? " · 부스트" : ""}
              </dd>
            </div>
            <div>
              <dt>방위</dt>
              <dd>
                {telemetry.cardinal} {String(telemetry.headingDegrees).padStart(3, "0")}°
              </dd>
            </div>
          </dl>

          <div className="drone-hud-actions">
            <button type="button" className="drone-hud-button" onClick={toggleCameraView}>
              {cameraView === "chase" ? "1인칭 (C)" : "3인칭 (C)"}
            </button>
            <button type="button" className="drone-hud-button drone-hud-exit" onClick={onClose}>
              종료 (Esc)
            </button>
          </div>
        </div>

        <div className="drone-hud-spots" role="group" aria-label="빠른 이륙 지점">
          {DRONE_PRESETS.map(preset => (
            <button
              key={preset.id}
              type="button"
              className="drone-spot-chip"
              aria-pressed={activePresetId === preset.id}
              onClick={() => jumpToPreset(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <p className="drone-hud-keys">
          <kbd>WASD</kbd> 이동 · <kbd>Q/E</kbd>·<kbd>←→</kbd> 회전 · <kbd>Space</kbd>/<kbd>Shift</kbd> 고도 ·{" "}
          <kbd>F</kbd> 부스트 · 드래그 시선 · 휠 고도
        </p>
      </section>
    </>
  );
}
