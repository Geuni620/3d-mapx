import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { stationById } from "../capital-network";
import depthSource from "../data/station-depth-source.json";
import structures from "../data/station-structures.json";
import extensions from "./additional-rail-depths.json";
import { DepthReading } from "./depth-reading";
import { stationDepth, trainDepth } from "./station-depth";

const stops = [{station:"A", arrivalMs:0, departureMs:100}, {station:"B", arrivalMs:500, departureMs:600}];
const depths = (name: string) => ({meters:name === "A" ? 20 : 40, estimated:false});

it("서울교통공사 공식 CSV 원본 심도 값이 그대로 조회된다", () => {
  const officialSamples = [
    ["osm-node-5935738069", 15.1], // 2호선 동대문역사문화공원
    ["osm-node-6036160332", 22.36], // 4호선 동대문역사문화공원
    ["osm-node-6039314328", 30.39], // 5호선 동대문역사문화공원
    ["osm-node-6094326966", 55.79], // 8호선 산성 (최심)
    ["osm-node-355173451", 45.75], // 6호선 버티고개 (2위)
    ["osm-node-6048954881", 45.63], // 7호선 숭실대입구 (3위)
    ["osm-node-7308844560", 6.44], // 1호선 청량리 (지하 최천)
    ["osm-node-6039314032", 8.18], // 5호선 개화산
  ] as const;

  for (const [id, railDepth] of officialSamples) {
    expect(stationDepth(id), id).toEqual({ meters: railDepth, estimated: false });
  }

  const html = renderToStaticMarkup(<DepthReading depth={stationDepth("osm-node-6094326966")} />);
  expect(html).toContain("55.79");
  expect(html).toContain("공식 심도");
});

it("서울교통공사 공식 CSV 276개 전체와 출처 메타데이터가 앱 역 ID와 일치한다", () => {
  expect(depthSource.originalFilename).toBe("서울교통공사_역사심도정보_20250814.csv");
  expect(depthSource.referenceDate).toBe("2025-08-14");
  expect(depthSource.sourceUrl).toBe("https://www.data.go.kr/data/15071319/fileData.do");
  expect(depthSource.summary.csvRows).toBe(276);
  expect(depthSource.summary.matchedStations).toBe(276);
  expect(depthSource.unmatchedCsvRows).toEqual([]);
  expect(Object.keys(structures)).toHaveLength(276);
  for (const id of Object.keys(structures)) expect(stationById.has(id), id).toBe(true);
  for (const row of depthSource.unmatchedAppStations) expect(stationById.has(row.id), row.id).toBe(true);
});

it("추가 공식 자료의 모든 레코드를 지도 역 ID로 연결한다", () => {
  expect(Object.keys(extensions)).toHaveLength(76);
  for (const id of Object.keys(extensions)) expect(stationById.has(id), id).toBe(true);
  expect(stationDepth("L9:언주")?.meters).toBe(35.97);
  expect(stationDepth("IC2:서해구청")?.meters).toBe(24.8);
});

it("공식 파일에 없는 지하역은 수치를 지어내지 않고 추정으로 표시하며 지상 역사는 null을 반환한다", () => {
  for (const id of ["SBD:신사", "AREX:서울역", "L9:신논현", "osm-node-12119884929"]) {
    const depth = stationDepth(id);
    expect(depth, id).toEqual({ meters: null, estimated: true });
    const html = renderToStaticMarkup(<DepthReading depth={depth} />);
    expect(html).toContain("지하");
    expect(html).not.toContain("공식 심도");
  }
  expect(stationDepth("osm-node-6049150862")).toBeNull();
  expect(stationDepth("미확인")).toBeNull();
});

it("정차 중에는 해당 역 실측값을, 주행 중에는 양쪽 실측값의 시각 보간과 추정 표시를 반환한다", () => {
  expect(trainDepth(stops, 50, "underground", depths).depth).toEqual({meters:20,estimated:false});
  const result = trainDepth(stops, 300, "underground", depths);
  expect(result).toEqual({station:"B",depth:{meters:30,estimated:true}});
  const html = renderToStaticMarkup(<DepthReading depth={result.depth}/>);
  expect(html).toContain("약 ");
  expect(html).toContain("앱 추정");
  expect(trainDepth(stops, 500, "underground", depths).depth).toEqual({meters:40,estimated:false});
});

it("한쪽 실측값만 있거나 지하 선로가 확인되지 않으면 수치를 보간하지 않는다", () => {
  const unknownDepth = trainDepth(stops, 300, "underground", name => name === "A" ? depths(name) : null).depth;
  expect(unknownDepth).toEqual({ meters: null, estimated: true });
  expect(trainDepth(stops, 300, "open", depths).depth).toBeNull();
});
