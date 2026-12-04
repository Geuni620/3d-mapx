import {
  Color, DataTexture, EquirectangularReflectionMapping, FloatType, PMREMGenerator, RGBAFormat, Vector3, type WebGLRenderer,
} from "three";
import { lightingProfiles, sunDirection, type LightingTime } from "./lighting-preset";

// 같은 하늘·지평선·태양을 작은 HDR 파노라마로 만들어 거칠기별 반사에 사용한다.
export function skyEnvironment(renderer: WebGLRenderer, time: LightingTime) {
  const profile = lightingProfiles[time], width = 128, height = 64;
  const pixels = new Float32Array(width*height*4);
  const sun = new Vector3(...sunDirection(time)), solar = new Color(profile.sun);
  const sky = new Color(profile.sky), horizon = new Color(profile.horizon), ground = new Color(profile.ground);
  const sample = new Color(), ray = new Vector3();
  for (let j=0; j<height; j++) {
    const elevation = ((j+0.5)/height - 0.5)*Math.PI;
    for (let i=0; i<width; i++) {
      const heading = ((i+0.5)/width - 0.5)*Math.PI*2;
      ray.set(Math.cos(heading)*Math.cos(elevation),Math.sin(elevation),Math.sin(heading)*Math.cos(elevation));
      sample.copy(horizon).lerp(ray.y > 0 ? sky : ground, Math.min(1,Math.sqrt(Math.abs(ray.y))*1.1));
      const glint = Math.pow(Math.max(0,ray.dot(sun)),180)*profile.power*3.8;
      const offset = (j*width+i)*4;
      pixels.set([sample.r+solar.r*glint,sample.g+solar.g*glint,sample.b+solar.b*glint,1],offset);
    }
  }
  const texture = new DataTexture(pixels,width,height,RGBAFormat,FloatType);
  texture.mapping = EquirectangularReflectionMapping; texture.needsUpdate = true;
  const generator = new PMREMGenerator(renderer);
  try { return generator.fromEquirectangular(texture); }
  finally { texture.dispose(); generator.dispose(); }
}
