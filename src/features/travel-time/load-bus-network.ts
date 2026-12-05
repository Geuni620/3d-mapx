import { BusNetwork, type PackedBusNetwork, type PackedBusShapes } from "./bus-network";
import networkUrl from "./data/bus-network.json.gz?url";
import shapesUrl from "./data/bus-shapes.json.gz?url&no-inline";

let loaded: BusNetwork | undefined;
let pending: Promise<BusNetwork> | undefined;
let pendingShapes: Promise<boolean> | undefined;

export function getBusNetwork() { return loaded; }

async function fetchGzipJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`버스 데이터 파일을 읽을 수 없습니다 (HTTP ${response.status}).`);
  // 정적 호스트에 따라 gzip 바이트 또는 Content-Encoding으로 이미 풀린 JSON이 온다.
  const bytes = new Uint8Array(await response.arrayBuffer());
  return bytes[0] === 0x1f && bytes[1] === 0x8b
    ? new Response(new Response(bytes).body!.pipeThrough(new DecompressionStream("gzip"))).json()
    : JSON.parse(new TextDecoder().decode(bytes));
}

/** 소요시간 모드에서만 호출한다. 동시에 연 모드는 요청을 공유하고 실패한 요청은 재시도할 수 있다. */
export function loadBusNetwork(): Promise<BusNetwork> {
  if (!pending) {
    pending = fetchGzipJson<PackedBusNetwork>(networkUrl).then(json => {
      loaded = new BusNetwork(json);
      return loaded;
    }).catch(error => { pending = undefined; throw error; });
  }
  return pending;
}

/** 버스망으로 경로를 먼저 그린 뒤 선택적으로 도로 형상을 덧붙인다. */
export function loadBusShapes(): Promise<boolean> {
  if (!pendingShapes) {
    pendingShapes = loadBusNetwork().then(async network =>
      network.attachShapes(await fetchGzipJson<PackedBusShapes>(shapesUrl))
    ).catch(() => {
      pendingShapes = undefined;
      console.warn("버스 도로 형상을 불러오지 못해 정류장 연결선을 사용합니다.");
      return false;
    });
  }
  return pendingShapes;
}
