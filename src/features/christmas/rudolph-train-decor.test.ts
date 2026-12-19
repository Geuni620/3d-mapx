import { describe, expect, it } from "vitest";
import { Camera, Matrix4, Scene } from "three";
import {
  createRudolphCarGroup,
  createRudolphFleetDecor,
  createRudolphTrainResources,
  syncRudolphShaderUniforms,
} from "./rudolph-train-decor";
import { createSubwayTrainModel } from "../subway/subway-train-model";
import { CHRISTMAS_TREE_PLACEMENTS, createChristmasTreeModel } from "./christmas-tree-model";
import { computeSnowProgress, parseSnowOverride } from "./christmas-snow-state";
import { createSantaSleighModel, SANTA_SLEIGH_ROUTES } from "./santa-sleigh-model";
import { createRudolphTrackTrails } from "./rudolph-track-trail";

describe("rudolph christmas train decorations", () => {
  it("선두차와 중간 객차의 루돌프·산타 장식 그룹을 생성하고 해제한다", () => {
    const resources = createRudolphTrainResources();
    const cabGroup = createRudolphCarGroup(true, resources);
    const trailerGroup = createRudolphCarGroup(false, resources);

    expect(cabGroup.visible).toBe(false);
    expect(cabGroup.children.length).toBe(6); // 스트링 라이트 + 뿔/리스/모자 + 빨간 코 + 볼류메트릭 후광 + 헤드라이트 빔 + 선로 반사광
    expect(trailerGroup.children.length).toBe(2); // 스트링 라이트 + 선물 상자

    expect(() => syncRudolphShaderUniforms(new Camera(), 1.2)).not.toThrow();
    expect(() => resources.dispose()).not.toThrow();
  });

  it("2호선 본선 3D 열차 모델에서 크리스마스 장식을 토글할 수 있다", () => {
    const model = createSubwayTrainModel({ lineColor: "#00A84D", carCount: 4 });
    const leadCar = model.cars[0];
    const decor = leadCar.getObjectByName("christmas-train-decor");

    expect(decor).toBeTruthy();
    expect(decor?.visible).toBe(false);

    model.setChristmas(leadCar, true);
    expect(decor?.visible).toBe(true);

    model.setChristmas(leadCar, false);
    expect(decor?.visible).toBe(false);

    model.dispose();
  });

  it("1~8호선 InstancedMesh 편성 장식을 누적·초기화·해제할 수 있다", () => {
    const scene = new Scene();
    const fleet = createRudolphFleetDecor(scene);
    const mat = new Matrix4();

    fleet.reset();
    fleet.appendCar(mat, true);
    fleet.appendCar(mat, false);
    fleet.appendCar(mat, true);

    expect(scene.children.length).toBe(7);
    fleet.dispose();
    expect(scene.children.length).toBe(0);
  });

  it("서울광장·잠실 3D 크리스마스 트리와 아이스링크·스케이터를 생성·갱신·해제한다", () => {
    expect(CHRISTMAS_TREE_PLACEMENTS.length).toBeGreaterThanOrEqual(2);
    const tree = createChristmasTreeModel(24, 58);
    expect(tree.group.children.length).toBe(24); // 광장·빙판·트리 8개 + 스케이터 16명
    expect(() => tree.update(new Camera(), 1.5, 0.8)).not.toThrow();
    expect(() => tree.dispose()).not.toThrow();
  });

  it("상공 산타 썰매와 별가루 궤적, 선로 잔광 트레일을 생성·갱신·해제한다", () => {
    const sleigh = createSantaSleighModel(SANTA_SLEIGH_ROUTES[0]);
    expect(sleigh.group.children.length).toBe(3); // 썰매 본체 + 황금 리본 + 별가루 파티클
    expect(() => sleigh.update(new Camera(), 2.4)).not.toThrow();
    expect(() => sleigh.dispose()).not.toThrow();

    const scene = new Scene();
    const trails = createRudolphTrackTrails(scene);
    trails.beginFrame();
    trails.endFrame();
    expect(() => trails.syncUniforms(new Camera(), 1.0)).not.toThrow();
    trails.dispose();
    expect(scene.children.length).toBe(0);
  });

  it("시간 경과에 따라 적설 진행률이 0에서 1까지 단조 증가하고 URL 오버라이드를 읽는다", () => {
    expect(computeSnowProgress(0)).toBe(0);
    expect(computeSnowProgress(13_000)).toBeGreaterThan(0.5);
    expect(computeSnowProgress(13_000)).toBeLessThan(1);
    expect(computeSnowProgress(30_000)).toBe(1);

    expect(parseSnowOverride("?christmas=1")).toBeNull();
    expect(parseSnowOverride("?christmas=1&snow=0.75")).toBe(0.75);
    expect(parseSnowOverride("?snow=2")).toBe(1);
  });
});
