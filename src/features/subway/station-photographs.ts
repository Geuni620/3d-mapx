import photosJson from "./data/station-photos-2026.json?raw";
import guides from "./data/station-guides-2026.json";
import { siteForPhoto } from "./station-sites";

// 현장 조명과 카메라 화이트밸런스가 다르므로 마감은 사진에서 확인한 계열색으로 표현한다.
export const floorColors = {
  gray: "#979b99", sand: "#bcae98", brown: "#a18e7c", cream: "#cec7b7",
  rose: "#b7a39a", charcoal: "#717878",
};
export type FloorFinish = keyof typeof floorColors;
export interface PlatformAppearance {
  floor?: FloorFinish;
  roof?: "flat" | "arch" | "pitched" | "steel" | "skylight" | "exposed" | "open";
  pillar?: "round" | "square";
  roofColor?: string;
  pillarColor?: string;
  pattern?: "checker" | "crossbands" | "diagonal" | "small-tiles";
  stripe?: string;
  hangingSign?: "transfer-exit";
  continuousLighting?: true;
  screenDoors?: true;
  tactile?: true;
}
export interface StationPhoto {
  /** 양수는 Commons 문서 번호, 음수는 sourceUrl을 가진 다른 원출처의 로컬 식별자다. */
  page: number;
  stations: string[];
  subject: "승강장" | "공용 승강장" | "대합실" | "출입구" | "공용 출입구" | "공용 환승공간" | "공용 연결통로" | "역사 외관" | "역명 표지" | "역 앞 광장" | "출입구 주변";
  file: string;
  taken: string;
  view?: string;
  author: string;
  license: "CC0" | "CC BY 4.0" | "CC BY-SA 4.0" | "공공누리 제1유형";
  sourceUrl?: string;
  editNote?: string;
  note: string;
  platform?: PlatformAppearance;
  facade?: "rounded-glass" | "elevated-blue" | "green-grid";
  publicSpace?: "blue-tile-hall" | "transfer-hall" | "mall-passage" | "metal-entrance" | "gray-street-entrance" | "blue-portal" | "exit-pylon" | "tiled-nameboard" | "transfer-sign-wall";
  wallStripe?: string;
}

export const stationPhotos: StationPhoto[] = JSON.parse(photosJson);
export const guideStations = new Set(guides);
const byStation = new Map<string, StationPhoto[]>();
for (const photo of stationPhotos) {
  for (const id of photo.stations) {
    const records = byStation.get(id) ?? [];
    records.push(photo);
    byStation.set(id, records);
  }
}
const priority: Record<StationPhoto["subject"], number> = { "승강장": 0, "공용 승강장": 0, "역사 외관": 1, "대합실": 2, "출입구": 3,
  "공용 출입구": 3, "공용 환승공간": 4, "공용 연결통로":4, "역명 표지": 5, "역 앞 광장":6, "출입구 주변":6 };
for (const items of byStation.values()) items.sort((a,b)=>
  Number(siteForPhoto.has(b.page))-Number(siteForPhoto.has(a.page)) || priority[a.subject]-priority[b.subject]);
export const photographedStations = new Set(byStation.keys());
const empty: StationPhoto[] = [];
export function photosForStation(id: string) { return byStation.get(id) ?? empty; }
export function photoUrl(photo: StationPhoto) { return `/station-photos-2026/${photo.page}.webp`; }
export function photoSource(photo: StationPhoto) {
  return photo.sourceUrl ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(photo.file.replaceAll(" ", "_"))}`;
}
export const photoLicenses = {
  "공공누리 제1유형": "https://www.kogl.or.kr/info/licenseType1.do",
  "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
  "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
  "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
};
export const guideDataUrl = "https://www.data.go.kr/data/15004974/fileData.do";
