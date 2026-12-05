import type { ServiceDay } from "./travel-time-data";

// 소요시간 계산에 쓰는 모든 상수는 여기 한 곳에 둔다. 근거 패널이 이 목록을 그대로 읽는다.
// status 기준: "출처" = 1차 자료에서 값 확인, "문헌 가정" = 논문·지침이 분석 가정으로 쓴 값,
// "가정값" = 이 프로젝트가 정한 값(출처 미확인). 가정값은 UI에서 반드시 배지로 드러낸다.

export type ParameterStatus = "출처" | "문헌 가정" | "가정값";

export interface TravelParameter {
  label: string;
  value: number;
  unit: string;
  status: ParameterStatus;
  sourceLabel?: string;
  sourceUrl?: string;
  note?: string;
  checkedAt?: string;
}

// 별도 표시가 없는 기존 철도 자료의 확인일은 2026-11-28(KST)이다.
const SEOUL_METRO_TRANSFER = {
  sourceLabel: "서울교통공사 환승역거리 소요시간 정보 (data.go.kr 15044419, 데이터 기준일 2026-08-31)",
  sourceUrl: "https://www.data.go.kr/data/15044419/fileData.do",
};

const SHIN_ET_AL = {
  sourceLabel: "신성일·이상준·이창훈(2019), 「스마트카드자료를 활용한 지하철 승강장 동적 혼잡도 분석모형」, 한국ITS학회논문지 18(5)",
  sourceUrl: "https://doi.org/10.12815/kits.2019.18.5.49",
};

const KR_T_03011 = {
  sourceLabel: "국가철도공단 KR T-03011 「광역철도역의 연계교통시설 계획 및 설치 기준」 Rev.2 (2025-07-04)",
  sourceUrl: "http://www.kric.go.kr/jsp/board/portal/sub02/bui/railBuildList.jsp?q_type=KR003&q_bulid=1007",
};

const accessCheckedAt = "2026-12-04";
const speedReport = {
  status: "출처" as const,
  sourceLabel: "서울특별시 2025년 차량통행속도 보고서",
  sourceUrl: "https://news.seoul.go.kr/traffic/archives/417",
  checkedAt: accessCheckedAt,
};

export const DOCK_SOURCE = {
  sourceLabel: "서울 열린데이터광장 따릉이 대여소 정보 (2026년 6월)",
  sourceUrl: "https://data.seoul.go.kr/dataList/OA-13252/F/1/datasetView.do",
  checkedAt: accessCheckedAt,
};

function accessAssumption(label: string, value: number, unit: string, note: string): TravelParameter {
  return { label, value, unit, status: "가정값", sourceLabel: "앱 모델 가정", sourceUrl: undefined, checkedAt: accessCheckedAt, note };
}

function busHeadway(label: string, value: number, routes: number): TravelParameter {
  return {
    label, value, unit: "분", status: "출처", checkedAt: accessCheckedAt,
    sourceLabel: "서울시 버스운행노선 정보 (2026-11-02)",
    sourceUrl: "https://data.seoul.go.kr/dataList/OA-15066/F/1/datasetView.do",
    note: `해당 요일·유형의 배차간격이 양수인 ${routes}개 노선 산술평균. 공동배차 노선은 한 번만 집계. 수도권에 대용한다.`,
  };
}

export const TRAVEL_PARAMETERS = {
  walkSpeed: {
    label: "보행속도",
    value: 1.2,
    unit: "m/s",
    status: "출처",
    ...SEOUL_METRO_TRANSFER,
    checkedAt: accessCheckedAt,
    note: "\"일반적인 보행속도인 초당 1.2m를 기준으로 최단환승거리를 보행속도로 나누어 산출\"(데이터 설명)",
  },
  walkDetour: accessAssumption("보행 우회계수", 1.3, "배", "보행망 대신 직선거리에 일괄 적용한다."),
  accessRadius: accessAssumption("보행 접근 반경", 1500, "m", "기존 도보 접근·직행 한도를 유지한다."),
  accessCandidates: accessAssumption("보행 연결 후보 역", 3, "곳", "기존 도보 후보 수를 유지한다."),
  rideCandidates: accessAssumption("수단별 연결 후보 역", 6, "곳", "여러 연도를 함께 탐색할 때 수단마다 이용 가능한 가까운 역부터 제한한다."),
  bikeRadius: accessAssumption("자전거 연결 반경", 5000, "m", "개인 자전거와 따릉이로 역까지 이동할 범위의 상한이다."),
  busWalkRadius: { ...accessAssumption("정류장 보행 반경", 500, "m", "승하차 양쪽에서 각각 이 직선 반경까지 후보를 찾고 실제 보행 시간에는 보행 우회계수를 적용한다."), checkedAt: "2026-12-05" },
  parkRideRadius: accessAssumption("환승주차 연결 반경", 25000, "m", "출발지에서 역까지 운전할 범위의 상한이다. 단독 주행에는 적용하지 않는다."),
  bikeSpeed: { label: "자전거 도시부 주행속도", value: 11.35, unit: "km/h", status: "출처", checkedAt: accessCheckedAt,
    sourceLabel: "서울시·한양대, 서울시 자전거도로 이용행태 분석 및 활성화 방안 연구 (2022)",
    sourceUrl: "https://opengov.seoul.go.kr/research/26057146",
    note: "표 52의 주행조사 평균. 개인 자전거와 따릉이에 공통 적용하며 대여·반납은 별도로 더한다." },
  bikeDetour: accessAssumption("자전거 우회계수", 1.25, "배", "자전거 도로망의 굴곡을 직선거리의 배수로 근사한다."),
  bikeHandle: accessAssumption("개인 자전거 준비·정리", 60, "초", "한 구간의 잠금 해제·주차 또는 접기·펴기 시간이다. 하차역에서는 접이식 자전거 지참을 가정한다."),
  dockWalkRadius: accessAssumption("따릉이 대여소 보행 반경", 400, "m", "양 끝 각각에서 이 직선 반경 안에 있는 대여소만 짝지어 비교한다."),
  dockRental: accessAssumption("따릉이 대여", 90, "초", "대여 인증과 잠금 해제에 드는 시간이다. 재고는 확인하지 않는다."),
  dockReturn: accessAssumption("따릉이 반납", 60, "초", "거치와 반납 확인에 드는 시간이다. 빈 거치대가 있다고 가정한다."),
  roadDetour: accessAssumption("자동차 도로 우회계수", 1.35, "배", "도로망을 탐색하지 않아 승용차 주행 직선거리에 곱한다."),
  localRoadMeters: accessAssumption("시내 주행거리 상한 (양 끝 합계)", 6000, "m",
    "승용차의 출발·도착 쪽 각각 3km를 시내 주행으로 본다. 전체 주행거리가 짧으면 전부 시내, 초과분은 도시고속 구간으로 추정한다."),
  busSpeed: { label: "지선형 버스 통행속도", value: 16.5, unit: "km/h", ...speedReport,
    note: "본문 12쪽. 서울 지선형 연평균을 마을·경기 일반·유형 미확인 노선에도 대용한다. 통행속도에 정차 영향을 포함하므로 별도 정차시간을 더하지 않는다." },
  trunkBusSpeed: { label: "간선형 버스 통행속도", value: 17.3, unit: "km/h", ...speedReport, checkedAt: "2026-12-05",
    note: "본문 12쪽, 서울 간선의 연평균." },
  circularBusSpeed: { label: "순환형 버스 통행속도", value: 18, unit: "km/h", ...speedReport, checkedAt: "2026-12-05",
    note: "본문 12쪽, 서울 순환형의 연평균." },
  regionalBusSpeed: { label: "광역형 버스 통행속도", value: 22.7, unit: "km/h", ...speedReport,
    note: "본문 11~12쪽, 서울 광역형 7개 노선 평균. 경기 광역급행·직행좌석·좌석 및 공항버스에도 대용한다." },
  busHeadway: busHeadway("평일 지선 버스 배차간격", 13.2, 242),
  regionalBusHeadway: busHeadway("평일 광역 버스 배차간격", 16.2, 13),
  saturdayBusHeadway: busHeadway("토요일 지선 버스 배차간격", 14.4, 222),
  saturdayRegionalBusHeadway: busHeadway("토요일 광역 버스 배차간격", 14.4, 7),
  holidayBusHeadway: busHeadway("휴일 지선 버스 배차간격", 15.8, 222),
  holidayRegionalBusHeadway: busHeadway("휴일 광역 버스 배차간격", 15.3, 7),
  busWaitRatio: { ...accessAssumption("버스 대기 / 배차간격", 0.5, "배", "균등 배차·임의 도착을 가정한다. 해당 요일의 노선 배차(범위는 중간값), 누락 시 서울 지선·광역 평균의 절반을 승차마다 더한다."), checkedAt: "2026-12-05" },
  carSpeed: { label: "승용차 보조간선도로 통행속도", value: 20.8, unit: "km/h", ...speedReport,
    note: "본문 7쪽, 보조간선도로 연평균(택시 GPS). 양 끝 시내 구간에 적용한다." },
  expresswaySpeed: { label: "승용차 도시고속도로 통행속도", value: 51.0, unit: "km/h", ...speedReport,
    note: "본문 7쪽, 서울 도시고속도로 연평균. 긴 주행의 중간 구간에 적용하며 실제 고속도로 진입과 시간대별 정체는 확인하지 않는다." },
  carDeparture: accessAssumption("승용차 출차", 120, "초", "차량 접근과 출차 시간을 한 번 더한다."),
  parkRideParking: accessAssumption("환승주차·역까지 보행", 600, "초", "후보 역에서 주차 후 게이트까지 이동하는 시간이다. 주차면이 있다고 가정한다."),
  destinationParking: accessAssumption("목적지 주차·보행", 300, "초", "단독 주행의 주차 및 최종 목적지 보행 시간을 한 번 더한다."),
  entry: {
    label: "역 진입 (게이트→승강장)",
    value: 180,
    unit: "초",
    status: "문헌 가정",
    ...SHIN_ET_AL,
    note: "\"게이트 진입에서 승차시간은 3분\"(분석 가정값). 역사 심도는 반영하지 않는다(v2)",
  },
  exit: {
    label: "역 진출 (하차→게이트)",
    value: 60,
    unit: "초",
    status: "문헌 가정",
    ...SHIN_ET_AL,
    note: "\"하차에서 게이트 진출은 1분\"(같은 논문의 분석 가정값)",
  },
  waitRatio: {
    label: "대기시간 / 배차간격",
    value: 0.5,
    unit: "배",
    status: "문헌 가정",
    sourceLabel: "김병관·김동호(2021) 「지역 간 철도통행자의 대기시간 특성에 관한 연구」, 한국철도학회논문집 24(3)",
    sourceUrl: "https://www.kci.go.kr/kciportal/ci/sereArticleSearch/ciSereArtiView.kci?sereArticleSearchBean.artiId=ART002704467",
    note: "\"배차간격의 1/2을 일반적으로 적용\". 같은 논문은 배차가 긴 지역 간 철도에는 맞지 않을 수 있다고 지적한다",
  },
  transfer: {
    label: "기존 환승역 환승보행",
    value: 1.2,
    unit: "m/s로 최단환승거리 나눔",
    status: "출처",
    ...SEOUL_METRO_TRANSFER,
    note: "145개 방향별 환승거리. 한 방향만 있는 역은 반대 방향 값을 쓴다",
  },
  transferFallback: {
    label: "환승보행 (거리 자료 없음)",
    value: 150,
    unit: "초",
    status: "가정값",
    note: "코레일 운영 환승역(금정 등)처럼 서울교통공사 자료에 없는 환승. 180m ÷ 1.2m/s",
  },
  futureTransfer: {
    label: "장래 환승역 환승보행",
    value: 150,
    unit: "초",
    status: "가정값",
    ...KR_T_03011,
    note: "4.4(2) \"환승통로 입출구간 평면환산거리가 가급적 180미터를 넘지 않도록\"를 상한으로 보고 180m ÷ 1.2m/s. GTX-A 서울역·수서는 실측 환승거리를 쓴다",
  },
  sameStationTransfer: {
    label: "같은 역·같은 호선 갈아타기 보행",
    value: 0,
    unit: "초",
    status: "가정값",
    note: "같은 역에서 다른 계통으로 갈아탈 때 거리 자료가 없으면 보행 0, 대기만 반영(성수·신도림·강동은 환승거리 자료 사용)",
  },
} satisfies Record<string, TravelParameter>;

export const BUS_HEADWAYS = {
  DAY: [TRAVEL_PARAMETERS.busHeadway, TRAVEL_PARAMETERS.regionalBusHeadway],
  SAT: [TRAVEL_PARAMETERS.saturdayBusHeadway, TRAVEL_PARAMETERS.saturdayRegionalBusHeadway],
  END: [TRAVEL_PARAMETERS.holidayBusHeadway, TRAVEL_PARAMETERS.holidayRegionalBusHeadway],
} satisfies Record<ServiceDay, [TravelParameter, TravelParameter]>;

export const WALK_SENSITIVITY = [
  {
    value: 1.0,
    status: "문헌 가정",
    sourceLabel: "KR T-03011 Rev.2 5장 표1 주 \"도보속도는 1.0m/sec로 가정\"",
  },
  {
    value: 0.8,
    status: "문헌 가정",
    sourceLabel: "신민정 외, 한국철도학회 2016 추계(KSR2016A307) 대림역 환승통로 실측 LOS D",
  },
] satisfies { value: number; status: ParameterStatus; sourceLabel: string }[];

export type FutureServiceKind = "gtx" | "metro";

// 노선별로 1차 출처 값이 있으면 유형 기본값보다 먼저 쓴다.
export const FUTURE_SERVICE_OVERRIDES: Record<string, {
  speed?: TravelParameter;
  /** 1차 출처의 두 역 사이 소요시간(분). 선형 거리로 나눠 표정속도를 구한다. */
  timing?: { parameter: TravelParameter; from: string; to: string };
}> = {
  GTXB: {
    timing: {
      from: "마석",
      to: "청량리",
      parameter: {
        label: "GTX-B 마석–청량리 소요시간",
        value: 23,
        unit: "분",
        status: "출처",
        sourceLabel: "국토교통부 정책브리핑 2024-02-28",
        sourceUrl: "https://www.korea.kr/news/policyNewsView.do?newsId=148926423",
        note: "\"남양주 마석에서 청량리까지는 45분 이상에서 23분으로\"",
      },
    },
  },
  DONGBUK: {
    speed: {
      label: "동북선 표정속도",
      value: 30.9,
      unit: "km/h",
      status: "출처",
      sourceLabel: "서울시 「내 손안에 서울」 2022-11-29 (서울시 공식 매체, 보도자료 아님)",
      sourceUrl: "https://mediahub.seoul.go.kr/archives/2006289",
      note: "\"표정속도(정차시간 포함 속도) 30.9km/h\", 전 구간 26분·13.4km",
    },
  },
};

// 장래선 운행 파라미터. 기준망 평균값을 쓰는 항목은 앱이 시간표 그래프에서 계산해 채운다.
export const FUTURE_SERVICE: Record<FutureServiceKind, {
  speed: TravelParameter;
  headway: TravelParameter | "base-median";
}> = {
  gtx: {
    speed: {
      label: "GTX 표정속도",
      value: 80,
      unit: "km/h",
      status: "가정값",
      sourceLabel: "파이낸셜뉴스 2022-07-06 보도(2차 출처): GTX-B 민자구간 표정속도 '80㎞/h 이상'",
      sourceUrl: "https://www.fnnews.com/news/202207061257255965",
      note: "1차 원문(국토부 고시·공단 사업내역서) 미대조. 하한값을 GTX 노선 전체에 적용",
    },
    headway: {
      label: "GTX 배차간격",
      value: 10,
      unit: "분",
      status: "가정값",
      note: "공식 계획 배차를 확인하지 못해 둔 값",
    },
  },
  metro: {
    speed: {
      label: "신설 도시·광역철도 표정속도",
      value: 0,
      unit: "km/h",
      status: "가정값",
      note: "1~8호선 공표 시간표의 표정속도(정차 포함)를 신설선에 그대로 적용",
    },
    headway: "base-median",
  },
};

export function futureServiceKind(lineType: string): FutureServiceKind {
  return lineType.includes("GTX") ? "gtx" : "metro";
}

export const BASE_HEADWAY_ASSUMPTION: Omit<TravelParameter, "value"> = {
  label: "신설 도시·광역철도 배차간격",
  unit: "분",
  status: "가정값",
  note: "같은 시간대 1~8호선 구간별 배차의 중앙값을 적용",
};

/**
 * 1~8호선 밖 기준망 노선의 차내시간·배차.
 * - speed: 1차 출처의 표정속도(km/h)
 * - end-to-end: 1차 출처의 두 역 사이 소요시간(분). 앱이 OSM 선로 거리로 나눠 표정속도를 구한다.
 * 항목이 없으면 신설 도시·광역철도와 같은 가정값(1~8호선 시간표 표정속도·배차 중앙값)을 쓴다.
 */
export type ServiceTiming =
  | { basis: "speed"; parameter: TravelParameter }
  | { basis: "end-to-end"; parameter: TravelParameter; from: string; to: string };

export interface ServiceGroupParameters {
  timing?: ServiceTiming;
  /** 시간대별 배차. 출처가 시간대마다 다르면 band로 고른다. */
  headway?: (band: { day: "DAY" | "SAT" | "END"; hour: number }) => TravelParameter;
}

export interface RegionalServiceParameters extends ServiceGroupParameters {
  express?: ServiceGroupParameters;
  /** 운행 계통이 갈라진 노선: 이 역을 지나는 계통에만 적용 */
  byStation?: Record<string, ServiceGroupParameters>;
}

const GTXA_BRIEFING = {
  sourceLabel: "국토교통부 정책브리핑 2025-04-01 「GTX-A 수서∼동탄 개통 1년간 410만 명 이용」",
  sourceUrl: "https://www.korea.kr/news/policyNewsView.do?newsId=148941217",
};

const EVERLINE_KRIC = {
  sourceLabel: "KRIC 표준데이터 운행정보(용인경량전철, 2025-03-31)",
  sourceUrl: "https://data.kric.go.kr/rips/dataset/download.file?type=filedata&id=16&operation=1",
};

function peakHour(band: { day: string; hour: number }) {
  return band.day === "DAY" && ((band.hour >= 7 && band.hour < 9) || (band.hour >= 17 && band.hour < 20));
}

/**
 * 공표 시간표(data/regional-timing)가 없는 노선만 적는다. 시간표가 있는 노선은 시간표가 우선한다.
 */
export const REGIONAL_SERVICE: Record<string, RegionalServiceParameters> = {
  GTXA: {
    byStation: {
      운정중앙: {
        timing: {
          basis: "end-to-end", from: "운정중앙", to: "서울역",
          parameter: { label: "GTX-A 운정중앙–서울역 소요시간", value: 22, unit: "분", status: "출처", ...GTXA_BRIEFING, note: "\"GTX 개통 뒤 22분으로 단축\"" },
        },
        headway: band => peakHour(band)
          ? { label: "GTX-A 운정중앙–서울역 첨두 배차", value: 6.25, unit: "분", status: "출처", ...GTXA_BRIEFING, note: "\"출퇴근 시간 배차간격이 기존 10분에서 6.25분으로 단축\"(2025-03-01부터)" }
          : { label: "GTX-A 운정중앙–서울역 비첨두 배차", value: 10, unit: "분", status: "가정값", note: "비첨두 배차 미확인. 단축 전 첨두 배차 10분(같은 출처)을 상한으로 둠" },
      },
      동탄: {
        timing: {
          basis: "end-to-end", from: "수서", to: "동탄",
          parameter: { label: "GTX-A 수서–동탄 소요시간", value: 21, unit: "분", status: "출처", ...GTXA_BRIEFING, note: "\"75분이 걸렸으나 21분으로 단축\"" },
        },
        headway: () => ({ label: "GTX-A 수서–동탄 배차", value: 17, unit: "분", status: "가정값", ...GTXA_BRIEFING, note: "시간대별 배차 미확인. \"상·하행 각 60회\"를 운영시간 17시간 가정으로 나눈 평균" }),
      },
    },
  },
  EVER: {
    timing: {
      basis: "end-to-end", from: "기흥", to: "전대·에버랜드",
      parameter: { label: "에버라인 기흥–전대·에버랜드 소요시간", value: 28, unit: "분", status: "출처", ...EVERLINE_KRIC, note: "시각이 실린 열차의 전 구간 소요시간" },
    },
    headway: band => {
      const weekday = band.day === "DAY";
      const value = weekday
        ? band.hour < 7 ? 10 : band.hour < 9 ? 3 : band.hour < 17 ? 6 : band.hour < 20 ? 4 : band.hour < 22 ? 6 : 10
        : band.hour >= 7 && band.hour < 21 ? 6 : 10;
      return { label: "에버라인 배차", value, unit: "분", status: "출처", ...EVERLINE_KRIC, note: "평일 07~09시 3분·09~17시 6분·17~20시 4분, 휴일 07~21시 6분(원문 운행시격)" };
    },
  },
};
