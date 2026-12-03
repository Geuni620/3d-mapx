import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { capitalStations } from "./capital-network";
import { observationByStation } from "./station-field-observations";
import { placementsFor } from "./station-map-placements";

it.each([
  ["SB:이매", "arrival-board"],
  ["GG:이매", "lift-glass"],
])("%s 지도에서 해당 승강장을 촬영한 모형을 연다", (stationId, visibleMaterial) => {
  const station = capitalStations.find(({ id }) => id === stationId)!;
  const record = observationByStation.get(stationId)!;
  expect(record.station).toBe(stationId);
  const placement = placementsFor(station).find(({ key }) => key === record.key);
  expect(placement).toMatchObject({ file: record.file, source: record.source, station: stationId });

  const file = readFileSync("public/station-models/" + record.file);
  const model = JSON.parse(file.toString("utf8", 20, 20 + file.readUInt32LE(12)));
  const materials = model.meshes[0].primitives.map(
    ({ material }: { material: number }) => model.materials[material].name,
  );
  expect(materials).toContain(visibleMaterial);
});
