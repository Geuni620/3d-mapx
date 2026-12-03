import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import StationMapFocus from "../atlas/station-map-focus";
import { stationById } from "./station-map-geometry";
import { observationByStation, observationsByStation } from "./station-field-observations";
import { placementsFor } from "./station-map-placements";

const stations = [
  {
    id: "GTXA:운정중앙",
    original: "unjeong-jungang-tourist-lobby",
    originalSource: "https://www.paju.go.kr/user/board/BD_board.view.do?bbsCd=1023&seq=20260818082616417",
    added: "unjeong-jungang-exit-two-sign",
    additional: ["unjeong-jungang-concourse-atm"],
    photo: "https://www.tokidokinikki.net/wp-content/uploads/20260925122943ss-rotated.jpg",
    dated: "2026년 9월 25일 12:29:43",
    exitId: "node/13065384805",
    materials: ["exit-post", "gtx-cap-lettering", "exit-two-lettering", "cycle-stand"],
  },
  {
    id: "GTXA:대곡",
    original: "daegok-gtx-platform",
    originalSource: "https://watakawa.hatenablog.com/entry/2026/10/12/190000",
    added: "daegok-gtx-wall-sign",
    additional: [],
    photo: "https://tamanekotravel.com/wp-content/uploads/2026/03/IMG_6165.jpeg",
    dated: "2026년 3월 11일 17:00:26",
    exitId: undefined,
    materials: ["wall-panel", "plum-rim", "daegok-name", "neighbor-stations"],
  },
];

it.each(stations)("$id 일반 지도의 각 선택에 해당 출처와 모형을 연결한다", fixture => {
  const station = stationById.get(fixture.id)!;
  const records = observationsByStation.get(station.id)!;
  const [original, added] = records;
  const placements = placementsFor(station);
  expect(placements.map(({ key }) => key)).toEqual([fixture.original, fixture.added, ...fixture.additional]);
  expect(observationByStation.get(station.id)).toBe(original);
  expect(original.source).toBe(fixture.originalSource);
  expect(added).toMatchObject({ photoSource: fixture.photo, dated: fixture.dated });
  expect(placements[1]).toMatchObject({ fixed: Boolean(fixture.exitId), exitId: fixture.exitId });
  if (!fixture.exitId) expect(placements[1].anchor).toEqual([station.longitude, station.latitude]);

  for (const [index, record] of records.entries()) {
    expect(placements[index]).toMatchObject({ key: record.key, file: record.file, source: record.source });
    const html = renderToStaticMarkup(<StationMapFocus selection={{ kind: "station", id: station.id }}
      reference={index === 0 ? "" : record.key} closeup phase="" change={() => {}} onClose={() => {}} />);
    const options = html.match(/<option\b[^>]*>/g) ?? [];
    expect(options).toHaveLength(placements.length);
    expect(options[index]).toContain(`value="${record.key}"`);
    expect(options[index]).toContain("selected");
    expect(html).toContain(original.label);
    expect(html).toContain(added.label);
    expect(html).toContain(`href="${record.source.replaceAll("&", "&amp;")}"`);
    expect(html).toContain(record.author + " · " + record.dated);
  }

  const glb = readFileSync("public/station-models/" + added.file);
  const model = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
  const usedMaterials = model.meshes[0].primitives.map(
    ({ material }: { material: number }) => model.materials[material].name,
  );
  expect(usedMaterials).toEqual(expect.arrayContaining(fixture.materials));
  expect(model.asset.copyright).toContain(fixture.photo);
  const credits = readFileSync("public/station-models/photograph-credits.txt", "utf8");
  const entries = credits.split("\n\n").filter(entry => entry.startsWith(added.file + " · "));
  expect(entries).toHaveLength(1);
  expect(entries[0].trimEnd().split("\n")).toEqual([
    added.file + " · " + added.label, added.author + " · " + fixture.dated, added.source, fixture.photo,
  ]);
});
