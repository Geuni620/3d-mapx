import raw from "./data/station-surface-materials.json?raw";
import { photosForStation } from "./station-photographs";

export type SurfaceKind = "floor" | "roof" | "door" | "wall" | "entrance" | "sign" | "facade" | "fascia" | "panel";
export interface PhotoSurface { page: number; surface: SurfaceKind; file: string; aspect: number }
type Sprite = { x:number; y:number; width:number; height:number };
const catalog: { materials: PhotoSurface[]; floors: Record<string,Sprite> } = JSON.parse(raw);
const byPhoto = new Map<number,PhotoSurface[]>();
for (const material of catalog.materials) {
  const surfaces = byPhoto.get(material.page) ?? [];
  surfaces.push(material);
  byPhoto.set(material.page,surfaces);
}
export const floorSprites = catalog.floors;
export const surfaceKindNames: Record<SurfaceKind,string> = {
  floor:"바닥",roof:"지붕·천장",door:"문",wall:"벽면",entrance:"출입구",sign:"표지",facade:"외벽",fascia:"차양 앞면",panel:"외장 패널",
};
const empty: PhotoSurface[] = [];
export function surfacesForPhoto(page: number) { return byPhoto.get(page) ?? empty; }
export function surfaceForPhoto(page: number) { return surfacesForPhoto(page)[0]; }
export function surfaceUrl(surface: PhotoSurface) { return `/station-surfaces-2026/${surface.file}`; }
export function platformFloor(ids: string[]) {
  // 공용 승강장은 촬영본 자체에 두 노선이 명시된 경우에만 마감을 공유한다.
  return ids.length ? photosForStation(ids[0]).find(photo =>
    (photo.subject === "승강장" || photo.subject === "공용 승강장") &&
    floorSprites[photo.page] && ids.every(id => photo.stations.includes(id)))?.page : undefined;
}
