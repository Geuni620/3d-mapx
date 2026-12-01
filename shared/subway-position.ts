export const LINE_2_POSITION_PATH = "/api/subway/position";

export interface SubwayPosition {
  trainNo: string;
  statnId: string;
  statnNm: string;
  statnTnm: string;
  updnLine: "0" | "1";
  trainSttus: "0" | "1" | "2" | "3";
  recptnDt: string;
}

export type SubwayPositionResult =
  | { status: "ok"; trains: SubwayPosition[] }
  | { status: "unavailable"; reason: "unconfigured" | "off-hours" | "quota" | "timeout" | "upstream"; code?: string };
