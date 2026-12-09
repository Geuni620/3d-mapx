import { useMemo } from "react";
import { Layer, Source } from "react-map-gl/maplibre";
import { getCapitalLineColor } from "../subway/capital-line-colors";
import { lineGeometry, stationGeometry, type OperatingLine } from "../subway/capital-network";
import { guideStations, photographedStations } from "../subway/station-photographs";
import { observationByStation } from "../subway/station-field-observations";
import { siteForStation } from "../subway/station-sites";

export const FOCUS_STOP = "operating-line-stop";
export function OperatingLineLayers({ line, dark }: { line: OperatingLine; dark: boolean }) {
  const path = useMemo(()=>lineGeometry([line]),[line]);
  const stops = useMemo(()=>stationGeometry([line]),[line]);
  const lineColor = getCapitalLineColor(line.id, dark ? "dark" : "light");
  return <>
    <Source id="operating-line" type="geojson" data={path}>
      <Layer id="operating-line-casing" type="line" filter={["==",["get","limited"],false]} paint={{"line-width":7,"line-color":dark ? "#101a17" : "#fffdf5","line-opacity":0.9}} />
      <Layer id="operating-line-color" type="line" filter={["==",["get","limited"],false]} paint={{"line-width":4,"line-color":lineColor}} />
      <Layer id="operating-tourist-color" type="line" filter={["==",["get","limited"],true]} paint={{"line-width":3,"line-color":lineColor,"line-dasharray":[2,2]}} />
    </Source>
    <Source id="operating-line-stops" type="geojson" data={stops}>
      <Layer id={FOCUS_STOP} type="circle" paint={{"circle-radius":4,"circle-color":dark ? "#19231e" : "#fff",
        "circle-stroke-color":lineColor,"circle-stroke-width":2}} />
      <Layer id="operating-line-names" type="symbol" layout={{"text-field":["get","name"],"text-font":["Noto Sans Regular"],"text-size":12,
        "text-anchor":"left","text-offset":[0.65,-0.55]}} paint={{"text-color":dark ? "#e5f2eb" : "#20352a",
        "text-halo-color":dark ? "#0b1310" : "#fffdf5","text-halo-width":1.5}} />
    </Source>
  </>;
}

export function OperatingLineDetail({line, choose, onProject}: {line: OperatingLine; choose:(id:string)=>void; onProject:(id:string)=>void}) {
  return <>
    {line.id==="GTXA" && <p>운정중앙–서울역 5개 역과 수서–동탄 4개 역이 두 구간으로 운행합니다.</p>}
    {line.id==="GJ" && <p>도라산은 예약 관광열차가 들어가는 구간입니다. 방문 전 코레일 운행일을 확인하세요.</p>}
    <dl><div><dt>수록 역사</dt><dd>{line.stations.length}곳</dd></div>
      <div><dt>2026년 현장 사진</dt><dd>{line.stations.filter(s=>photographedStations.has(s.id) || observationByStation.has(s.id)).length} / {line.stations.length}곳</dd></div>
      {line.sections.length>0 && <div><dt>코레일 구간</dt><dd>{line.sections.join(" · ")}</dd></div>}</dl>
    <label className="atlas-select">이 노선의 역사
      <select aria-label="운행 노선에서 역사 선택" value="" onChange={e=>choose(e.target.value)}>
        <option value="" disabled>역을 선택하세요</option>
        {line.stations.map(s=><option key={s.id} value={s.id}>{s.name} · {siteForStation.has(s.id) ? "실사 외관" :
          photographedStations.has(s.id) ? "현장 사진" : observationByStation.has(s.id) ? "현장 사진 원문" : guideStations.has(s.id) ? "공식 안내도" : "이미지 미확보"}</option>)}
      </select>
    </label>
    <footer><a href={line.source} target="_blank" rel="noreferrer">OSM 노선 원본</a>
      {line.sections.length>0 && <a href="https://info.korail.com/info/contents.do?key=1446" target="_blank" rel="noreferrer">코레일 운영노선</a>}
      {line.id==="GTXA" && <><a href="https://cppr.koti.re.kr/site/railwyDetail?railwyId=RID241201000022" target="_blank" rel="noreferrer">GTX 북부 구간</a>
        <a href="https://cppr.koti.re.kr/site/railwyDetail?railwyId=RID241201000009" target="_blank" rel="noreferrer">GTX 남부 구간</a>
        <a href="https://mediahub.seoul.go.kr/archives/2019678" target="_blank" rel="noreferrer">연결 구간 진행 상황</a></>}
      {line.id==="GJ" && <a href="https://info.korail.com/info/selectBbsNttView.do?bbsNo=199&key=911&nttNo=26549" target="_blank" rel="noreferrer">도라산 관광열차</a>}
    </footer>
    {line.id==="GTXA" && <div className="atlas-actions">{[["GTXA_LINK","서울역–수서 연결"],["gtxa-changneung","창릉역 신설"],["gtxa-pyeongtaek","평택지제 연장"]].map(
      ([id,label])=><button type="button" key={id} onClick={()=>onProject(id)}>장래 · {label}</button>)}</div>}
  </>;
}
