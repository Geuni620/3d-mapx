// 특정 편성의 배차 차종이 아닌, 공식 노선 유형에 대응하는 지도용 대표 외형이다.
export const busDimensions = {
  city: { length: 11.2, width: 2.48, roof: 3.04 },
  village: { length: 7.45, width: 2.21, roof: 2.69 },
  coach: { length: 12.15, width: 2.50, roof: 3.48 },
  airport: { length: 12.45, width: 2.50, roof: 3.67 },
  ferry: { length: 32, width: 8.4, roof: 4.5 },
} as const;

export type BusBody = keyof typeof busDimensions;

export function busBodyForRoute(routeType: string): BusBody {
  switch (routeType.trim().replace(/버스$/, "")) {
    case "마을": return "village";
    case "좌석":
    case "광역":
    case "직행좌석":
    case "광역급행":
    case "시외": return "coach";
    case "공항": return "airport";
    case "한강": return "ferry";
    default: return "city";
  }
}
