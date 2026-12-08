import { useEffect, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import { createPerfMonitor, type PerfSnapshot } from "./perf-monitor";
import "./perf-overlay.css";

function formatDpr(dpr: number): string {
  return Number.isInteger(dpr) ? String(dpr) : dpr.toFixed(2).replace(/0$/, "");
}

function fpsLevel(fps: number): "good" | "warn" | "slow" {
  if (fps <= 0 || fps >= 50) return "good";
  if (fps >= 30) return "warn";
  return "slow";
}

export default function PerfOverlay() {
  const { current: mapReference } = useMap();
  const [collapsed, setCollapsed] = useState(false);
  const [snapshot, setSnapshot] = useState<PerfSnapshot | null>(null);

  useEffect(() => {
    const map = mapReference?.getMap();
    if (!map) return;

    const monitor = createPerfMonitor(map);
    const unsubscribe = monitor.subscribe(setSnapshot);
    return () => {
      unsubscribe();
      monitor.dispose();
    };
  }, [mapReference]);

  const hasFrames = snapshot !== null && snapshot.avgFrameMs > 0;
  const fpsText = hasFrames ? snapshot.fps.toFixed(1) : "—";
  const frameText = hasFrames
    ? `${snapshot.avgFrameMs.toFixed(1)} / ${snapshot.p95FrameMs.toFixed(1)} ms`
    : "—";
  const resolutionText = snapshot
    ? `${snapshot.canvasWidth}×${snapshot.canvasHeight} @${formatDpr(snapshot.dpr)}x`
    : "—";

  return (
    <aside
      className="debug-perf-overlay"
      data-collapsed={collapsed ? "true" : undefined}
      aria-label="WebGL 성능 모니터"
    >
      <div className="debug-perf-header">
        <span className="debug-perf-summary">
          <span className="debug-perf-badge">PERF</span>
          <span
            className="debug-perf-fps"
            data-level={hasFrames ? fpsLevel(snapshot.fps) : "good"}
          >
            {fpsText} FPS
          </span>
        </span>
        <button
          type="button"
          className="debug-perf-toggle"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((prev) => !prev)}
        >
          {collapsed ? "펼치기" : "접기"}
        </button>
      </div>

      {!collapsed && (
        <dl className="debug-perf-metrics">
          <dt>Browser FPS</dt>
          <dd>{fpsText}</dd>
          <dt>Frame (avg/p95)</dt>
          <dd>{frameText}</dd>
          <dt>Map renders/s</dt>
          <dd>{snapshot ? snapshot.mapRendersPerSecond : "—"}</dd>
          <dt>Render CPU (avg)</dt>
          <dd>{snapshot && snapshot.renderCpuMs > 0 ? `${snapshot.renderCpuMs.toFixed(1)} ms` : "—"}</dd>
          <dt>Draw calls</dt>
          <dd>{snapshot ? snapshot.drawCalls.toLocaleString("en-US") : "—"}</dd>
          <dt>Triangles</dt>
          <dd>{snapshot ? snapshot.triangles.toLocaleString("en-US") : "—"}</dd>
          <dt>Resolution</dt>
          <dd>{resolutionText}</dd>
          {snapshot?.heapUsedMB !== null && snapshot?.heapTotalMB !== null && snapshot && (
            <>
              <dt>JS Heap</dt>
              <dd>
                {snapshot.heapUsedMB.toFixed(1)} / {snapshot.heapTotalMB.toFixed(1)} MB
              </dd>
            </>
          )}
        </dl>
      )}
    </aside>
  );
}
