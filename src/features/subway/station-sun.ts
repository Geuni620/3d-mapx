import { DirectionalLight } from "three";

export function stationSun() {
  const sun = new DirectionalLight(0xfff3dd, 2);
  sun.position.set(-50,80,40);
  return sun;
}
