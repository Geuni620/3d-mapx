// 바닥 재질 시험을 살펴볼 때 여는 대표 시점. 바닥 자체는 수도권 어디서나 깔리고, 여기는 주소에 site=<id>를 줬을 때 옮겨 갈 자리만 적는다.

export interface GroundSite {
  id: string;
  name: string;
  view: { center: [number, number]; zoom: number; pitch: number; bearing: number };
}

export const GROUND_SITES: GroundSite[] = [
  // 역사 남서쪽에서 내려다보는 시점. 고층 건물에 가리지 않고 역 남쪽 길의 중앙선과 횡단보도, 역사가 함께 보인다.
  { id: "guui", name: "구의", view: { center: [127.0869, 37.5371], zoom: 18.2, pitch: 58, bearing: 28 } },
  { id: "yeonsinnae", name: "연신내", view: { center: [126.921478, 37.618885], zoom: 17.9, pitch: 58, bearing: 333 } },
  { id: "gangnam", name: "강남", view: { center: [127.028118, 37.497122], zoom: 17.9, pitch: 58, bearing: 339 } },
  { id: "city-hall", name: "시청", view: { center: [126.977589, 37.565502], zoom: 17.8, pitch: 56, bearing: 40 } },
  { id: "hongdae", name: "홍대입구", view: { center: [126.922606, 37.555996], zoom: 17.9, pitch: 58, bearing: 47 } },
  { id: "jamsil", name: "잠실", view: { center: [127.100497, 37.512764], zoom: 17.8, pitch: 56, bearing: 328 } },
  { id: "jongno-3ga", name: "종로3가", view: { center: [126.992827, 37.572198], zoom: 18.3, pitch: 55, bearing: 20 } },
  { id: "yeouido", name: "여의도", view: { center: [126.924355, 37.521737], zoom: 17.9, pitch: 58, bearing: 52 } },
  { id: "ddp", name: "동대문역사문화공원", view: { center: [127.008013, 37.566280], zoom: 17.9, pitch: 58, bearing: 24 } },
  { id: "nowon", name: "노원", view: { center: [127.060660, 37.655719], zoom: 18, pitch: 58, bearing: 74 } },
  { id: "seongsu", name: "성수", view: { center: [127.054525, 37.544988], zoom: 17.9, pitch: 58, bearing: 111 } },
  { id: "seoul-station", name: "서울역", view: { center: [126.972819, 37.554699], zoom: 17.8, pitch: 56, bearing: 0 } },
  { id: "itaewon", name: "이태원", view: { center: [126.993932, 37.534481], zoom: 18, pitch: 56, bearing: 40 } },
];
