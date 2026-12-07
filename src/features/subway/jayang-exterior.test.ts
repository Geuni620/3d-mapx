import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JAYANG_ID, JAYANG_PHOTO_ID, jayangCamera } from "./jayang-exterior";
import { photosForStation } from "./station-photographs";
import { stationFacilities, STRUCTURES } from "./station-facilities";

describe("자양역 외관 시범", () => {
  it("2026년 동측 외관 사진과 해당 역의 외곽·높이를 사용한다", () => {
    const photo = photosForStation(JAYANG_ID).find(p => p.page === JAYANG_PHOTO_ID);
    expect(photo).toMatchObject({ taken: "2026-04-16", file: "Jayang Station 20260416.jpg", license: "CC BY 4.0" });
    expect(stationFacilities(JAYANG_ID).some(f => f.properties.osm === "way/946455007")).toBe(true);
    expect(STRUCTURES[JAYANG_ID]?.depth).toBe(-14.29);
  });
  it("지도와 비교 뷰가 읽을 GLB에 촬영면과 무문자 외장, 따로 분리한 출구 표지가 내장된다", () => {
    const bytes = readFileSync("public/station-models/jayang-exterior.glb");
    expect(bytes.toString("ascii",0,4)).toBe("glTF");
    expect(bytes.readUInt32LE(4)).toBe(2);
    expect(bytes.readUInt32LE(8)).toBe(bytes.length);
    const gltf = JSON.parse(bytes.toString("utf8",20,20+bytes.readUInt32LE(12)));
    expect(gltf.extensionsUsed).toContain("EXT_meshopt_compression");
    expect(gltf.extensionsRequired).toContain("EXT_meshopt_compression");
    expect(gltf.extensionsUsed).toContain("EXT_texture_webp");
    for (const name of ["signed-east-wall","plain-panel","exit-two-sign"]) {
      const mat = gltf.materials.find((m: { name: string }) => m.name === name);
      const texture = gltf.textures[mat.pbrMetallicRoughness.baseColorTexture.index];
      const image = gltf.images[texture.extensions?.EXT_texture_webp?.source ?? texture.source];
      expect(image.mimeType).toBe("image/webp");
      expect(gltf.bufferViews[image.bufferView].byteLength).toBeGreaterThan(1000);
    }
    expect(jayangCamera(true,false).zoom).toBeGreaterThan(jayangCamera(false,false).zoom);
    expect(jayangCamera(false,true).zoom).toBeLessThan(jayangCamera(false,false).zoom);
  });
});
