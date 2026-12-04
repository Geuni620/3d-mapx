import districtRaw from "./data/development-districts.json?raw";
import futureRaw from "../travel-time/data/future-lines.json?raw";
import alignments from "./data/rail-alignments.json";
import type { FutureLineData } from "../travel-time/travel-time-data";

export type Bounds = [west: number, south: number, east: number, north: number];
export type DistrictKind = "공공주택" | "택지개발" | "도시개발";
interface District {
  id: string; name: string; kind: DistrictKind; stage: string; location: string;
  plannedPopulation:number|null;
  mapStage?: string; period?: string; area?: string; law?: string; operator?: string;
  bounds?: Bounds; center?: [number, number];
}
export const DISTRICTS: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, District> &
  { asOf: string; missing: District[] } = JSON.parse(districtRaw);
export const districtList = [...DISTRICTS.features.map(f => f.properties), ...DISTRICTS.missing]
  .sort((a, b) => a.name.localeCompare(b.name, "ko"));
export const districtOverview = DISTRICTS.features.reduce<Bounds>((all, { properties }) => {
  const [w, s, e, n] = properties.bounds!;
  return [Math.min(w, all[0]), Math.min(s, all[1]), Math.max(e, all[2]), Math.max(n, all[3])];
}, [Infinity, Infinity, -Infinity, -Infinity]);
const populationNumber = new Intl.NumberFormat("ko-KR");
export function plannedPopulationText(population: number | null) {
  return population === null ? "계획인구 미기재" : `계획인구 ${populationNumber.format(population)}명`;
}

export const districtLabels = { type: "FeatureCollection" as const, features: DISTRICTS.features.map(({ properties: district }) => {
  const name = district.name.replace(/\s*(공공주택지구|택지개발사업(?: 예정지구)?|도시개발(?:구역|사업))$/, "");
  const population = district.plannedPopulation;
  return {
    type: "Feature" as const,
    properties: {
      id: district.id, name,
      compact: population === null ? name : `${name} · ${populationNumber.format(population)}명`,
      detail: `${name}\n${plannedPopulationText(population)}`,
    },
    geometry: { type: "Point" as const, coordinates: district.center! },
  };
}) };

export interface RailProject {
  id: string; name: string; stage: string; note: string; schedule: string; geometryNote: string;
  paths: number[][][]; points: { name: string; coordinate: number[] }[];
  sources: { org: string; url: string }[];
}

const catalog: FutureLineData = JSON.parse(futureRaw);
const newRails: RailProject[] = [
  { id:"gtxa-changneung", name:"GTX-A 창릉역 신설", stage:"공사 중",
    note:"고양창릉 공공주택지구에 신설하는 GTX-A 정거장이다. 고양은평선과의 환승을 계획하고 있다. 실시계획 12차 변경 고시의 창릉역 반영 여부는 확인 불가.",
    schedule:"2030년 개통 예정(LH 2026-09-30) · 경로 계산 미반영", geometryNote:"OSM 공사 정거장 위치 · 고양창릉 사업지구 경계",
    paths:[], points:[{name:"창릉(가칭)",coordinate:[126.8783923,37.6225834]}],
    sources:[{org:"국토교통부 · 실시계획 변경",url:"https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=642889"},
      {org:"LH · 환승·개통 목표",url:"https://www.xn--3-3u6ey6lv7rsa.kr/kor/CMS/Board/Board.do?board_seq=516&mCode=MN024&mgr_seq=12&mode=view"},
      {org:"OSM · 공사 위치",url:"https://www.openstreetmap.org/node/12455789589"}]},
  { id:"gtxa-pyeongtaek", name:"GTX-A 평택지제 연장", stage:"실시설계",
    note:"동탄에서 평택지제까지 연장하는 사업이다. 평택지제역은 평택지제역세권 공공주택지구의 동측에 접한다.",
    schedule:"2026년 5월 설계 착수 · 2027년 하반기 설계 완료 예정", geometryNote:"동탄·평택지제 기존역 위치 · 장래 선형 미확보",
    paths:[], points:[{name:"동탄(기존역)",coordinate:[127.095525,37.200234]},
      {name:"평택지제(기존역)",coordinate:[127.0702708,37.0198026]}],
    sources:[{org:"평택시 의회 답변 · 설계 일정",url:"https://clik.nanet.go.kr/minutes/viewer.do?DOCID=CLIKC3083885159465247&collection=minutes"},
      {org:"경기도의회 · 추진 단계",url:"https://kms.ggc.go.kr/cms/mntsViewer.do?mntsId=15636"},
      {org:"LH · 공공주택지구",url:"https://www.lh.or.kr/boardDownload.es?bid=0034&list_no=725720&seq=3"}]},
  { id: "okjeong-pocheon", name: "옥정–포천 광역철도", stage: "공사 중",
    note: "양주 고읍지구에서 옥정을 거쳐 포천 군내면까지 16.9km, 신설 정거장 4곳.",
    schedule: "공식 목표는 2030년 하반기 공사 완료. 2031년 조정 보도는 공식 확인 불가.", geometryNote: "OSM에 등록된 공사 선형",
    paths: alignments["okjeong-pocheon"].map(w => w.path), points: [],
    sources: [{ org: "경기도 · 사업계획 승인", url: "https://gnews.gg.go.kr/briefing/brief_gongbo_view.do?BS_CODE=s017&number=66542" },
      { org: "경기도의회 · 공사 현황", url: "https://kms.ggc.go.kr/cms/mntsViewer.do?mntsId=15636" }] },
  { id: "dongtan-tram", name: "동탄 도시철도", stage: "우선시공분 착수",
    note: "망포·병점 방면과 동탄역을 연결하는 트램 사업. 2026년 11월 1단계 우선시공분 착수.",
    schedule: "2027년 8월 본공사 착공 목표", geometryNote: "OSM 계획 선형 일부 · 시공 구간과 다를 수 있음",
    paths: alignments["dongtan-tram"].map(w => w.path), points: [],
    sources: [{ org: "화성특례시 · 착수식", url: "https://www.hscity.go.kr/www/user/bbs/BD_selectBbs.do?q_bbsCode=1051&q_bbscttSn=20261102155554023" },
      { org: "화성특례시 · 사업구간", url: "https://www.hscity.go.kr/www/partInfo/trnsport/railPrjtInfo/dongtantramInfo.jsp" }] },
  { id: "ui-banghak", name: "우이신설 연장선", stage: "우선시공분 착공",
    note: "솔밭공원역과 방학역을 잇는 경전철 연장 사업. 신설 정거장 3곳에 방학역 환승이 포함된다.",
    schedule: "2032년 준공 목표", geometryNote: "기존역 위치 두 곳 표시 · 선형 미확보",
    paths: [], points: [{ name: "솔밭공원", coordinate: [127.013214, 37.655952] }, { name: "방학", coordinate: [127.044214, 37.6684386] }],
    sources: [{ org: "서울특별시 · 사업구간과 준공 목표", url: "https://news.seoul.go.kr/citybuild/archives/528900" }] },
  { id: "gimpo-geomdan", name: "5호선 김포·검단 연장", stage: "예타 통과 · 기본계획 수립 절차",
    note: "방화역에서 인천검단을 거쳐 김포한강2를 잇는 25.8km 사업. 신설 역 위치와 경로는 기본계획에서 결정한다.",
    schedule: "2033년 잠정(국토부 2026-10-30 설명자료) · 착공 여부 확인 불가", geometryNote: "기존 방화역과 관련 지구 경계 표시 · 신설 역 위치 미확정",
    paths: [], points: [{ name: "방화", coordinate: [126.8126915, 37.5773986] }],
    sources: [{ org: "국토교통부 · 설명자료 첨부 표", url: "https://www.korea.kr/news/policyNewsView.do?newsId=148974690" },
      { org: "경기도 · 사업구간", url: "https://gnews.gg.go.kr/briefing/brief_gongbo_view.do?BS_CODE=s017&number=69592" },
      { org: "김포시 · 추진 현황", url: "https://gimpo.go.kr/portal/contents.do?key=11402" }] },
  { id: "western-express", name: "서부권 광역급행철도", stage: "예타 통과",
    note: "김포 장기에서 부천종합운동장까지 신설하는 구간과 GTX-B 공용 구간이 계획돼 있다.",
    schedule: "2025년 7월 예비타당성조사 통과", geometryNote: "신설 구간 양끝의 기존역 위치 표시 · 장래 승강장 좌표 미확보",
    paths: [], points: [{ name: "장기", coordinate: [126.669016, 37.644005] }, { name: "부천종합운동장", coordinate: [126.7972636, 37.5054304] }],
    sources: [{ org: "김포시 · 신설 및 공용 구간", url: "https://www.gimpo.go.kr/portal/contents.do?key=11403" }] },
  { id: "myeonmok", name: "면목선", stage: "기본계획안 의견수렴",
    note: "서울 동대문구 청량리역과 중랑구 신내역을 연결하는 도시철도 계획.",
    schedule: "2026년 9월 공청회 의견 반영 결과 공고", geometryNote: "양끝의 기존역 위치 표시 · 장래 선형 미확보",
    paths: [], points: [{ name: "청량리", coordinate: [127.0461638, 37.5806105] }, { name: "신내", coordinate: [127.1046462, 37.6124026] }],
    sources: [{ org: "서울특별시 · 기본계획안 공고", url: "https://www.seoul.go.kr/news/news_notice.do?nttNo=467266" }] },
];
// 사업자·지자체 원문에 명시된 연계만 노출한다. 지구 근처에 선이 있다는 이유로 환승을 만들지 않는다.
export const relatedDistricts: Record<string, string[] | undefined> = {
  "gtxa-changneung": ["41280MX2020001"],
  "gtxa-pyeongtaek": ["41220LH2025001"],
  GOYANG_EP: ["41280MX2020001"],
  "okjeong-pocheon": ["41630KL2004002"],
  "gimpo-geomdan": ["28260MX2007002", "41570LH2024001"],
  GHN: ["41360MX2019001"],
};
const atlasIds = new Set(newRails.map(project => project.id));
export const railProjects: RailProject[] = [...newRails, ...catalog.lines.filter(line => !atlasIds.has(line.id)).map(line => ({
  id: line.id, name: line.name, stage: line.stage, note: line.statusNote,
  schedule: [line.opening.year ? `${line.opening.year}년` : line.opening.reportedYear ? `보도 기준 ${line.opening.reportedYear}년` : "", line.opening.kind].filter(Boolean).join(" · "),
  geometryNote: line.geometryNote ?? "", paths: line.geometry,
  points: line.stations.flatMap(s => s.coordinate ? [{ name: s.name, coordinate: s.coordinate }] : []),
  sources: line.sources.filter(s => s.tier === "1차" || s.tier === "보도").slice(0, 2),
}))];

export const railPaths = { type: "FeatureCollection" as const, features: railProjects.flatMap(p => p.paths.map(coordinates => ({
  type: "Feature" as const, properties: { id: p.id, name: p.name }, geometry: { type: "LineString" as const, coordinates },
}))) };
export const railStops = { type: "FeatureCollection" as const, features: railProjects.flatMap(p => p.points.map(s => ({
  type: "Feature" as const, properties: { id: p.id, name: s.name }, geometry: { type: "Point" as const, coordinates: s.coordinate },
}))) };

export function railBounds(project: RailProject): Bounds | undefined {
  const points = [...project.paths.flat(), ...project.points.map(p => p.coordinate)];
  for (const id of relatedDistricts[project.id] ?? []) {
    const bounds = districtList.find(d => d.id === id)?.bounds;
    if (bounds) points.push(bounds.slice(0, 2), bounds.slice(2));
  }
  if (!points.length) return undefined;
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
