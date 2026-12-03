import data from "./data/line-1-sections.json";
import { SEOUL_SUBWAY_OSM_NETWORK, type SubwayCoordinate } from "./osm-subway-network";
import { SUBWAY_LINE_COLORS } from "./subway-constants";

export type Line1SectionId = "metro" | "gyeongbu" | "gyeongin" | "gyeongwon" | "janghang"
  | "byeongjeom" | "gwangmyeong" | "korail" | "unknown";
type Line1Operator = "서울교통공사" | "코레일";
type SectionRow = [Line1SectionId, Line1Operator, string, string, string, string];
type TrackRange = [end: number, section: Line1SectionId];

export const LINE_1_SECTIONS = (data.sections as SectionRow[]).map(
  ([id, operator, name, from, to, labelAt]) => ({ id, operator, name, from, to, labelAt }),
);

export const LINE_1_OPERATOR_COLORS = {
  metro: SUBWAY_LINE_COLORS[1],
  korail: "#318cdd",
  unknown: "#7185a3",
};

export function getLine1SectionLabel(sectionId: Line1SectionId) {
  if (sectionId === "metro") return "서울교통공사 구간";
  if (sectionId === "unknown") return "구간 미확인";
  const section = LINE_1_SECTIONS.find(({ id }) => id === sectionId);
  return section ? `코레일 · ${section.name}` : "코레일 구간";
}

export function getLine1SectionColor(section: Line1SectionId) {
  if (section === "metro" || section === "unknown") return LINE_1_OPERATOR_COLORS[section];
  return LINE_1_OPERATOR_COLORS.korail;
}

export const line1StationName = (name: string) => name.split("(")[0].replace(/[\s·]/g, "");

const line1Stations = SEOUL_SUBWAY_OSM_NETWORK.stations.filter(({ lineNumber }) => lineNumber === 1);
const operatorsByStation = new Map(line1Stations.map(station => {
  const ref = Number(station.ref);
  const operator: Line1Operator = ref >= 124 && ref <= 133 ? "서울교통공사" : "코레일";
  return [line1StationName(station.name), operator];
}));

export function getLine1StationOperator(name: string) {
  return operatorsByStation.get(line1StationName(name));
}

export function splitLine1Path(path: SubwayCoordinate[], index: number) {
  const ranges: TrackRange[] = (data.paths as TrackRange[][])[index] ?? [];
  if (ranges.at(-1)?.[0] !== path.length - 1) return [{ path, section: "unknown" as const }];

  let start = 0;
  return ranges.map(([end, section]) => {
    const sectionPath = path.slice(start, end + 1);
    start = end;
    return { path: sectionPath, section };
  });
}
