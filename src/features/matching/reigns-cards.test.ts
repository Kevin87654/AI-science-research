import assert from "node:assert/strict";
import { test } from "node:test";

import { ACT_LABEL, FINAL_PK_COUNT, OPENING_CARDS, TOTAL_CARDS } from "./reigns-cards.ts";
import type { ScheinAnchorKey } from "../../contracts/matching-model.ts";

test("固定卡组：1 张序幕 + 4 张画面 + 6 张两难，加上 2 张终局共 13 张", () => {
  assert.equal(OPENING_CARDS.length, 11);
  assert.equal(TOTAL_CARDS, OPENING_CARDS.length + FINAL_PK_COUNT);
  assert.equal(TOTAL_CARDS, 13);

  const acts = OPENING_CARDS.map((card) => card.act);
  assert.equal(acts.filter((act) => act === "intro").length, 1);
  assert.equal(acts.filter((act) => act === "scene").length, 4);
  assert.equal(acts.filter((act) => act === "dilemma").length, 6);

  const ids = new Set(OPENING_CARDS.map((card) => card.id));
  assert.equal(ids.size, OPENING_CARDS.length, "卡牌 id 不应重复");
  for (const card of OPENING_CARDS) {
    assert.ok(card.prompt.length > 0);
    assert.ok(card.left.label.length > 0 && card.right.label.length > 0);
    assert.ok(ACT_LABEL[card.act].length > 0);
  }
});

test("序幕卡只负责年级：左大三、右大四，且不夹带坐标/锚点偏移", () => {
  const intro = OPENING_CARDS[0];
  assert.equal(intro.id, "c0");
  assert.deepEqual(intro.left.effect, { setGrade: "junior" });
  assert.deepEqual(intro.right.effect, { setGrade: "senior" });
});

test("卡牌效果数值在方案书范围内，且 8 个锚点都被覆盖", () => {
  const anchors = new Set<ScheinAnchorKey>();
  for (const card of OPENING_CARDS) {
    for (const option of [card.left, card.right]) {
      for (const [key, delta] of Object.entries(option.effect.anchorDelta ?? {})) {
        anchors.add(key as ScheinAnchorKey);
        assert.ok(Math.abs(delta) <= 0.3, `${card.id} 的 ${key} 偏移过大：${delta}`);
      }
      for (const delta of Object.values(option.effect.predigerDelta ?? {})) {
        assert.ok(Math.abs(delta) <= 0.25, `${card.id} 的坐标偏移过大：${delta}`);
      }
      assert.ok(Array.isArray(option.previewMeters));
      assert.ok(option.effect.setGrade === undefined || card.act === "intro");
    }
  }
  assert.deepEqual(
    [...anchors].sort(),
    ["AU", "CH", "EC", "GM", "LS", "SE", "SV", "TF"],
  );
});
