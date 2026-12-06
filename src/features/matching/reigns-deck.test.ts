import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ANCHOR_MAX,
  ANCHOR_MIN,
  METER_META,
  METER_WEIGHTS,
  previewMeterDelta,
  projectMeters,
  reduceSwipesToMatchInput,
  type DeckCard,
  type MeterKey,
  type SwipeRecord,
} from "./reigns-deck.ts";

const CARDS: readonly DeckCard[] = [
  {
    id: "c0",
    act: "intro",
    title: "阶段",
    prompt: "你现在处于哪个阶段？",
    left: { label: "大三探路", detail: "提前了解方向", effect: { setGrade: "junior" }, previewMeters: [] },
    right: { label: "大四冲刺", detail: "马上定题", effect: { setGrade: "senior" }, previewMeters: [] },
  },
  {
    id: "c1",
    act: "scene",
    title: "性能",
    prompt: "把一个高并发服务的延迟压低 10 倍",
    left: {
      label: "无感",
      detail: "更想做人相关的事",
      effect: { predigerDelta: { x: 0.06, y: 0.05 } },
      previewMeters: ["hardcore"],
    },
    right: {
      label: "想试",
      detail: "就想盯着性能图",
      effect: { predigerDelta: { x: -0.22, y: -0.2 }, anchorDelta: { TF: 0.1, SE: 0.08 } },
      previewMeters: ["hardcore"],
    },
  },
  {
    id: "c5",
    act: "dilemma",
    title: "稳妥 vs 前沿",
    prompt: "开题前夜，两条路",
    left: {
      label: "稳妥",
      detail: "成熟路线，稳过开题",
      effect: { anchorDelta: { SE: 0.24, LS: 0.08, CH: -0.18 }, predigerDelta: { y: -0.22 } },
      previewMeters: ["steady"],
    },
    right: {
      label: "前沿",
      detail: "没人做过的新问题",
      effect: { anchorDelta: { CH: 0.24, TF: 0.08, SE: -0.18 }, predigerDelta: { y: 0.22 } },
      previewMeters: ["explore"],
    },
  },
  {
    id: "c11",
    act: "final_pk",
    title: "主方向",
    prompt: "视觉 vs 交互",
    left: {
      label: "视觉",
      detail: "Top1",
      effect: { addDirection: { directionId: "vision", weight: 0.65 } },
      previewMeters: [],
    },
    right: {
      label: "交互",
      detail: "Top2",
      effect: { addDirection: { directionId: "hci", weight: 0.65 } },
      previewMeters: [],
    },
  },
  {
    id: "c12",
    act: "final_pk",
    title: "副方向",
    prompt: "同源 vs 跨界",
    left: {
      label: "同源",
      detail: "互补方向",
      effect: { addDirection: { directionId: "biomed", weight: 0.35 } },
      previewMeters: [],
    },
    right: {
      label: "跨界",
      detail: "灵感方向",
      effect: { addDirection: { directionId: "vision", weight: 0.35 } },
      previewMeters: [],
    },
  },
];

const SEQUENCE: readonly SwipeRecord[] = [
  { cardId: "c0", side: "left" },
  { cardId: "c1", side: "right" },
  { cardId: "c5", side: "left" },
  { cardId: "c11", side: "left" },
  { cardId: "c12", side: "right", resolvedDirectionId: "vision" },
];

test("空记录：坐标从原点、锚从 0.5 起步，四条状态条都是 50", () => {
  const result = reduceSwipesToMatchInput([], CARDS);
  assert.deepEqual(result.input.prediger, { x: 0, y: 0 });
  assert.deepEqual(result.input.anchors, {
    TF: 0.5, CH: 0.5, EC: 0.5, SE: 0.5, SV: 0.5, AU: 0.5, LS: 0.5, GM: 0.5,
  });
  assert.equal(result.input.studentGrade, undefined);
  assert.equal(result.input.preferredDirections, undefined);
  assert.deepEqual(result.trajectory, [{ x: 0, y: 0 }]);
  assert.deepEqual(result.meters, { hardcore: 50, explore: 50, craft: 50, steady: 50 });
});

test("完整序列：年级、坐标、8 锚、意向方向都按卡牌效果累积", () => {
  const result = reduceSwipesToMatchInput(SEQUENCE, CARDS);
  const { input } = result;

  assert.equal(input.studentGrade, "junior");
  assert.deepEqual(input.prediger, { x: -0.22, y: -0.42 });
  assert.deepEqual(input.anchors, {
    TF: 0.6, CH: 0.32, EC: 0.5, SE: 0.82, SV: 0.5, AU: 0.5, LS: 0.58, GM: 0.5,
  });
  // c11 选 vision(0.65) + c12 也选 vision(0.35)，同一方向权重合并
  assert.deepEqual(input.preferredDirections, [{ directionId: "vision", weight: 1 }]);

  // 原点 + 每一步一条坐标快照
  assert.equal(result.trajectory.length, SEQUENCE.length + 1);
  assert.deepEqual(result.trajectory[0], { x: 0, y: 0 });
  assert.deepEqual(result.trajectory.at(-1), { x: -0.22, y: -0.42 });

  // 4 状态条按投影公式计算（此处手算校验）
  assert.deepEqual(result.meters, { hardcore: 60, explore: 35, craft: 46, steady: 70 });
});

test("锚点与坐标越界时按方案书钳位，不会把余弦相似度推向极端", () => {
  const clampDeck: readonly DeckCard[] = [{
    id: "clamp",
    act: "dilemma",
    title: "极端",
    prompt: "极端数值",
    left: {
      label: "全加",
      detail: "",
      effect: { predigerDelta: { x: 9, y: -9 }, anchorDelta: { TF: 9, CH: -9 } },
      previewMeters: [],
    },
    right: { label: "全减", detail: "", effect: {}, previewMeters: [] },
  }];
  const result = reduceSwipesToMatchInput([{ cardId: "clamp", side: "left" }], clampDeck);
  assert.deepEqual(result.input.prediger, { x: 1, y: -1 });
  assert.equal(result.input.anchors.TF, ANCHOR_MAX);
  assert.equal(result.input.anchors.CH, ANCHOR_MIN);
  assert.ok(result.meters.hardcore >= 0 && result.meters.hardcore <= 100);
});

test("未知卡牌 / 非法方向直接报错，不静默产生错误画像", () => {
  assert.throws(() => reduceSwipesToMatchInput([{ cardId: "nope", side: "left" }], CARDS), /未知卡牌/);
  assert.throws(
    () => reduceSwipesToMatchInput([{ cardId: "c1", side: "up" as SwipeRecord["side"] }], CARDS),
    /滑动方向无效/,
  );
});

test("纯函数确定性：同记录同结果；撤回 = 截短记录，轨迹与结果都可重放", () => {
  const a = reduceSwipesToMatchInput(SEQUENCE, CARDS);
  const b = reduceSwipesToMatchInput(SEQUENCE, CARDS);
  assert.deepEqual(a, b);

  const withoutLast = reduceSwipesToMatchInput(SEQUENCE.slice(0, -1), CARDS);
  assert.deepEqual(withoutLast.trajectory, a.trajectory.slice(0, -1));
  assert.equal(withoutLast.input.preferredDirections?.[0]?.directionId, "vision");
  assert.equal(withoutLast.input.preferredDirections?.length, 1);

  // resolvedDirectionId 只用于记录，不影响归约结果
  const withResolved = SEQUENCE.map((record) => ({ ...record, resolvedDirectionId: "vision" }));
  assert.deepEqual(reduceSwipesToMatchInput(withResolved, CARDS).input, a.input);
});

test("状态条投影：权重行合计为 1，四个方向都能到 0 / 100 且不越界", () => {
  for (const weights of Object.values(METER_WEIGHTS)) {
    const total = Object.values(weights).reduce((sum, value) => sum + value, 0);
    assert.ok(Math.abs(total - 1) < 1e-9, `投影权重合计应为 1，实际 ${total}`);
  }
  for (const key of Object.keys(METER_META) as MeterKey[]) {
    assert.ok(METER_META[key].label.length > 0);
  }

  const zeros = { TF: 0, CH: 0, EC: 0, SE: 0, SV: 0, AU: 0, LS: 0, GM: 0 };
  const ones = { TF: 1, CH: 1, EC: 1, SE: 1, SV: 1, AU: 1, LS: 1, GM: 1 };

  assert.equal(projectMeters({ x: -1, y: 0 }, { ...zeros, TF: 1 }).hardcore, 100);
  assert.equal(projectMeters({ x: 1, y: 0 }, zeros).hardcore, 0);
  assert.equal(projectMeters({ x: 0, y: 1 }, { ...zeros, CH: 1, AU: 1 }).explore, 100);
  assert.equal(projectMeters({ x: 0, y: -1 }, zeros).explore, 0);
  assert.equal(projectMeters({ x: 1, y: 0 }, { ...zeros, EC: 1, SV: 1 }).craft, 100);
  assert.equal(projectMeters({ x: -1, y: 0 }, zeros).craft, 0);
  assert.equal(projectMeters({ x: 0, y: -1 }, { ...zeros, SE: 1, LS: 1, GM: 1 }).steady, 100);
  assert.equal(projectMeters({ x: 0, y: 1 }, zeros).steady, 0);

  for (const value of Object.values(projectMeters({ x: 3, y: -3 }, ones))) {
    assert.ok(value >= 0 && value <= 100, `状态条越界：${value}`);
  }
});

test("previewMeterDelta：预览新值与差值与真实提交后的 reduceSwipesToMatchInput 完全一致", () => {
  const before = reduceSwipesToMatchInput([], CARDS);
  for (const card of CARDS) {
    for (const side of ["left", "right"] as const) {
      const option = side === "left" ? card.left : card.right;
      const preview = previewMeterDelta(before.input, option.effect);
      const committed = reduceSwipesToMatchInput([{ cardId: card.id, side }], CARDS);
      assert.deepEqual(preview.next, committed.meters);
      for (const key of Object.keys(METER_META) as MeterKey[]) {
        assert.equal(preview.delta[key], committed.meters[key] - before.meters[key]);
      }
    }
  }
});
