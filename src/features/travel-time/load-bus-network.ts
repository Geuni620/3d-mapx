import { BusNetwork, type PackedBusNetwork } from "./bus-network";
import networkUrl from "./data/bus-network.json.gz?url";

let loaded: BusNetwork | undefined;
let pending: Promise<BusNetwork> | undefined;

export function getBusNetwork() { return loaded; }

/** 소요시간 모드에서만 호출한다. 동시에 연 모드는 요청을 공유하고 실패한 요청은 재시도할 수 있다. */
export function loadBusNetwork(): Promise<BusNetwork> {
  if (!pending) {
    pending = fetch(networkUrl).then(async response => {
      if (!response.ok) throw new Error("버스망 파일을 읽을 수 없습니다.");
      // Vite는 Content-Encoding으로 먼저 풀고, 일반 정적 호스트는 gzip 파일 자체를 보낸다.
      const bytes = new Uint8Array(await response.arrayBuffer());
      const json = bytes[0] === 0x1f && bytes[1] === 0x8b
        ? await new Response(new Response(bytes).body!.pipeThrough(new DecompressionStream("gzip"))).json()
        : JSON.parse(new TextDecoder().decode(bytes));
      loaded = new BusNetwork(json as PackedBusNetwork);
      return loaded;
    }).catch(error => { pending = undefined; throw error; });
  }
  return pending;
}
