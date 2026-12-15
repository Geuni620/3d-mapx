import { useEffect, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import "./map-camera-control.css";

interface MapCameraControlProps {
  hidden?: boolean;
  locateHidden?: boolean;
  onCameraChange?: () => void;
}

interface CameraReadout {
  pitch: number;
  bearing: number;
}

const DEFAULT_3D_PITCH = 50;
const SMART_3D_MIN_ZOOM = 13.6;
const SMART_3D_TRIGGER_ZOOM = 12.5;

function normalizeBearing(raw: number): number {
  const normalized = ((Math.round(raw) + 180) % 360 + 360) % 360 - 180;
  return Object.is(normalized, -0) ? 0 : normalized;
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 2D/3D 시점 전환, 정북 나침반, 단계별 확대·축소를 우하단 세로 스택으로 제공한다. */
export function MapCameraControl({ hidden = false, locateHidden = false, onCameraChange }: MapCameraControlProps) {
  const { current: mapRef } = useMap();
  const [camera, setCamera] = useState<CameraReadout>({ pitch: 0, bearing: 0 });

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;

    const sync = () => {
      const nextPitch = Math.round(map.getPitch());
      const nextBearing = normalizeBearing(map.getBearing());
      setCamera((prev) =>
        prev.pitch === nextPitch && prev.bearing === nextBearing
          ? prev
          : { pitch: nextPitch, bearing: nextBearing },
      );
    };

    sync();
    map.on("move", sync);
    map.on("moveend", sync);
    return () => {
      map.off("move", sync);
      map.off("moveend", sync);
    };
  }, [mapRef]);

  if (hidden) return null;

  const is3D = camera.pitch >= 10;
  const isRotated = Math.abs(camera.bearing) >= 1;
  const motionDuration = (ms: number) => (prefersReducedMotion() ? 0 : ms);

  const toggle2D3D = () => {
    const map = mapRef?.getMap();
    if (!map) return;
    onCameraChange?.();
    const targetPitch = is3D ? 0 : DEFAULT_3D_PITCH;
    const currentZoom = map.getZoom();
    // 상공 전체 보기에서 3D로 전환할 때는 건물·열차 입체가 읽히는 높이로 함께 진입한다.
    const nextZoom =
      targetPitch >= 15 && currentZoom < SMART_3D_TRIGGER_ZOOM
        ? Math.max(currentZoom, SMART_3D_MIN_ZOOM)
        : currentZoom;
    map.easeTo({
      pitch: targetPitch,
      zoom: nextZoom,
      duration: motionDuration(520),
      easing: easeOutCubic,
    });
  };

  const resetNorth = () => {
    const map = mapRef?.getMap();
    if (!map) return;
    onCameraChange?.();
    map.easeTo({
      bearing: 0,
      duration: motionDuration(380),
      easing: easeOutCubic,
    });
  };

  const stepZoom = (delta: number) => {
    const map = mapRef?.getMap();
    if (!map) return;
    onCameraChange?.();
    map.easeTo({
      zoom: map.getZoom() + delta,
      duration: motionDuration(260),
      easing: easeOutCubic,
    });
  };

  return (
    <div className="map-camera-dock" data-locate-hidden={locateHidden ? "true" : undefined}>
      <div className="map-camera-stack" role="group" aria-label="지도 카메라 조작">
        <button
          type="button"
          className="map-camera-btn map-camera-tilt-btn"
          aria-pressed={is3D}
          aria-label={is3D ? "2D 평면 시점으로 전환" : "3D 입체 시점으로 전환"}
          title={is3D ? "2D 평면으로 보기" : "3D 입체로 보기"}
          onClick={toggle2D3D}
        >
          <span className="map-camera-mode">{is3D ? "3D" : "2D"}</span>
        </button>

        <button
          type="button"
          className="map-camera-btn map-camera-compass-btn"
          data-rotated={isRotated ? "true" : undefined}
          aria-label="정북 방향으로 맞추기"
          title={`방위 ${camera.bearing}° · 누르면 정북으로 복귀`}
          onClick={resetNorth}
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            aria-hidden="true"
            style={{ transform: `rotate(${-camera.bearing}deg)` }}
          >
            <path d="M12 3.5 15.2 12H8.8L12 3.5Z" fill="#e05a47" />
            <path d="M12 20.5 8.8 12h6.4L12 20.5Z" fill="currentColor" opacity="0.42" />
            <circle cx="12" cy="12" r="1.4" fill="var(--map-control-bg)" />
          </svg>
        </button>

        <div className="map-camera-zoom-group" role="group" aria-label="지도 확대 축소">
          <button
            type="button"
            className="map-camera-btn map-camera-zoom-btn"
            aria-label="지도 확대"
            title="확대"
            onClick={() => stepZoom(1)}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
          <button
            type="button"
            className="map-camera-btn map-camera-zoom-btn"
            aria-label="지도 축소"
            title="축소"
            onClick={() => stepZoom(-1)}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
              <path d="M5 12h14" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
