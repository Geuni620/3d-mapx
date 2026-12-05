import type { Map as LibreMap } from "maplibre-gl";
import { PerspectiveCamera, Scene, WebGPURenderer, type Node } from "three/webgpu";
import { color, exp, float, mix, mx_fractal_noise_float, positionWorld, smoothstep, uniform, vec2, vec3 } from "three/tsl";
import { SkyMesh } from "three/addons/objects/SkyMesh.js";
import type { MapTheme } from "./seoul-daylight";

export async function createCloudSky(canvas: HTMLCanvasElement) {
  const renderer = new WebGPURenderer({ canvas, alpha: false, depth: false, antialias: false });
  try {
    await renderer.init();
  } catch (error) {
    renderer.dispose();
    throw error;
  }
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const sky = new SkyMesh();
  sky.scale.setScalar(100);
  sky.frustumCulled = false;
  sky.showSunDisc.value = 0;
  sky.sunPosition.value.set(-0.65, 0.4, -0.55);
  sky.turbidity.value = 2;
  sky.cloudCoverage.value = 0;
  const night = uniform(0);
  const drift = uniform(0);
  const direction = positionWorld.normalize();
  const elevation = direction.y;
  // 지평선 색은 CSS --map-horizon과 같아야 지면 haze와 하늘 아래끝이 이음매 없이 만난다.
  // 낮은 지면(#eef0e8)보다 아주 조금 차갑고 어둡게, 밤은 검은 지면 위의 옅은 도시 광해 정도로 둔다.
  const horizon = mix(color("#dfe7ea"), color("#171e29"), night);
  const lowSky = mix(color("#9cbcd8"), color("#0b1220"), night);
  const zenith = mix(color("#4d84b4"), color("#040811"), night);
  const atmosphere = (sky.material.colorNode as Node<"vec4">).rgb;
  // 75도 시점에서 하늘 띠는 앙각 약 -2°~+3.5°뿐이라, 지평선 위 몇 도 안에서 빠르게 푸르러지는 지수형 대기 원근을 쓴다.
  const nearHorizon = float(1).sub(exp(elevation.max(0).mul(-22)));
  const base = mix(mix(horizon, lowSky, nearHorizon), zenith, smoothstep(0.1, 0.65, elevation));
  // SkyMesh 산란은 높은 하늘의 미세한 색 변화에만 쓰고, 지평선과 밤에는 CSS 색과 정확히 맞춘다.
  const scatter = smoothstep(0.02, 0.2, elevation).mul(night.oneMinus());
  const scatteredLight = mix(float(1), atmosphere.div(atmosphere.add(1)).mul(0.12).add(0.94), scatter);
  // 낮은 얇은 구름층. 원근이 이미 가로로 늘이므로 노이즈는 등방성으로 두고, 수평선 부근의 무한 압축만 제한한다.
  const plane = direction.xz.div(elevation.add(0.06).max(0.025));
  const cloudPoint = plane.mul(0.85).add(vec2(drift, drift.mul(0.35)));
  const noise = mx_fractal_noise_float(vec3(cloudPoint, 0.74), 5);
  // 먼 구름일수록 대기에 묻혀 옅어지고 지평선 색을 띤다. 미확인 지형처럼 보이는 띠를 만들지 않도록 수평선 밑에서는 사라진다.
  const distance = smoothstep(0, 0.055, elevation);
  const clouds = smoothstep(0.02, 0.48, noise).mul(distance);
  const cloudLit = mix(color("#fbfbf6"), color("#383b46"), night);
  const cloudColor = mix(horizon, cloudLit, distance.mul(0.55).add(0.45));
  sky.material.colorNode = mix(base.mul(scatteredLight), cloudColor, clouds.mul(mix(0.68, 0.4, night)));
  scene.add(sky);
  let lastWidth = 0, lastHeight = 0;
  return {
    draw(tr: LibreMap["transform"], band: number, theme: MapTheme, still: boolean) {
      const scale = Math.min(0.75, 1024 / tr.width);
      const w = Math.max(1, Math.round(tr.width * scale));
      const h = Math.max(1, Math.round(band * scale));
      if (lastWidth !== w || lastHeight !== h) {
        renderer.setSize(w, h, false);
        lastWidth = w;
        lastHeight = h;
      }
      canvas.style.height = band + "px";
      camera.fov = tr.fov;
      camera.rotation.set(tr.pitchInRadians - Math.PI / 2, -tr.bearingInRadians, -tr.rollInRadians, "YXZ");
      // 전체 지도와 같은 시야각·중심점을 유지하면서 하늘이 보이는 윗부분만 그린다.
      camera.setViewOffset(tr.width, tr.height, tr.width / 2 - tr.centerPoint.x,
        tr.height / 2 - tr.centerPoint.y, tr.width, band);
      night.value = theme === "dark" ? 1 : 0;
      drift.value = still ? 0 : (performance.now() / 1000) * 0.008;
      renderer.render(scene, camera);
    },
    dispose() {
      sky.geometry.dispose();
      sky.material.dispose();
      renderer.dispose();
    },
  };
}
