import {
  Camera, DepthTexture, DoubleSide, Matrix4, Mesh, MeshDepthMaterial, PlaneGeometry, Scene,
  ShaderMaterial, Vector2, WebGLRenderTarget, type WebGLRenderer,
} from "three";

// 지도와 깊이 버퍼를 공유하므로 전체 화면 색을 교체하지 않고, 보이는 표면에만 근거리 차폐를 합성한다.
export function createContactShadows() {
  const depth = new DepthTexture(1,1);
  const target = new WebGLRenderTarget(1,1,{ depthTexture: depth });
  const depthMaterial = new MeshDepthMaterial({ side: DoubleSide });
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { depths: { value: depth }, inverseProjection: { value: new Matrix4() },
      size: { value: new Vector2() }, focalLength: { value: 1 } },
    vertexShader: `varying vec2 sampleUv;
      void main() { sampleUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `uniform sampler2D depths;
      uniform mat4 inverseProjection;
      uniform vec2 size;
      uniform float focalLength;
      varying vec2 sampleUv;
      vec3 viewPoint(vec2 uv, float z) {
        vec4 p = inverseProjection * vec4(uv * 2. - 1., z * 2. - 1., 1.);
        return p.xyz / p.w;
      }
      void main() {
        float z = texture2D(depths, sampleUv).r;
        if (z >= 1.) discard;
        vec3 p = viewPoint(sampleUv, z);
        vec3 normal = normalize(cross(dFdx(p), dFdy(p)));
        float radius = 1.65;
        float screenRadius = clamp(radius * focalLength / max(1.,-p.z), 1., 30.);
        float occlusion = 0.;
        for (int i = 0; i < 12; i++) {
          float angle = float(i) * 2.399963;
          vec2 uv = sampleUv + vec2(cos(angle),sin(angle)) * (0.22 + 0.065*float(i)) * screenRadius / size;
          float sampleZ = texture2D(depths,uv).r;
          vec3 delta = viewPoint(uv,sampleZ) - p;
          float dist = max(length(delta),0.001);
          occlusion += max(dot(normal,delta/dist) - 0.10, 0.) * (1.-smoothstep(0.,radius,dist));
        }
        float alpha = min(0.42,occlusion * 0.17);
        if (alpha < 0.005) discard;
        gl_FragDepth = z;
        gl_FragColor = vec4(0.04,0.05,0.065,alpha);
      }`,
  });
  const quad = new Mesh(new PlaneGeometry(2,2),material), screen = new Scene(), screenCamera = new Camera();
  quad.frustumCulled = false; screen.add(quad);
  return {
    draw(renderer: WebGLRenderer, scene: Scene, camera: Camera, width: number, height: number) {
      const w = Math.max(1, Math.round(width*0.5)), h = Math.max(1, Math.round(height*0.5));
      target.setSize(w,h);
      const layers = camera.layers.mask;
      const previousTarget = renderer.getRenderTarget();
      try {
        camera.layers.set(1);
        scene.overrideMaterial = depthMaterial;
        renderer.shadowMap.autoUpdate = false;
        renderer.setRenderTarget(target);
        renderer.clear();
        renderer.render(scene,camera);
      } finally {
        scene.overrideMaterial = null;
        camera.layers.mask = layers;
        renderer.shadowMap.autoUpdate = true;
        renderer.setRenderTarget(previousTarget);
        renderer.setViewport(0,0,width,height);
      }
      material.uniforms.size.value.set(w,h);
      const projection = camera.projectionMatrix.elements;
      material.uniforms.focalLength.value = Math.abs(projection[5]/projection[11])*h*0.5;
      material.uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
      renderer.render(screen,screenCamera);
    },
    dispose() { target.dispose(); depthMaterial.dispose(); quad.geometry.dispose(); material.dispose(); },
  };
}
