import { useEffect, useRef, useState } from "react";
import {
  ACESFilmicToneMapping,
  AmbientLight,
  AnimationMixer,
  Color,
  DirectionalLight,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  WebGLRenderer,
  type AnimationClip,
  type Object3D,
} from "three";
import { WebGPURenderer } from "three/webgpu";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { createGltfLoader } from "../../../app/gltf-loader";
import {
  createSantaSculptedRig,
  type SantaActionMode,
  type SantaManualPose,
  type SantaSculptParams,
  type SantaSculptedRig,
} from "./santa-sculpted-rig";
import {
  createSantaShaderPalette,
  createStudioSnowField,
  type StudioBackend,
  type StudioSnowField,
} from "./santa-studio-shaders";
import "./santa-asset-studio.css";

type GizmoMode = "off" | "translate" | "rotate" | "scale";
type CameraPreset = "front" | "threeQuarter" | "side" | "back" | "line2";

const INITIAL_SCULPT: SantaSculptParams = {
  belly: 1.04,
  headScale: 1.05,
  beardScale: 1.08,
  hatTilt: 0.0,
  coatColor: "#cf1c32",
  velvetRim: 0.78,
  sparkle: 0.75,
  showSack: true,
  showTrainRoof: true,
};

const INITIAL_MANUAL: SantaManualPose = {
  rightArmPitch: 0.25,
  rightArmWave: -0.3,
  leftArmPitch: 0.15,
  leftArmWave: 0.35,
  bodyYaw: 0,
  jumpHeight: 0,
};

const ACTION_OPTIONS: { id: SantaActionMode; label: string }[] = [
  { id: "loop", label: "전체 8초 루프" },
  { id: "wave", label: "손 흔들기" },
  { id: "spin", label: "360° 뱅글" },
  { id: "groove", label: "덩실덩실" },
  { id: "manse", label: "양손 만세" },
  { id: "idle", label: "대기 포즈" },
  { id: "manual", label: "직접 관절" },
];

const BLENDER_SANTA_GLB_URL = "/christmas/santa-claus.glb";
const LOOP_CLIP_ORDER = ["wave", "spin", "groove", "manse"] as const;

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number]; label: string }> = {
  front: { pos: [0, 1.45, 4.4], target: [0, 1.02, 0], label: "정면" },
  threeQuarter: { pos: [2.55, 1.75, 4.05], target: [0.0, 0.98, 0.0], label: "3/4 뷰" },
  side: { pos: [4.3, 1.4, 0.1], target: [0, 0.98, 0], label: "측면" },
  back: { pos: [-0.4, 1.55, -4.4], target: [0, 0.98, 0], label: "후면" },
  line2: { pos: [3.8, 3.3, 4.5], target: [0, 0.85, 0], label: "2호선 시점" },
};

interface StudioLiveState {
  sculpt: SantaSculptParams;
  action: SantaActionMode;
  manual: SantaManualPose;
  playing: boolean;
  speed: number;
  scrubTime: number;
  showSnow: boolean;
  showGrid: boolean;
  gizmoMode: GizmoMode;
}

/**
 * WebGPU(TSL) / WebGL2(GLSL) 듀얼 백엔드로 3D 산타 에셋을 직접 조형·쉐이더 튜닝·포즈 제어하고
 * `.glb` 파일로 바로 내보내거나 외부 `.glb`를 불러와 테스트하는 독립 3D 에셋 스튜디오.
 */
export function SantaAssetStudio() {
  const viewportRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [requestedBackend, setRequestedBackend] = useState<StudioBackend>(() =>
    typeof navigator !== "undefined" && "gpu" in navigator ? "webgpu" : "webgl",
  );
  const [activeBackendLabel, setActiveBackendLabel] = useState("초기화 중...");
  const [fps, setFps] = useState(60);
  const [triangles, setTriangles] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");

  const [sculpt, setSculpt] = useState<SantaSculptParams>(INITIAL_SCULPT);
  const [action, setAction] = useState<SantaActionMode>("loop");
  const [manual, setManual] = useState<SantaManualPose>(INITIAL_MANUAL);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1.0);
  const [scrubTime, setScrubTime] = useState(0);
  const [showSnow, setShowSnow] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>("off");

  const [externalName, setExternalName] = useState<string | null>(null);
  const [externalClips, setExternalClips] = useState<string[]>([]);
  const [activeClipIndex, setActiveClipIndex] = useState(0);

  // 렌더 루프에서 최신 React 상태를 재마운트 없이 읽기 위한 동기화 ref
  const liveRef = useRef<StudioLiveState>({
    sculpt,
    action,
    manual,
    playing,
    speed,
    scrubTime,
    showSnow,
    showGrid,
    gizmoMode,
  });
  liveRef.current = {
    sculpt,
    action,
    manual,
    playing,
    speed,
    scrubTime,
    showSnow,
    showGrid,
    gizmoMode,
  };

  const sceneApiRef = useRef<{
    setCameraPreset: (preset: CameraPreset) => void;
    exportGlb: () => void;
    loadGlbFile: (file: File) => void;
    loadBlenderMaster: () => void;
    clearExternalGlb: () => void;
    selectClip: (idx: number) => void;
    copyConfigJson: () => void;
    resetTransform: () => void;
  } | null>(null);

  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;

    const scene = new Scene();
    scene.background = new Color("#0a1322");

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new PerspectiveCamera(38, width / height, 0.1, 120);
    camera.position.set(...CAMERA_PRESETS.threeQuarter.pos);

    // 스튜디오 3점 조명 + 랜턴 난색 보조광 + 겨울 하늘 반사광
    const hemi = new HemisphereLight("#cfe2ff", "#1c283d", 1.25);
    const keyLight = new DirectionalLight("#fff4e0", 2.35);
    keyLight.position.set(4.5, 6.8, 5.2);
    const rimLight = new DirectionalLight("#8ec5ff", 1.55);
    rimLight.position.set(-5.2, 4.2, -4.8);
    const warmPoint = new PointLight("#ffb347", 3.2, 6.5, 1.6);
    warmPoint.position.set(-0.88, 0.35, 0.24);
    const ambient = new AmbientLight("#a9c4e6", 0.38);
    scene.add(hemi, keyLight, rimLight, warmPoint, ambient);

    // 바닥 기준 그리드 + 설원 스튜디오 원형 패드
    const grid = new GridHelper(12, 24, "#354a68", "#1b283b");
    grid.position.y = -0.4;
    const floorMat = new MeshStandardMaterial({ color: "#142033", roughness: 0.9, metalness: 0.05 });
    const floorGeo = new PlaneGeometry(26, 26);
    const floor = new Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.41;
    scene.add(floor, grid);

    // 사용자가 편집하는 메인 스테이지 그룹(기즈모 대상)
    const stageGroup = new Group();
    stageGroup.name = "santa-stage-target";
    scene.add(stageGroup);

    let activeRenderer: WebGLRenderer | WebGPURenderer | null = null;
    let orbit: OrbitControls | null = null;
    let transformControls: TransformControls | null = null;
    let palette = createSantaShaderPalette("webgl");
    let rig: SantaSculptedRig | null = null;
    let snowField: StudioSnowField | null = null;

    let externalRoot: Object3D | null = null;
    let externalMixer: AnimationMixer | null = null;
    let externalClipList: AnimationClip[] = [];

    const setup = async () => {
      let resolvedBackend: StudioBackend = requestedBackend;

      if (requestedBackend === "webgpu" && "gpu" in navigator) {
        try {
          const gpuRenderer = new WebGPURenderer({ antialias: true });
          gpuRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
          gpuRenderer.setSize(width, height);
          gpuRenderer.toneMapping = ACESFilmicToneMapping;
          gpuRenderer.toneMappingExposure = 1.1;
          await gpuRenderer.init();
          if (disposed) {
            gpuRenderer.dispose();
            return;
          }
          activeRenderer = gpuRenderer;
          resolvedBackend = "webgpu";
          setActiveBackendLabel("WebGPU (TSL 활성)");
        } catch {
          resolvedBackend = "webgl";
        }
      } else {
        resolvedBackend = "webgl";
      }

      if (!activeRenderer) {
        const glRenderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
        glRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        glRenderer.setSize(width, height);
        glRenderer.toneMapping = ACESFilmicToneMapping;
        glRenderer.toneMappingExposure = 1.1;
        activeRenderer = glRenderer;
        setActiveBackendLabel(requestedBackend === "webgpu" ? "WebGL2 폴백 (GLSL)" : "WebGL2 (GLSL 활성)");
      }

      container.innerHTML = "";
      container.appendChild(activeRenderer.domElement);

      palette.dispose();
      palette = createSantaShaderPalette(resolvedBackend);
      rig = createSantaSculptedRig(palette);
      stageGroup.add(rig.exportRoot);
      scene.add(rig.trainRoofProxy);

      snowField = createStudioSnowField(resolvedBackend);
      scene.add(snowField.mesh);

      orbit = new OrbitControls(camera, activeRenderer.domElement);
      orbit.enableDamping = true;
      orbit.dampingFactor = 0.07;
      orbit.target.set(...CAMERA_PRESETS.threeQuarter.target);
      orbit.update();

      transformControls = new TransformControls(camera, activeRenderer.domElement);
      transformControls.addEventListener("dragging-changed", event => {
        if (orbit) orbit.enabled = !event.value;
      });
      const gizmoHelper = transformControls.getHelper();
      gizmoHelper.visible = false;
      scene.add(gizmoHelper);

      const countTriangles = (rootObj: Object3D) => {
        let triCount = 0;
        rootObj.traverse(obj => {
          if (obj instanceof Mesh && obj.geometry) {
            const idx = obj.geometry.index;
            triCount += idx ? idx.count / 3 : (obj.geometry.attributes.position?.count ?? 0) / 3;
          }
        });
        return Math.round(triCount);
      };

      let externalActiveClipName: string | null = null;
      const playClipByName = (name: string) => {
        if (!externalMixer || externalClipList.length === 0) return;
        if (externalActiveClipName === name) return;
        const idx = externalClipList.findIndex(c => c.name === name);
        if (idx < 0) return;
        externalActiveClipName = name;
        externalMixer.stopAllAction();
        externalMixer.clipAction(externalClipList[idx]).reset().play();
        setActiveClipIndex(idx);
      };

      const mountLoadedGltf = (gltf: { scene: Object3D; animations?: AnimationClip[] }, label: string) => {
        if (disposed) return;
        if (externalRoot) stageGroup.remove(externalRoot);
        externalMixer?.stopAllAction();
        externalRoot = gltf.scene;
        if (rig) rig.exportRoot.visible = false;
        stageGroup.add(externalRoot);
        externalClipList = gltf.animations ?? [];
        externalActiveClipName = null;
        if (externalClipList.length > 0) {
          externalMixer = new AnimationMixer(externalRoot);
          const initialName = externalClipList.some(c => c.name === "wave") ? "wave" : externalClipList[0].name;
          playClipByName(initialName);
        } else {
          externalMixer = null;
        }
        setTriangles(countTriangles(externalRoot));
        setExternalName(label);
        setExternalClips(externalClipList.map((c, i) => c.name || `클립 ${i + 1}`));
        setStatusMessage(`'${label}' 로드 완료 (애니메이션 ${externalClipList.length}개 · ${countTriangles(externalRoot).toLocaleString()} tris)`);
      };

      const loadGlbFromUrl = (url: string, label: string, revokeAfter = false) => {
        const loader = createGltfLoader();
        loader.load(
          url,
          gltf => {
            if (revokeAfter) URL.revokeObjectURL(url);
            mountLoadedGltf(gltf, label);
          },
          undefined,
          err => {
            if (revokeAfter) URL.revokeObjectURL(url);
            setStatusMessage(`GLB 로드 실패: ${String(err)}`);
          },
        );
      };

      setTriangles(countTriangles(rig.exportRoot));
      // 기본 시작 시 오프라인 Blender 마스터 GLB가 있으면 자동 장착
      loadGlbFromUrl(BLENDER_SANTA_GLB_URL, "santa-claus.glb (Blender 5.2)");

      sceneApiRef.current = {
        setCameraPreset(preset) {
          const p = CAMERA_PRESETS[preset];
          camera.position.set(...p.pos);
          orbit?.target.set(...p.target);
          orbit?.update();
        },
        resetTransform() {
          stageGroup.position.set(0, 0, 0);
          stageGroup.rotation.set(0, 0, 0);
          stageGroup.scale.set(1, 1, 1);
          setStatusMessage("위치·회전·크기를 초기화했습니다.");
        },
        copyConfigJson() {
          const payload = {
            backend: resolvedBackend,
            asset: externalRoot ? "blender-glb" : "procedural-rig",
            transform: {
              position: stageGroup.position.toArray().map(v => Number(v.toFixed(3))),
              rotation: [stageGroup.rotation.x, stageGroup.rotation.y, stageGroup.rotation.z].map(v => Number(v.toFixed(3))),
              scale: Number(stageGroup.scale.x.toFixed(3)),
            },
            sculpt: liveRef.current.sculpt,
            action: liveRef.current.action,
            manualPose: liveRef.current.manual,
          };
          void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
          setStatusMessage("현재 산타 3D 설정 JSON을 클립보드에 복사했습니다.");
        },
        exportGlb() {
          const target = externalRoot ?? rig?.exportRoot;
          if (!target) return;
          const exporter = new GLTFExporter();
          exporter.parse(
            target,
            result => {
              if (!(result instanceof ArrayBuffer)) return;
              const blob = new Blob([result], { type: "model/gltf-binary" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = "santa-3d-asset.glb";
              a.click();
              URL.revokeObjectURL(url);
              setStatusMessage(`santa-3d-asset.glb (${Math.round(result.byteLength / 1024)} KB) 내보내기 완료!`);
            },
            err => {
              setStatusMessage(`GLB 내보내기 오류: ${String(err)}`);
            },
            { binary: true },
          );
        },
        loadGlbFile(file) {
          const url = URL.createObjectURL(file);
          loadGlbFromUrl(url, file.name, true);
        },
        loadBlenderMaster() {
          loadGlbFromUrl(BLENDER_SANTA_GLB_URL, "santa-claus.glb (Blender 5.2)");
        },
        clearExternalGlb() {
          if (externalRoot) {
            stageGroup.remove(externalRoot);
            externalRoot = null;
          }
          externalMixer?.stopAllAction();
          externalMixer = null;
          externalClipList = [];
          externalActiveClipName = null;
          if (rig) {
            rig.exportRoot.visible = true;
            setTriangles(countTriangles(rig.exportRoot));
          }
          setExternalName(null);
          setExternalClips([]);
          setStatusMessage("기본 프로시저럴 산타 조형으로 전환했습니다.");
        },
        selectClip(idx) {
          if (!externalMixer || !externalClipList[idx]) return;
          externalActiveClipName = externalClipList[idx].name;
          externalMixer.stopAllAction();
          externalMixer.clipAction(externalClipList[idx]).reset().play();
          setActiveClipIndex(idx);
        },
      };

      let simTime = 0;
      let prevNow = performance.now();
      let fpsFrames = 0;
      let fpsLast = prevNow;

      const tick = (now: number) => {
        if (disposed || !activeRenderer) return;
        const dt = Math.min(0.05, (now - prevNow) / 1000);
        prevNow = now;
        const state = liveRef.current;

        if (state.playing && state.action !== "manual") {
          simTime += dt * state.speed;
        }
        const effectiveTime = state.playing ? simTime : state.scrubTime;

        if (rig) {
          rig.applySculpt(state.sculpt);
          if (!externalRoot) {
            rig.applyPose(effectiveTime, state.action, state.manual);
          }
        }
        if (externalRoot) {
          // 독립 소품(랜턴·선물 보따리) 토글 동기화
          const lanternObj = externalRoot.getObjectByName("Prop_Brass_Lantern");
          const sackObj = externalRoot.getObjectByName("Prop_Gift_Sack");
          if (lanternObj) lanternObj.visible = state.sculpt.showSack;
          if (sackObj) sackObj.visible = state.sculpt.showSack;
          warmPoint.intensity = state.sculpt.showSack ? 3.2 : 0.8;

          if (externalMixer && externalClipList.length > 0) {
            if (state.action === "loop") {
              const slotIdx = Math.floor(effectiveTime / 2.0) % LOOP_CLIP_ORDER.length;
              playClipByName(LOOP_CLIP_ORDER[slotIdx]);
            } else if (state.action !== "manual") {
              playClipByName(state.action);
            }
            if (state.playing) externalMixer.update(dt * state.speed);
            else externalMixer.setTime(state.scrubTime);
          }
        }

        palette.update(effectiveTime, {
          coatColor: state.sculpt.coatColor,
          velvetRim: state.sculpt.velvetRim,
          sparkle: state.sculpt.sparkle,
        });

        if (snowField) {
          snowField.mesh.visible = state.showSnow;
          if (state.showSnow) snowField.update(effectiveTime);
        }
        grid.visible = state.showGrid;

        if (transformControls) {
          const helper = transformControls.getHelper();
          if (state.gizmoMode === "off") {
            transformControls.detach();
            helper.visible = false;
          } else {
            if (transformControls.object !== stageGroup) transformControls.attach(stageGroup);
            transformControls.setMode(state.gizmoMode);
            helper.visible = true;
          }
        }

        orbit?.update();
        void activeRenderer.render(scene, camera);

        fpsFrames += 1;
        if (now - fpsLast >= 500) {
          setFps(Math.round((fpsFrames * 1000) / (now - fpsLast)));
          fpsFrames = 0;
          fpsLast = now;
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    };

    const onResize = () => {
      if (!activeRenderer || !container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      activeRenderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);
    void setup();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      sceneApiRef.current = null;
      orbit?.dispose();
      transformControls?.dispose();
      rig?.dispose();
      palette.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      grid.dispose();
      snowField?.dispose();
      activeRenderer?.dispose();
    };
  }, [requestedBackend]);

  const handleDrop: React.DragEventHandler<HTMLDivElement> = e => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && /\.(glb|gltf)$/i.test(file.name)) {
      sceneApiRef.current?.loadGlbFile(file);
    }
  };

  return (
    <div className="santa-studio-root">
      <header className="santa-studio-topbar">
        <div className="santa-studio-brand">
          <span className="santa-studio-dot" aria-hidden="true" />
          <span>산타 3D 에셋 스튜디오</span>
          <span className="santa-studio-badge">{activeBackendLabel}</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div className="santa-studio-pill-group" role="group" aria-label="렌더 백엔드 전환">
            <button
              type="button"
              className="santa-studio-pill-btn"
              aria-pressed={requestedBackend === "webgpu"}
              onClick={() => setRequestedBackend("webgpu")}
            >
              WebGPU (TSL)
            </button>
            <button
              type="button"
              className="santa-studio-pill-btn"
              aria-pressed={requestedBackend === "webgl"}
              onClick={() => setRequestedBackend("webgl")}
            >
              WebGL2 (GLSL)
            </button>
          </div>

          <div className="santa-studio-pill-group" role="group" aria-label="카메라 프리셋">
            {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map(key => (
              <button
                key={key}
                type="button"
                className="santa-studio-pill-btn"
                onClick={() => sceneApiRef.current?.setCameraPreset(key)}
              >
                {CAMERA_PRESETS[key].label}
              </button>
            ))}
          </div>
        </div>

        <div className="santa-studio-metrics">
          <span>{fps} FPS</span>
          <span>{triangles.toLocaleString()} tris</span>
        </div>
      </header>

      <div className="santa-studio-body">
        <div
          ref={viewportRef}
          className="santa-studio-viewport"
          onDragOver={e => e.preventDefault()}
          onDrop={handleDrop}
        >
          <div className="santa-studio-drop-hint">
            좌클릭 드래그: 회전 · 휠: 줌 · 우클릭: 이동 · .glb 파일을 화면에 드롭하면 바로 장착됩니다
          </div>
        </div>

        <aside className="santa-studio-panel" aria-label="3D 산타 핸들링 툴">
          <section className="santa-studio-section">
            <div className="santa-studio-section-title">기즈모 &amp; 3D 변환</div>
            <div className="santa-studio-grid">
              {(
                [
                  ["off", "기즈모 끄기"],
                  ["translate", "이동 (G)"],
                  ["rotate", "회전 (R)"],
                  ["scale", "크기 (S)"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className="santa-studio-btn"
                  aria-pressed={gizmoMode === mode}
                  onClick={() => setGizmoMode(mode)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="santa-studio-btn"
              onClick={() => sceneApiRef.current?.resetTransform()}
            >
              위치·회전·크기 초기화
            </button>
          </section>

          <section className="santa-studio-section">
            <div className="santa-studio-section-title">동작 &amp; 타임라인</div>
            <div className="santa-studio-grid">
              {ACTION_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  className="santa-studio-btn"
                  aria-pressed={action === opt.id}
                  onClick={() => setAction(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="santa-studio-row">
              <button
                type="button"
                className="santa-studio-btn"
                style={{ flex: 1 }}
                onClick={() => setPlaying(prev => !prev)}
              >
                {playing ? "일시정지" : "재생"}
              </button>
              <span className="santa-studio-field-val">{speed.toFixed(1)}x</span>
            </div>
            <label className="santa-studio-field">
              <span className="santa-studio-field-head">
                <span>속도</span>
                <span className="santa-studio-field-val">{speed.toFixed(2)}x</span>
              </span>
              <input
                className="santa-studio-range"
                type="range"
                min={0.1}
                max={2.2}
                step={0.05}
                value={speed}
                onChange={e => setSpeed(Number(e.target.value))}
              />
            </label>
            {!playing && (
              <label className="santa-studio-field">
                <span className="santa-studio-field-head">
                  <span>프레임 스크럽</span>
                  <span className="santa-studio-field-val">{scrubTime.toFixed(2)}s</span>
                </span>
                <input
                  className="santa-studio-range"
                  type="range"
                  min={0}
                  max={8}
                  step={0.02}
                  value={scrubTime}
                  onChange={e => setScrubTime(Number(e.target.value))}
                />
              </label>
            )}
          </section>

          {action === "manual" && (
            <section className="santa-studio-section">
              <div className="santa-studio-section-title">수동 관절 핸들링</div>
              {(
                [
                  ["rightArmWave", "오른팔 흔들기", -1.4, 1.4],
                  ["rightArmPitch", "오른팔 앞뒤", -1.2, 1.2],
                  ["leftArmWave", "왼팔 흔들기", -1.4, 1.4],
                  ["leftArmPitch", "왼팔 앞뒤", -1.2, 1.2],
                  ["bodyYaw", "몸통 360° 회전", -3.14, 3.14],
                  ["jumpHeight", "점프 높이", 0, 1.2],
                ] as const
              ).map(([key, label, min, max]) => (
                <label key={key} className="santa-studio-field">
                  <span className="santa-studio-field-head">
                    <span>{label}</span>
                    <span className="santa-studio-field-val">{manual[key].toFixed(2)}</span>
                  </span>
                  <input
                    className="santa-studio-range"
                    type="range"
                    min={min}
                    max={max}
                    step={0.02}
                    value={manual[key]}
                    onChange={e => setManual(prev => ({ ...prev, [key]: Number(e.target.value) }))}
                  />
                </label>
              ))}
            </section>
          )}

          <section className="santa-studio-section">
            <div className="santa-studio-section-title">조형 &amp; 쉐이더 튜닝</div>
            <div className="santa-studio-row">
              <span>코트 벨벳 색상</span>
              <input
                type="color"
                className="santa-studio-color"
                value={sculpt.coatColor}
                onChange={e => setSculpt(prev => ({ ...prev, coatColor: e.target.value }))}
              />
            </div>
            {(
              [
                ["belly", "통통함 (배 비율)", 0.75, 1.4],
                ["headScale", "머리 비율", 0.75, 1.45],
                ["beardScale", "수염 볼륨", 0.65, 1.5],
                ["hatTilt", "모자 각도", -0.35, 0.45],
                ["velvetRim", "벨벳 림광 쉐이더", 0, 1.6],
                ["sparkle", "털·눈 스파클 쉐이더", 0, 1.6],
              ] as const
            ).map(([key, label, min, max]) => (
              <label key={key} className="santa-studio-field">
                <span className="santa-studio-field-head">
                  <span>{label}</span>
                  <span className="santa-studio-field-val">{sculpt[key].toFixed(2)}</span>
                </span>
                <input
                  className="santa-studio-range"
                  type="range"
                  min={min}
                  max={max}
                  step={0.02}
                  value={sculpt[key]}
                  onChange={e => setSculpt(prev => ({ ...prev, [key]: Number(e.target.value) }))}
                />
              </label>
            ))}

            <div className="santa-studio-grid">
              <button
                type="button"
                className="santa-studio-btn"
                aria-pressed={sculpt.showSack}
                onClick={() => setSculpt(prev => ({ ...prev, showSack: !prev.showSack }))}
              >
                선물 보따리
              </button>
              <button
                type="button"
                className="santa-studio-btn"
                aria-pressed={sculpt.showTrainRoof}
                onClick={() => setSculpt(prev => ({ ...prev, showTrainRoof: !prev.showTrainRoof }))}
              >
                2호선 지붕 기준
              </button>
              <button
                type="button"
                className="santa-studio-btn"
                aria-pressed={showSnow}
                onClick={() => setShowSnow(prev => !prev)}
              >
                3D 눈 파티클
              </button>
              <button
                type="button"
                className="santa-studio-btn"
                aria-pressed={showGrid}
                onClick={() => setShowGrid(prev => !prev)}
              >
                바닥 그리드
              </button>
            </div>
          </section>

          <section className="santa-studio-section">
            <div className="santa-studio-section-title">GLB 에셋 입출력</div>
            <div className="santa-studio-grid">
              <button
                type="button"
                className="santa-studio-btn santa-studio-btn-primary"
                onClick={() => sceneApiRef.current?.loadBlenderMaster()}
              >
                Blender 마스터 (.glb)
              </button>
              <button
                type="button"
                className="santa-studio-btn"
                onClick={() => sceneApiRef.current?.clearExternalGlb()}
              >
                프로시저럴 조형
              </button>
            </div>
            <button
              type="button"
              className="santa-studio-btn"
              onClick={() => sceneApiRef.current?.exportGlb()}
            >
              현재 씬 GLB 내보내기 (.glb)
            </button>
            <div className="santa-studio-grid">
              <button
                type="button"
                className="santa-studio-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                외부 GLB 열기
              </button>
              <button
                type="button"
                className="santa-studio-btn"
                onClick={() => sceneApiRef.current?.copyConfigJson()}
              >
                설정 JSON 복사
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".glb,.gltf"
              style={{ display: "none" }}
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) sceneApiRef.current?.loadGlbFile(file);
                e.target.value = "";
              }}
            />
            {externalName && (
              <>
                <div className="santa-studio-row">
                  <span style={{ color: "#ffe3a3" }}>로드됨: {externalName}</span>
                  <button
                    type="button"
                    className="santa-studio-btn"
                    onClick={() => sceneApiRef.current?.clearExternalGlb()}
                  >
                    기본 복귀
                  </button>
                </div>
                {externalClips.length > 0 && (
                  <div className="santa-studio-grid-3">
                    {externalClips.map((clipName, idx) => (
                      <button
                        key={`${clipName}-${idx}`}
                        type="button"
                        className="santa-studio-btn"
                        aria-pressed={activeClipIndex === idx}
                        onClick={() => sceneApiRef.current?.selectClip(idx)}
                      >
                        {clipName}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            <div className="santa-studio-status">{statusMessage}</div>
          </section>
        </aside>
      </div>
    </div>
  );
}
