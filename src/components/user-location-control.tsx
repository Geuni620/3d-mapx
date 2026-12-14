import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Marker, useMap } from "react-map-gl/maplibre";
import type { CapitalStation } from "../features/subway/capital-network";
import { getCapitalLineColor } from "../features/subway/capital-line-colors";
import { findNearestStation, formatWalkSummary, isInCapitalArea } from "../features/subway/user-location";
import type { MapTheme } from "../app/seoul-daylight";

interface UserLocationState {
  longitude: number;
  latitude: number;
  accuracyMeters: number;
  inCapital: boolean;
  nearest: { station: CapitalStation; distanceMeters: number } | null;
}

export function UserLocationControl({
  theme,
  hidden,
  onLocate,
  onSelectStation,
}: {
  theme: MapTheme;
  hidden?: boolean;
  onLocate?: () => void;
  onSelectStation: (stationId: string) => void;
}) {
  const { current: mapRef } = useMap();
  const [location, setLocation] = useState<UserLocationState | null>(null);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [cardDismissed, setCardDismissed] = useState(false);
  const watchRef = useRef<number | null>(null);
  const watchTimerRef = useRef<number | null>(null);
  const requestIdRef = useRef(0);

  function stopRefineWatch() {
    if (watchRef.current !== null && typeof navigator !== "undefined" && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
    if (watchTimerRef.current !== null) {
      window.clearTimeout(watchTimerRef.current);
      watchTimerRef.current = null;
    }
  }

  useEffect(() => () => stopRefineWatch(), []);

  function applyPosition(position: GeolocationPosition, moveCamera: boolean) {
    const { longitude, latitude, accuracy } = position.coords;
    const accuracyMeters = Number.isFinite(accuracy) ? accuracy : 80;
    const inCapital = isInCapitalArea(longitude, latitude);
    const nearest = findNearestStation(longitude, latitude);

    onLocate?.();
    setNotice(null);
    setLocation({ longitude, latitude, accuracyMeters, inCapital, nearest });
    setCardDismissed(false);

    if (moveCamera) {
      const map = mapRef?.getMap();
      if (map) {
        const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (map.getCenterElevation()) map.jumpTo({ elevation: 0 });
        map.easeTo({
          center: [longitude, latitude],
          zoom: inCapital ? Math.max(map.getZoom(), 15.2) : Math.max(map.getZoom(), 14),
          pitch: inCapital ? 38 : 0,
          bearing: 0,
          duration: reduced ? 0 : 620,
        });
      }
    }
  }

  function requestLocation() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setNotice("이 브라우저에서는 위치 기능을 지원하지 않습니다.");
      return;
    }

    stopRefineWatch();
    const requestId = ++requestIdRef.current;
    setLocating(true);
    setNotice(null);

    // 1단계: 캐시·Wi-Fi 기반 빠른 위치로 즉시 화면 이동 후, 2단계에서 고정밀 좌표로 조용히 보정한다.
    let settledFast = false;
    let bestAccuracy = Infinity;

    const startHighAccuracyRefine = (moveOnFirstFix: boolean) => {
      let moved = !moveOnFirstFix;
      watchRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          if (requestIdRef.current !== requestId) return;
          setLocating(false);
          const acc = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 80;
          if (!moved || acc < bestAccuracy * 0.85) {
            bestAccuracy = Math.min(bestAccuracy, acc);
            applyPosition(pos, !moved);
            moved = true;
          }
          if (acc <= 35) stopRefineWatch();
        },
        (error) => {
          if (requestIdRef.current !== requestId) return;
          stopRefineWatch();
          setLocating(false);
          if (settledFast) return;
          if (error.code === error.PERMISSION_DENIED) {
            setNotice("위치 권한을 허용하면 내 주변 역으로 바로 이동합니다.");
          } else if (error.code === error.TIMEOUT) {
            setNotice("위치 확인 시간이 초과되었습니다. 다시 시도해 주세요.");
          } else {
            setNotice("현재 위치를 확인할 수 없습니다.");
          }
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 10_000 },
      );
      watchTimerRef.current = window.setTimeout(stopRefineWatch, 10_000);
    };

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (requestIdRef.current !== requestId) return;
        settledFast = true;
        setLocating(false);
        const acc = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 120;
        bestAccuracy = acc;
        applyPosition(pos, true);
        if (acc > 45) startHighAccuracyRefine(false);
      },
      (error) => {
        if (requestIdRef.current !== requestId) return;
        if (error.code === error.PERMISSION_DENIED) {
          setLocating(false);
          setNotice("위치 권한을 허용하면 내 주변 역으로 바로 이동합니다.");
          return;
        }
        startHighAccuracyRefine(true);
      },
      { enableHighAccuracy: false, timeout: 3_500, maximumAge: 180_000 },
    );
  }

  const accent = theme === "dark" ? "#60a5fa" : "#2563eb";
  const nearestColor = location?.nearest ? getCapitalLineColor(location.nearest.station.line, theme) : accent;

  return (
    <>
      {/* 3D 건물·역사 입체에 가려지지 않도록 DOM 오버레이 마커로 현재 위치를 항상 위에 노출한다. */}
      {location && (
        <Marker longitude={location.longitude} latitude={location.latitude} anchor="center">
          <div
            className="user-location-pin"
            aria-label="현재 내 위치"
            style={{ "--user-loc-color": accent } as CSSProperties}
          >
            <span className="user-location-pulse" aria-hidden="true" />
            <span className="user-location-core" aria-hidden="true" />
          </div>
        </Marker>
      )}

      {!hidden && (
        <button
          type="button"
          className="map-locate-button"
          aria-label="내 위치로 이동"
          aria-busy={locating}
          data-active={location ? "true" : undefined}
          title="내 위치 주변 디테일 보기"
          onClick={requestLocation}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="5" />
            <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
            <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
          </svg>
        </button>
      )}

      {!hidden && notice && (
        <aside className="map-location-banner" role="status" aria-live="polite">
          <span>{notice}</span>
          <button type="button" aria-label="안내 닫기" onClick={() => setNotice(null)}>×</button>
        </aside>
      )}

      {!hidden && !notice && location?.nearest && !cardDismissed && (
        <aside
          className="map-location-banner"
          aria-label="내 주변 가장 가까운 역"
          style={{ "--nearby-line-color": nearestColor } as CSSProperties}
        >
          <i className="map-location-dot" aria-hidden="true" />
          <div className="map-location-copy">
            <strong>{location.nearest.station.name} ({location.nearest.station.lineLabel})</strong>
            <small>
              {location.inCapital
                ? `내 위치에서 ${formatWalkSummary(location.nearest.distanceMeters)}`
                : `수도권 밖 · 가장 가까운 역까지 ${(location.nearest.distanceMeters / 1000).toFixed(1)}km`}
            </small>
          </div>
          <button
            type="button"
            className="map-location-action"
            onClick={() => onSelectStation(location.nearest!.station.id)}
          >
            역 보기
          </button>
          <button type="button" className="map-location-close" aria-label="주변 역 안내 닫기" onClick={() => setCardDismissed(true)}>×</button>
        </aside>
      )}
    </>
  );
}
