import { MercatorCoordinate } from "maplibre-gl";
import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Mesh,
  type Camera,
  type Scene,
  type ShaderMaterial,
} from "three";
import { getSubwayCarElevation } from "../subway/subway-elevation";
import type { SubwayRouteSampler } from "../subway/subway-route-sampler";
import { createTrackTrailMaterial, updateGlowMaterialUniforms } from "./christmas-glow-shaders";

const TRAIL_SAMPLES = 24;
const TRAIL_LENGTH_METERS = 96;

interface TrailRibbon {
  trackMesh: Mesh;
  trackPos: Float32BufferAttribute;
  reflectMesh: Mesh;
  reflectPos: Float32BufferAttribute;
}

function buildEmptyRibbonGeometry(): { geo: BufferGeometry; pos: Float32BufferAttribute } {
  const positions = new Float32Array(TRAIL_SAMPLES * 2 * 3);
  const uvs = new Float32Array(TRAIL_SAMPLES * 2 * 2);
  const indices: number[] = [];
  for (let i = 0; i < TRAIL_SAMPLES; i += 1) {
    const v = i / (TRAIL_SAMPLES - 1);
    uvs[i * 4] = 0;
    uvs[i * 4 + 1] = v;
    uvs[i * 4 + 2] = 1;
    uvs[i * 4 + 3] = v;
    if (i < TRAIL_SAMPLES - 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new BufferGeometry();
  const pos = new Float32BufferAttribute(positions, 3);
  pos.setUsage(DynamicDrawUsage);
  geo.setAttribute("position", pos);
  geo.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return { geo, pos };
}

export interface RudolphTrackTrails {
  beginFrame: () => void;
  appendTrain: (
    sampler: SubwayRouteSampler,
    tailDistanceMeters: number,
    directionSign: 1 | -1,
    origin: MercatorCoordinate,
  ) => void;
  endFrame: () => void;
  syncUniforms: (camera: Camera, timeSec: number) => void;
  dispose: () => void;
}

/**
 * 크리스마스 모드에서 주행 중인 2호선 루돌프 열차 뒤편 선로 위로
 * 따뜻한 샴페인골드·루비 잔광 리본(고가/한강 구간에서는 하부 수면 반사광 포함)을 그린다.
 */
export function createRudolphTrackTrails(scene: Scene): RudolphTrackTrails {
  const trackMat: ShaderMaterial = createTrackTrailMaterial({
    headColor: 0xffe296,
    tailColor: 0xff3254,
    intensity: 0.88,
  });
  const reflectMat: ShaderMaterial = createTrackTrailMaterial({
    headColor: 0xffc872,
    tailColor: 0xff304f,
    intensity: 0.44,
  });

  const pool: TrailRibbon[] = [];
  let used = 0;

  function acquireRibbon(): TrailRibbon {
    if (used < pool.length) {
      const existing = pool[used++];
      existing.trackMesh.visible = true;
      return existing;
    }
    const track = buildEmptyRibbonGeometry();
    const reflect = buildEmptyRibbonGeometry();
    const trackMesh = new Mesh(track.geo, trackMat);
    const reflectMesh = new Mesh(reflect.geo, reflectMat);
    trackMesh.frustumCulled = false;
    reflectMesh.frustumCulled = false;
    scene.add(trackMesh, reflectMesh);
    const created: TrailRibbon = {
      trackMesh,
      trackPos: track.pos,
      reflectMesh,
      reflectPos: reflect.pos,
    };
    pool.push(created);
    used += 1;
    return created;
  }

  return {
    beginFrame() {
      used = 0;
    },
    appendTrain(sampler, tailDistanceMeters, directionSign, origin) {
      const ribbon = acquireRibbon();
      const tArr = ribbon.trackPos.array as Float32Array;
      const rArr = ribbon.reflectPos.array as Float32Array;
      let hasElevated = false;

      for (let i = 0; i < TRAIL_SAMPLES; i += 1) {
        const u = i / (TRAIL_SAMPLES - 1);
        // 마지막 객차 바로 아래에서 자연스럽게 이어져 뒤편으로 흘러나가도록 배치한다.
        const dist = tailDistanceMeters + directionSign * (10 - u * (TRAIL_LENGTH_METERS + 10));
        const pose = sampler.sample(dist);
        const { altitude } = getSubwayCarElevation(sampler, dist);
        const isElevated = altitude > 6;
        if (isElevated) hasElevated = true;

        const merc = MercatorCoordinate.fromLngLat(
          { lng: pose.coordinate[0], lat: pose.coordinate[1] },
          altitude + 1.15,
        );
        const scale = merc.meterInMercatorCoordinateUnits();
        // headingRadians=0이 북쪽(+Y)이므로 우측 법선 벡터는 (cos, -sin)
        const nx = Math.cos(pose.headingRadians);
        const ny = -Math.sin(pose.headingRadians);
        const cx = merc.x - origin.x;
        const cy = origin.y - merc.y;
        const cz = merc.z - origin.z;

        const trackHalfW = (3.1 + u * 2.1) * scale;
        const base = i * 6;
        tArr[base] = cx - nx * trackHalfW;
        tArr[base + 1] = cy - ny * trackHalfW;
        tArr[base + 2] = cz;
        tArr[base + 3] = cx + nx * trackHalfW;
        tArr[base + 4] = cy + ny * trackHalfW;
        tArr[base + 5] = cz;

        // 고가·한강 교량 아래 수면/지표로 은은하게 번지는 반사 잔광
        const reflectMerc = MercatorCoordinate.fromLngLat(
          { lng: pose.coordinate[0], lat: pose.coordinate[1] },
          0.35,
        );
        const reflectHalfW = (7.2 + u * 4.6) * scale;
        const rz = reflectMerc.z - origin.z;
        rArr[base] = cx - nx * reflectHalfW;
        rArr[base + 1] = cy - ny * reflectHalfW;
        rArr[base + 2] = rz;
        rArr[base + 3] = cx + nx * reflectHalfW;
        rArr[base + 4] = cy + ny * reflectHalfW;
        rArr[base + 5] = rz;
      }

      ribbon.trackPos.needsUpdate = true;
      ribbon.reflectMesh.visible = hasElevated;
      if (hasElevated) ribbon.reflectPos.needsUpdate = true;
    },
    endFrame() {
      for (let i = used; i < pool.length; i += 1) {
        pool[i].trackMesh.visible = false;
        pool[i].reflectMesh.visible = false;
      }
    },
    syncUniforms(camera, timeSec) {
      updateGlowMaterialUniforms(trackMat, camera, timeSec);
      updateGlowMaterialUniforms(reflectMat, camera, timeSec);
    },
    dispose() {
      for (const item of pool) {
        scene.remove(item.trackMesh, item.reflectMesh);
        item.trackMesh.geometry.dispose();
        item.reflectMesh.geometry.dispose();
      }
      pool.length = 0;
      trackMat.dispose();
      reflectMat.dispose();
    },
  };
}
