// 열차 운행은 기본으로 켜 두고 끈 상태만 trains=0으로 남긴다. 버스(vehicles=1)는 자료가 무거워 따로 켠다.
export function readTrains(search: string) {
  return new URLSearchParams(search).get("trains") !== "0";
}

export function trainsUrl(href: string, on: boolean) {
  const url = new URL(href);
  if (on) url.searchParams.delete("trains");
  else url.searchParams.set("trains", "0");
  return url;
}
