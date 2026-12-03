import raw from "./data/station-field-observations.json?raw";

export interface FieldObservation {
  key: string;
  station: string;
  sharedStations?: string[];
  label: string;
  dated: string;
  dateBasis: string;
  dateSource?: string;
  author: string;
  source: string;
  photoSource?: string;
  official: string;
  note: string;
  scale: string;
  exit?: string;
  frontage?: { way:string; outwardBearing:number; originToWall:number; replacesCanopy?:boolean };
  file: string;
  lighting?: "indoor";
  localFocus: [number,number,number];
  direction: [number,number,number];
  span: number;
}

export const stationFieldObservations: FieldObservation[] = JSON.parse(raw);
export const observationsByStation = new Map<string, FieldObservation[]>();
for (const record of stationFieldObservations) {
  for (const station of [record.station, ...(record.sharedStations ?? [])]) {
    const observations = observationsByStation.get(station);
    if (observations) observations.push(record);
    else observationsByStation.set(station, [record]);
  }
}

// 대표 자료 한 건을 여는 기존 화면은 등록 순서의 첫 관찰을 유지한다.
export const observationByStation = new Map(
  Array.from(observationsByStation, ([station, [first]]) => [station, first]),
);
