import { capitalStations, operatingLines } from "../subway/capital-network";
import { districtList, plannedPopulationText, railProjects } from "./atlas-data";

export type AtlasSelection = {kind: "station" | "operating" | "district" | "rail"; id: string};
type Entry = AtlasSelection & {name: string; detail: string; populationText?: string};
const catalog: Entry[] = [
  ...operatingLines.map(l => ({kind: "operating" as const, id: l.id, name: l.label, detail: "운행 노선"})),
  ...capitalStations.map(s => ({kind: "station" as const, id: s.id, name: s.name, detail: s.lineLabel})),
  ...districtList.map(d => ({kind: "district" as const, id: d.id, name: d.name, detail: d.kind, populationText: plannedPopulationText(d.plannedPopulation)})),
  ...railProjects.map(r => ({kind: "rail" as const, id: r.id, name: r.name, detail: "장래 철도"})),
];
const normalize = (s: string) => s.toLocaleLowerCase().replace(/[\s·-]+/g, "");

export function findMapEntries(query: string, group: string, imageGroup?: Set<string>) {
  const terms = query.trim().split(/\s+/).map(normalize).filter(Boolean);
  return catalog.filter(entry => {
    if (group && group !== entry.kind) return false;
    if (imageGroup && !imageGroup.has(entry.id)) return false;
    const detail = normalize(entry.detail);
    const name = normalize(entry.name);
    const names = [name];
    if (entry.kind === "station") {
      // "구의(광진구청)"도 "구의역"이나 "2호선구의역"으로 찾을 수 있게 한다.
      names.push(name.split("(")[0].replace(/역$/, "") + "역");
      if (name.includes("(")) names.push(name + "역");
    }
    return terms.every(term => names.some(label => (label + detail).includes(term) || (detail + label).includes(term)));
  });
}
