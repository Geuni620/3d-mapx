// 바닥 재질 시험 구역. 역마다 OSM 도로 자료 한 벌(data/<id>-osm.json)을 두고, 지도 중심에서 가장 가까운 구역 하나만 굽는다.
// 자료는 2026-12-24에 Overpass에서 받았다(ODbL). 기준점 둘레 420m의 way["highway"], 횡단보도·신호등 node,
// relation["highway"="pedestrian"]을 out body geom으로 받은 원본 그대로다.

export interface GroundSite {
  id: string;
  name: string;
  /** 자료를 받은 중심이자 로컬 좌표의 기준점. */
  anchor: [number, number];
  /** 주소에 site=<id>를 줬을 때 여는 시점. */
  view: { center: [number, number]; zoom: number; pitch: number; bearing: number };
}

export const GROUND_SITES: GroundSite[] = [
  // 역사 남서쪽에서 내려다보는 시점. 고층 건물에 가리지 않고 역 남쪽 길의 중앙선과 횡단보도, 역사가 함께 보인다.
  { id: "guui", name: "구의", anchor: [127.0872498, 37.5374052], view: { center: [127.0869, 37.5371], zoom: 18.2, pitch: 58, bearing: 28 } },
  { id: "yeonsinnae", name: "연신내", anchor: [126.92091, 37.619488], view: { center: [126.921478, 37.618885], zoom: 17.9, pitch: 58, bearing: 333 } },
  { id: "gangnam", name: "강남", anchor: [127.027597, 37.497949], view: { center: [127.028118, 37.497122], zoom: 17.9, pitch: 58, bearing: 339 } },
  { id: "city-hall", name: "시청", anchor: [126.977135, 37.566311], view: { center: [126.977589, 37.565502], zoom: 17.8, pitch: 56, bearing: 40 } },
  { id: "hongdae", name: "홍대입구", anchor: [126.923514, 37.556626], view: { center: [126.922606, 37.555996], zoom: 17.9, pitch: 58, bearing: 47 } },
  { id: "jamsil", name: "잠실", anchor: [127.1012, 37.5136], view: { center: [127.100497, 37.512764], zoom: 17.8, pitch: 56, bearing: 328 } },
  { id: "jongno-3ga", name: "종로3가", anchor: [126.991806, 37.572018], view: { center: [126.992827, 37.572198], zoom: 18.3, pitch: 55, bearing: 20 } },
  { id: "yeouido", name: "여의도", anchor: [126.924809, 37.521944], view: { center: [126.924355, 37.521737], zoom: 17.9, pitch: 58, bearing: 52 } },
  { id: "ddp", name: "동대문역사문화공원", anchor: [127.008138, 37.565848], view: { center: [127.008013, 37.566280], zoom: 17.9, pitch: 58, bearing: 24 } },
  // 4호선 고가 역사와 동일로 교차로가 함께 들어오도록 자료 중심에서 서쪽으로 60m 옮긴 기준점.
  { id: "nowon", name: "노원", anchor: [127.061682, 37.655962], view: { center: [127.060660, 37.655719], zoom: 18, pitch: 58, bearing: 74 } },
  { id: "seongsu", name: "성수", anchor: [127.055092, 37.54497], view: { center: [127.054525, 37.544988], zoom: 17.9, pitch: 58, bearing: 111 } },
  { id: "seoul-station", name: "서울역", anchor: [126.972819, 37.55389], view: { center: [126.972819, 37.554699], zoom: 17.8, pitch: 56, bearing: 0 } },
  { id: "itaewon", name: "이태원", anchor: [126.994386, 37.534481], view: { center: [126.993932, 37.534481], zoom: 18, pitch: 56, bearing: 40 } },
];

const files = import.meta.glob<string>("./data/*-osm.json", { query: "?url", import: "default" });

/** 구역의 도로 자료 주소. 고른 구역의 파일만 받도록 주소를 늦게 푼다. */
export function siteDataUrl(site: GroundSite) {
  return files[`./data/${site.id}-osm.json`]();
}

/** 가장 가까운 구역과 그 기준점까지의 거리(m). */
export function nearestGroundSite(lng: number, lat: number) {
  let site = GROUND_SITES[0], distance = Infinity;
  for (const candidate of GROUND_SITES) {
    const east = (lng - candidate.anchor[0]) * 111320 * Math.cos(lat * Math.PI / 180), north = (lat - candidate.anchor[1]) * 110950;
    const d = Math.hypot(east, north);
    if (d < distance) { site = candidate; distance = d; }
  }
  return { site, distance };
}
