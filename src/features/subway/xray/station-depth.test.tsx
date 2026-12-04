import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { stationById } from "../capital-network";
import extensions from "./additional-rail-depths.json";
import { DepthReading } from "./depth-reading";
import { stationDepth, trainDepth } from "./station-depth";

const stops = [{station:"A", arrivalMs:0, departureMs:100}, {station:"B", arrivalMs:500, departureMs:600}];
const depths = (name: string) => ({meters:name === "A" ? 20 : 40, estimated:false});

it("산성역은 지표에서 레일면까지의 원자료 소수 자릿수를 유지한다", () => {
  const depth = stationDepth("osm-node-6094326966");
  expect(depth).toEqual({meters:55.79,estimated:false});
  const html = renderToStaticMarkup(<DepthReading depth={depth}/>);
  expect(html).toContain("55.79");
  expect(html).toContain("지표에서 레일면까지");
});
it("추가 공식 자료의 모든 레코드를 지도 역 ID로 연결한다", () => {
  expect(Object.keys(extensions)).toHaveLength(76);
  for (const id of Object.keys(extensions)) expect(stationById.has(id), id).toBe(true);
  expect(stationDepth("L9:언주")?.meters).toBe(35.97);
  expect(stationDepth("IC2:서해구청")?.meters).toBe(24.8);
});
it("공식 승강장 층만 확인한 경우 지하로 표시하고 지상 역사에는 지하 문구를 붙이지 않는다", () => {
  for (const id of ["SBD:신사","AREX:서울역","L9:신논현"]) {
    expect(renderToStaticMarkup(<DepthReading depth={stationDepth(id)}/>)).toContain("<strong>지하</strong>");
  }
  expect(stationDepth("osm-node-6049150862")).toBeNull();
  expect(stationDepth("미확인")).toBeNull();
});
it("정차 중에는 해당 역 실측값을, 주행 중에는 양쪽 실측값의 시각 보간과 앱 추정을 표시한다", () => {
  expect(trainDepth(stops, 50, "underground", depths).depth).toEqual({meters:20,estimated:false});
  const result = trainDepth(stops, 300, "underground", depths);
  expect(result).toEqual({station:"B",depth:{meters:30,estimated:true}});
  expect(renderToStaticMarkup(<DepthReading depth={result.depth}/>)).toContain("앱 추정");
  expect(trainDepth(stops, 500, "underground", depths).depth).toEqual({meters:40,estimated:false});
});
it("한쪽 실측값만 있거나 지하 선로가 확인되지 않으면 수치를 보간하지 않는다", () => {
  expect(trainDepth(stops, 300, "underground", name => name === "A" ? depths(name) : null).depth?.meters).toBeNull();
  expect(trainDepth(stops, 300, "open", depths).depth).toBeNull();
});
