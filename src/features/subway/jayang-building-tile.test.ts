import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { expect, it } from "vitest";
import { splitJayangBuilding } from "./jayang-building-tile";

it("한 건물 feature 안에서 자양역 윤곽만 분리하고 이웃 윤곽과 높이를 보존한다", () => {
  // z14 타일의 자양역 고리와 그 고리를 서쪽으로 옮긴 테스트용 이웃 건물.
  const bytes = Uint8Array.from(Buffer.from("Gl54AgoIYnVpbGRpbmcogCASOggBEgIAABgDIjAJjDzMMjphI/ABmwVoJg8wDAZJ0AETBw8J6wWcAzphI/ABmwVoJg8wDAZJ0AETBw8aDXJlbmRlcl9oZWlnaHQiAigF","base64"));
  const original = new VectorTile(new Pbf(bytes)).layers.building.feature(0);
  const after = new VectorTile(new Pbf(new Uint8Array(splitJayangBuilding(bytes.buffer)))).layers.building;
  expect(after.length).toBe(2);
  expect(after.feature(0).id).toBe(original.id);
  expect(after.feature(0).properties).toEqual(original.properties);
  expect(after.feature(0).loadGeometry()).toEqual(original.loadGeometry().slice(1));
  expect(after.feature(1).properties).toEqual({ ...original.properties, jayang_exterior:true });
  expect(after.feature(1).loadGeometry()).toEqual(original.loadGeometry().slice(0,1));
});
