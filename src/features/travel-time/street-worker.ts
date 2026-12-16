import { streetFile, type StreetRequest } from "./street-data";
import { streetBounds, streetPath } from "./street-routing";

let index: Set<string> | undefined;
const cache = new Map<string, DataView>();

async function resolve({from,to,mode}: StreetRequest) {
  if (!index) index = new Set(JSON.parse(new TextDecoder().decode(await streetFile("index.json"))).tiles);
  const span = Math.max(Math.abs(from[0]-to[0]), Math.abs(from[1]-to[1]));
  for (const margin of [Math.max(.006,span*.18), Math.max(.025,span*.36)]) {
    const bounds = streetBounds(from,to,margin);
    const tiles: DataView[] = [];
    for (const key of index) {
      const [x,y]=key.split("-").map(Number);
      if (x+1<bounds[0]*4 || y+1<bounds[1]*4 || x>bounds[2]*4 || y>bounds[3]*4) continue;
      let tile = cache.get(key);
      if (!tile) {
        // 캐시를 8칸으로 유지하려고 타일을 하나씩 받는다.
        // oxlint-disable-next-line eslint/no-await-in-loop
        tile = new DataView(await streetFile(key+".bin.gz"));
        if (cache.size >= 8) cache.delete(cache.keys().next().value!);
        cache.set(key,tile);
      }
      tiles.push(tile);
    }
    const path=streetPath(tiles,bounds,from,to,mode);
    if (path) return path;
  }
  return null;
}

self.onmessage = async (event: MessageEvent<StreetRequest[]>) => {
  const paths: Record<string, Awaited<ReturnType<typeof resolve>>> = {};
  for (const request of event.data) {
    // 앞 요청이 채운 타일 캐시를 뒤 요청이 재사용하도록 차례로 푼다.
    // oxlint-disable-next-line eslint/no-await-in-loop
    try { paths[request.key] = await resolve(request); }
    catch { paths[request.key] = null; }
  }
  self.postMessage(paths);
};
