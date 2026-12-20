import { createSubwayPositionHandler } from "../../server/subway-position.ts";

let cachedKey: string | undefined;
let cachedHandler: ReturnType<typeof createSubwayPositionHandler> | undefined;

// 같은 웜 인스턴스 안에서는 85초 캐시와 일일 호출 카운터를 재사용한다.
function getHandler() {
  const apiKey = process.env.SEOUL_SUBWAY_API_KEY?.trim() || undefined;
  if (!cachedHandler || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedHandler = createSubwayPositionHandler({ apiKey });
  }
  return cachedHandler;
}

export async function GET(request: Request) {
  return getHandler()(new URL(request.url), request.method);
}
