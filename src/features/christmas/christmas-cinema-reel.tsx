import { useEffect, useRef, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import { useTrainClockStore } from "../../app/train-clock";
import { useLine2Fleet } from "../subway/line-2-fleet-context";
import "./christmas-cinema-reel.css";

interface ChristmasCaptureBridge {
  setCamera: (pose: { lng: number; lat: number; zoom: number; pitch: number; bearing: number }) => void;
  setSnow: (progress: number) => void;
  areTilesLoaded: () => boolean;
  getLine2TrainNear: (
    lng: number,
    lat: number,
  ) => {
    id: string;
    lng: number;
    lat: number;
    tailLng: number;
    tailLat: number;
    headingDeg: number;
    speedKmh: number;
  } | null;
}

declare global {
  interface Window {
    christmasCaptureBridge?: ChristmasCaptureBridge;
  }
}

interface ReelScene {
  start: number;
  end: number;
  from: { lng: number; lat: number; zoom: number; pitch: number; bearing: number };
  to: { lng: number; lat: number; zoom: number; pitch: number; bearing: number };
}

const REEL_DURATION_SEC = 24;

const REEL_SCENES: readonly ReelScene[] = [
  // 1컷(0~9초): 눈이 쌓이는 서울 도심에서 서울광장 트리·아이스링크·스케이터·상공 산타 썰매·시청역 루돌프 열차로 접근
  {
    start: 0,
    end: 9.0,
    from: { lng: 126.97797, lat: 37.56568, zoom: 16.35, pitch: 56, bearing: 16 },
    to: { lng: 126.97797, lat: 37.56568, zoom: 17.65, pitch: 52, bearing: 56 },
  },
  // 2컷(9~16.5초): 구의–건대입구 2호선 고가 선로 중앙을 따라 루돌프 열차·헤드라이트·선로 잔광 주행 추적
  {
    start: 9.0,
    end: 16.5,
    from: { lng: 127.0846, lat: 37.5375, zoom: 17.65, pitch: 58, bearing: -72 },
    to: { lng: 127.0772, lat: 37.5396, zoom: 17.55, pitch: 56, bearing: -52 },
  },
  // 3컷(16.5~24초): 잠실 롯데월드몰 트리·아이스링크·상공 산타 썰매와 눈 덮인 서울 스카이라인 피날레
  {
    start: 16.5,
    end: 24.0,
    from: { lng: 127.10275, lat: 37.51365, zoom: 17.55, pitch: 54, bearing: -30 },
    to: { lng: 127.1018, lat: 37.5162, zoom: 16.65, pitch: 58, bearing: 14 },
  },
];

function easeInOutSine(x: number): number {
  return -(Math.cos(Math.PI * x) - 1) / 2;
}

function sampleScene(elapsedSec: number) {
  const t = Math.max(0, Math.min(REEL_DURATION_SEC, elapsedSec));
  const scene = REEL_SCENES.find(s => t >= s.start && t <= s.end) ?? REEL_SCENES[REEL_SCENES.length - 1];
  const raw = (t - scene.start) / Math.max(0.01, scene.end - scene.start);
  const k = easeInOutSine(Math.max(0, Math.min(1, raw)));
  const fadeWindow = 0.55;
  const distToStart = t - scene.start;
  const distToEnd = scene.end - t;
  // 장면 경계(0초, 9.5초, 17초, 24초)에서 부드러운 딥-네이비 크로스페이드
  const fadeIn = distToStart < fadeWindow ? 1 - distToStart / fadeWindow : 0;
  const fadeOut = distToEnd < fadeWindow ? 1 - distToEnd / fadeWindow : 0;
  return {
    lng: scene.from.lng + (scene.to.lng - scene.from.lng) * k,
    lat: scene.from.lat + (scene.to.lat - scene.from.lat) * k,
    zoom: scene.from.zoom + (scene.to.zoom - scene.from.zoom) * k,
    pitch: scene.from.pitch + (scene.to.pitch - scene.from.pitch) * k,
    bearing: scene.from.bearing + (scene.to.bearing - scene.from.bearing) * k,
    curtainOpacity: Math.max(fadeIn, fadeOut),
    showGreeting: t >= 18.2 && t <= 23.6,
  };
}

/**
 * X(트위터) 영상 녹화용 24초 자동 시네마틱 카메라 릴.
 * 재생 중에는 지도 조작 UI를 숨기고 부드러운 크로스페이드와 따뜻한 엔딩 문구를 띄운다.
 */
export function ChristmasCinemaReel({
  hidden,
  onForceSnow,
}: {
  hidden: boolean;
  onForceSnow?: (progress: number | null) => void;
}) {
  const { current: mapRef } = useMap();
  const clock = useTrainClockStore();
  const getLine2Fleet = useLine2Fleet();
  const curtainRef = useRef<HTMLDivElement>(null);
  const greetingRef = useRef<HTMLDivElement>(null);
  const [captureMode] = useState(
    () => typeof location !== "undefined" && new URLSearchParams(location.search).get("reel") === "capture",
  );
  const [playing, setPlaying] = useState(
    () => typeof location !== "undefined" && new URLSearchParams(location.search).get("reel") === "1",
  );

  // 외부 결정론적 캡처 스크립트(?reel=capture)가 UI 없는 60fps 프레임을 정밀 제어할 수 있게 브리지를 연다.
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !captureMode) return;
    document.documentElement.dataset.christmasReel = "active";
    window.christmasCaptureBridge = {
      setCamera(pose) {
        map.jumpTo({
          center: [pose.lng, pose.lat],
          zoom: pose.zoom,
          pitch: pose.pitch,
          bearing: pose.bearing,
        });
        map.triggerRepaint();
      },
      setSnow(progress) {
        onForceSnow?.(Math.max(0, Math.min(1, progress)));
      },
      areTilesLoaded() {
        return Boolean(map.isStyleLoaded() && map.areTilesLoaded());
      },
      getLine2TrainNear(targetLng, targetLat) {
        const now = clock.now();
        const trains = getLine2Fleet(now);
        let best: ReturnType<ChristmasCaptureBridge["getLine2TrainNear"]> = null;
        let bestDist = Infinity;
        for (const train of trains) {
          const state = train.getState(now);
          const lead = state.carPoses[0];
          const tail = state.carPoses[state.carPoses.length - 1];
          if (!lead || !tail) continue;
          const d = Math.hypot(lead.coordinate[0] - targetLng, lead.coordinate[1] - targetLat);
          if (d < bestDist) {
            bestDist = d;
            best = {
              id: train.id,
              lng: lead.coordinate[0],
              lat: lead.coordinate[1],
              tailLng: tail.coordinate[0],
              tailLat: tail.coordinate[1],
              headingDeg: (lead.headingRadians * 180) / Math.PI,
              speedKmh: Math.round(train.getMotion(now).speedMetersPerSecond * 3.6),
            };
          }
        }
        return best;
      },
    };
    return () => {
      delete window.christmasCaptureBridge;
      delete document.documentElement.dataset.christmasReel;
      onForceSnow?.(null);
    };
  }, [mapRef, captureMode, clock, getLine2Fleet, onForceSnow]);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !playing) return;

    document.documentElement.dataset.christmasReel = "active";
    const start = performance.now();
    let raf = 0;

    const stop = () => setPlaying(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop();
    };
    const onGesture = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) stop();
    };

    window.addEventListener("keydown", onKey);
    map.on("dragstart", onGesture);
    map.on("wheel", onGesture);

    const tick = (now: number) => {
      const elapsedSec = ((now - start) / 1000) % REEL_DURATION_SEC;
      const frame = sampleScene(elapsedSec);
      map.jumpTo({
        center: [frame.lng, frame.lat],
        zoom: frame.zoom,
        pitch: frame.pitch,
        bearing: frame.bearing,
      });
      if (curtainRef.current) {
        curtainRef.current.style.opacity = frame.curtainOpacity.toFixed(3);
      }
      if (greetingRef.current) {
        greetingRef.current.dataset.visible = frame.showGreeting ? "true" : "false";
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      map.off("dragstart", onGesture);
      map.off("wheel", onGesture);
      delete document.documentElement.dataset.christmasReel;
    };
  }, [mapRef, playing]);

  if (hidden || captureMode) return null;

  return (
    <>
      {playing && <div ref={curtainRef} className="christmas-reel-curtain" aria-hidden="true" />}
      {playing && (
        <div ref={greetingRef} className="christmas-reel-greeting" data-visible="false" aria-hidden="true">
          <p className="christmas-reel-greeting-main">따뜻한 겨울, 서울의 모든 길 위에 작은 행복이 함께하길</p>
          <span className="christmas-reel-greeting-sub">메리 크리스마스 · 서울</span>
        </div>
      )}
      <button
        type="button"
        className="christmas-reel-button"
        aria-pressed={playing}
        onClick={() => setPlaying(prev => !prev)}
        title={playing ? "시네마틱 카메라 정지 (ESC)" : "X 영상 녹화용 24초 자동 카메라 릴 시작"}
      >
        <span className="christmas-reel-dot" aria-hidden="true" />
        {playing ? "릴 정지 (ESC)" : "시네마틱 릴"}
      </button>
    </>
  );
}
