import {
  AdditiveBlending,
  Color,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  ShaderMaterial,
  type Material,
} from "three";
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";
import {
  abs,
  color as tslColor,
  dot,
  float,
  max,
  mix,
  normalView,
  positionLocal,
  positionViewDirection,
  pow,
  sin,
  time as tslTime,
  uniform,
} from "three/tsl";

export type StudioBackend = "webgpu" | "webgl";

export interface SantaShaderPalette {
  velvetCoat: Material;
  darkSack: Material;
  fluffyFur: Material;
  skin: Material;
  boots: Material;
  gold: Material;
  eyes: Material;
  lanternGlow: Material;
  update: (timeSec: number, opts: { coatColor: string; velvetRim: number; sparkle: number }) => void;
  dispose: () => void;
}

export interface StudioSnowField {
  mesh: InstancedMesh;
  update: (timeSec: number) => void;
  dispose: () => void;
}

/**
 * WebGL2용 커스텀 GLSL 벨벳 림광 PBR 쉐이더.
 * MeshStandardMaterial의 PBR 조명을 유지하면서 onBeforeCompile로
 * 시선 기반 프레넬 벨벳 광택과 따뜻한 가장자리 림광을 합성한다.
 */
function createGlslVelvetMaterial(hex: string, roughness: number): {
  material: MeshStandardMaterial;
  rimUniform: { value: number };
} {
  const rimUniform = { value: 0.72 };
  const mat = new MeshStandardMaterial({
    color: new Color(hex),
    roughness,
    metalness: 0.06,
  });
  mat.onBeforeCompile = shader => {
    shader.uniforms.uVelvetRim = rimUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uVelvetRim;`,
      )
      .replace(
        "#include <dithering_fragment>",
        `vec3 vDir = normalize(vViewPosition);
        float fresnel = pow(1.0 - clamp(dot(normalize(normal), vDir), 0.0, 1.0), 2.6);
        vec3 warmRim = vec3(1.0, 0.78, 0.56) * fresnel * uVelvetRim * 0.72;
        float fuzz = pow(1.0 - clamp(dot(normalize(normal), vDir), 0.0, 1.0), 1.3) * 0.14 * uVelvetRim;
        gl_FragColor.rgb += warmRim + diffuseColor.rgb * fuzz;
        #include <dithering_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `santa-velvet-glsl-${roughness}`;
  return { material: mat, rimUniform };
}

/**
 * WebGL2용 커스텀 GLSL 눈·털 미세 반짝임(마이크로 스파클) PBR 쉐이더.
 */
function createGlslSparkleFurMaterial(): {
  material: MeshStandardMaterial;
  sparkleUniform: { value: number };
  timeUniform: { value: number };
} {
  const sparkleUniform = { value: 0.75 };
  const timeUniform = { value: 0 };
  const mat = new MeshStandardMaterial({
    color: new Color("#fbf8f3"),
    roughness: 0.82,
    metalness: 0.02,
  });
  mat.onBeforeCompile = shader => {
    shader.uniforms.uSparkle = sparkleUniform;
    shader.uniforms.uTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSantaLocalPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSantaLocalPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uSparkle;
        uniform float uTime;
        varying vec3 vSantaLocalPos;`,
      )
      .replace(
        "#include <dithering_fragment>",
        `vec3 vDirF = normalize(vViewPosition);
        float rimF = pow(1.0 - clamp(dot(normalize(normal), vDirF), 0.0, 1.0), 2.2);
        float grid = sin(vSantaLocalPos.x * 38.0 + uTime * 2.2)
          * sin(vSantaLocalPos.y * 41.0 - uTime * 1.7)
          * sin(vSantaLocalPos.z * 36.0 + uTime * 2.6);
        float glint = smoothstep(0.76, 0.98, abs(grid)) * uSparkle;
        gl_FragColor.rgb += vec3(0.86, 0.94, 1.0) * rimF * 0.22 + vec3(1.0, 0.96, 0.85) * glint * 0.55;
        #include <dithering_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => "santa-fur-sparkle-glsl";
  return { material: mat, sparkleUniform, timeUniform };
}

/**
 * WebGPU용 TSL(Three Shading Language) 노드 기반 벨벳 림광·스파클 머티리얼 세트.
 */
function createTslVelvetMaterial(hex: string, roughness: number) {
  const rimU = uniform(0.72);
  const mat = new MeshStandardNodeMaterial({
    color: new Color(hex),
    roughness,
    metalness: 0.06,
  });
  const ndotv = max(dot(normalView, positionViewDirection), float(0));
  const fresnel = pow(float(1).sub(ndotv), float(2.6));
  mat.emissiveNode = tslColor("#ffc98e").mul(fresnel).mul(rimU).mul(0.68);
  return { material: mat, rimU };
}

function createTslSparkleFurMaterial() {
  const sparkleU = uniform(0.75);
  const mat = new MeshStandardNodeMaterial({
    color: new Color("#fbf8f3"),
    roughness: 0.82,
    metalness: 0.02,
  });
  const ndotv = max(dot(normalView, positionViewDirection), float(0));
  const rim = pow(float(1).sub(ndotv), float(2.2));
  const wave = sin(positionLocal.x.mul(36).add(tslTime.mul(2.1)))
    .mul(sin(positionLocal.y.mul(39).sub(tslTime.mul(1.7))))
    .mul(sin(positionLocal.z.mul(34).add(tslTime.mul(2.4))));
  const glint = pow(max(wave, float(0)), float(5)).mul(sparkleU);
  mat.emissiveNode = tslColor("#d8ecff").mul(rim).mul(0.24).add(tslColor("#fff5d6").mul(glint).mul(0.85));
  return { material: mat, sparkleU };
}

function createLanternGlowMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        float facing = clamp(abs(dot(normalize(vNormalV), normalize(vViewDir))), 0.0, 1.0);
        float pulse = 0.92 + 0.08 * sin(uTime * 3.4);
        float core = pow(facing, 4.6) * 0.44;
        float outer = pow(facing, 2.2) * 0.14;
        float alpha = clamp((core + outer) * pulse, 0.0, 1.0);
        vec3 col = mix(vec3(1.0, 0.66, 0.24), vec3(1.0, 0.96, 0.82), pow(facing, 2.4));
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });
}

function createTslLanternGlowMaterial(): MeshBasicNodeMaterial {
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });
  const facing = abs(dot(normalView, positionViewDirection));
  const pulse = float(0.92).add(sin(tslTime.mul(3.4)).mul(0.08));
  const core = pow(facing, float(4.6)).mul(0.44);
  const outer = pow(facing, float(2.2)).mul(0.14);
  mat.colorNode = mix(tslColor("#ffa83d"), tslColor("#fff6d1"), pow(facing, float(2.4)));
  mat.opacityNode = core.add(outer).mul(pulse);
  return mat;
}

/**
 * WebGPU(WGSL)와 WebGL2 양쪽에서 모두 에러 없이 동작하는 3D 눈송이·황금 빛가루 InstancedMesh를 생성한다.
 * WebGPU에서는 pointUV(gl_PointCoord)가 지원되지 않으므로 저폴리 3D 결정 인스턴스로 입체 보케를 표현한다.
 */
export function createStudioSnowField(backend: StudioBackend): StudioSnowField {
  const count = 220;
  const geo = new IcosahedronGeometry(0.026, 0);
  const mat: Material =
    backend === "webgpu"
      ? new MeshBasicNodeMaterial({
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
          blending: AdditiveBlending,
          toneMapped: false,
        })
      : new MeshBasicMaterial({
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
          blending: AdditiveBlending,
          toneMapped: false,
        });

  const mesh = new InstancedMesh(geo, mat, count);
  mesh.name = "studio-snow-field";
  mesh.frustumCulled = false;

  const baseX = new Float32Array(count);
  const baseY = new Float32Array(count);
  const baseZ = new Float32Array(count);
  const seeds = new Float32Array(count);
  const scales = new Float32Array(count);
  const snowCol = new Color("#e6f2ff");
  const goldCol = new Color("#ffdd8a");

  for (let i = 0; i < count; i += 1) {
    const a = i * 2.39996;
    const r = 1.65 + ((i * 37) % 100) / 14;
    baseX[i] = Math.cos(a) * r;
    baseY[i] = ((i * 53) % 100) / 11.5;
    baseZ[i] = Math.sin(a) * r;
    seeds[i] = (i * 0.6180339) % 1;
    scales[i] = 0.6 + ((i * 29) % 100) / 85;
    mesh.setColorAt(i, seeds[i] > 0.78 ? goldCol : snowCol);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const dummy = new Object3D();
  const mat4 = new Matrix4();

  const update = (timeSec: number) => {
    for (let i = 0; i < count; i += 1) {
      const s = seeds[i];
      const y = (((baseY[i] - timeSec * (0.42 + s * 0.48)) % 8.4) + 8.4) % 8.4 - 0.6;
      const x = baseX[i] + Math.sin(timeSec * 0.8 + s * 19.0) * 0.35;
      const z = baseZ[i] + Math.cos(timeSec * 0.7 + s * 23.0) * 0.3;
      const pulse = scales[i] * (0.75 + 0.25 * Math.sin(timeSec * 2.6 + s * 29.0));
      dummy.position.set(x, y, z);
      dummy.rotation.set(timeSec * 0.6 + s * 6.0, timeSec * 0.4 + s * 9.0, 0);
      dummy.scale.setScalar(pulse);
      dummy.updateMatrix();
      mat4.copy(dummy.matrix);
      mesh.setMatrixAt(i, mat4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);

  return {
    mesh,
    update,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * 선택한 렌더 백엔드(WebGPU TSL vs WebGL2 GLSL)에 맞는 산타 커스텀 쉐이더 팔레트를 생성한다.
 */
export function createSantaShaderPalette(backend: StudioBackend): SantaShaderPalette {
  const skin = new MeshStandardMaterial({ color: "#f7d5bc", roughness: 0.58, metalness: 0.02 });
  const boots = new MeshStandardMaterial({ color: "#1d1f26", roughness: 0.36, metalness: 0.18 });
  const gold = new MeshStandardMaterial({ color: "#ffd25c", roughness: 0.24, metalness: 0.82 });
  const eyes = new MeshStandardMaterial({ color: "#12151e", roughness: 0.12, metalness: 0.2 });

  if (backend === "webgpu") {
    const coat = createTslVelvetMaterial("#cf1c32", 0.68);
    const sack = createTslVelvetMaterial("#8f182a", 0.78);
    const fur = createTslSparkleFurMaterial();
    const tslLantern = createTslLanternGlowMaterial();
    return {
      velvetCoat: coat.material,
      darkSack: sack.material,
      fluffyFur: fur.material,
      skin,
      boots,
      gold,
      eyes,
      lanternGlow: tslLantern,
      update(_timeSec, opts) {
        coat.material.color.set(opts.coatColor);
        coat.rimU.value = opts.velvetRim;
        sack.rimU.value = opts.velvetRim * 0.75;
        fur.sparkleU.value = opts.sparkle;
      },
      dispose() {
        for (const m of [coat.material, sack.material, fur.material, skin, boots, gold, eyes, tslLantern]) {
          m.dispose();
        }
      },
    };
  }

  const lanternGlow = createLanternGlowMaterial();
  const coat = createGlslVelvetMaterial("#cf1c32", 0.68);
  const sack = createGlslVelvetMaterial("#8f182a", 0.78);
  const fur = createGlslSparkleFurMaterial();
  return {
    velvetCoat: coat.material,
    darkSack: sack.material,
    fluffyFur: fur.material,
    skin,
    boots,
    gold,
    eyes,
    lanternGlow,
    update(timeSec, opts) {
      coat.material.color.set(opts.coatColor);
      coat.rimUniform.value = opts.velvetRim;
      sack.rimUniform.value = opts.velvetRim * 0.75;
      fur.sparkleUniform.value = opts.sparkle;
      fur.timeUniform.value = timeSec;
      lanternGlow.uniforms.uTime.value = timeSec;
    },
    dispose() {
      for (const m of [coat.material, sack.material, fur.material, skin, boots, gold, eyes, lanternGlow]) {
        m.dispose();
      }
    },
  };
}
