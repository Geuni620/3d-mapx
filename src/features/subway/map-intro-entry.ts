// 지도 상태를 바꾸지 않는 값만 허용한다. 역·노선·카메라·소요시간처럼 특정 화면을 여는 링크에는 소개를 띄우지 않는다.
const NEUTRAL_PARAMS = new Set(["vehicles", "trains", "plans", "debug"]);

export function isMapIntroEntry(search: string) {
  for (const key of new URLSearchParams(search).keys()) if (!NEUTRAL_PARAMS.has(key)) return false;
  return true;
}
