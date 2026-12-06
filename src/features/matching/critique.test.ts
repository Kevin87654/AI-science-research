import assert from "node:assert/strict";
import { test } from "node:test";

import type { ScheinAnchorVector, StudentMatchInput } from "../../contracts/matching-model.ts";
import { applyCritique, CRITIQUES, PREFERENCE_CRITIQUES } from "./critique.ts";
import { pickInspirationDirection } from "./inspiration-pick.ts";

const BASE_ANCHORS: ScheinAnchorVector = {
  TF: 0.6, CH: 0.55, EC: 0.5, SE: 0.5, SV: 0.5, AU: 0.5, LS: 0.4, GM: 0.5,
};

function baseInput(overrides: Partial<StudentMatchInput> = {}): StudentMatchInput {
  return {
    prediger: { x: 0.2, y: 0.3 },
    anchors: { ...BASE_ANCHORS },
    studentGrade: "senior",
    preferredDirections: [{ directionId: "vision", weight: 0.65 }],
    ...overrides,
  };
}

test("四个胶囊都有可读文案与提示", () => {
  assert.equal(CRITIQUES.length, 4);
  for (const critique of CRITIQUES) {
    assert.ok(critique.label.length > 0);
    assert.ok(critique.hint.length > 0);
  }
});

test("兼顾实习：降低技术深度与投入，抬高节奏可控，不修改原对象", () => {
  const input = baseInput();
  const next = applyCritique(input, "internship");
  assert.notEqual(next, input);
  assert.equal(input.anchors.TF, 0.6, "原对象不应被修改");
  assert.equal(next.anchors.TF, 0.48);
  assert.equal(next.anchors.LS, 0.6);
  assert.equal(next.prediger.y, 0.2);
  assert.equal(next.studentGrade, "senior");
  assert.deepEqual(next.preferredDirections, input.preferredDirections);
});

test("偏产品：向右（人）/造物方向移动，抬高 EC", () => {
  const next = applyCritique(baseInput(), "product");
  assert.equal(next.prediger.x, 0.4);
  assert.equal(next.prediger.y, 0.35);
  assert.equal(next.anchors.EC, 0.65);
  assert.equal(next.anchors.TF, 0.55);
});

test("冲前沿：向上（观念）移动，抬高 CH 与 TF", () => {
  const next = applyCritique(baseInput(), "frontier");
  assert.equal(next.prediger.y, 0.5);
  assert.equal(next.anchors.CH, 0.7);
  assert.equal(next.anchors.TF, 0.68);
  assert.equal(next.anchors.LS, 0.3);
});

test("越界时坐标与锚点都被钳位；灵感胶囊不画像微调", () => {
  const extreme = baseInput({
    prediger: { x: -1, y: 1 },
    anchors: { ...BASE_ANCHORS, TF: 0.05, LS: 0.95, CH: 0.95 },
  });
  const internship = applyCritique(extreme, "internship");
  assert.ok(internship.anchors.TF >= 0.05);
  assert.ok(internship.anchors.LS <= 0.95);
  assert.ok(internship.prediger.y >= -1);

  const frontier = applyCritique(extreme, "frontier");
  assert.ok(frontier.prediger.y <= 1);
  assert.ok(frontier.anchors.CH <= 0.95);

  const inspiration = applyCritique(extreme, "inspiration");
  assert.equal(inspiration, extreme, "灵感胶囊交给调用方换方向，不在这里改输入");
});

test("PREFERENCE_CRITIQUES 仅保留三枚偏好微调胶囊，不含灵感暴击", () => {
  assert.deepEqual(
    PREFERENCE_CRITIQUES.map((item) => item.key),
    ["internship", "product", "frontier"],
  );
});

test("pickInspirationDirection 支持排除当前方向，避免连抽重复", () => {
  assert.equal(pickInspirationDirection([]), null);
  assert.equal(pickInspirationDirection(["hci"], "hci"), "hci");
  for (let i = 0; i < 20; i += 1) {
    assert.equal(pickInspirationDirection(["hci", "vision"], "hci"), "vision");
  }
});
