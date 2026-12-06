import assert from "node:assert/strict";
import { test } from "node:test";

import { OPENING_CARDS, TOTAL_CARDS } from "./reigns-cards.ts";
import { resolveReignsSession } from "./reigns-session.ts";
import type { SwipeRecord } from "./reigns-deck.ts";

/** C0 选大三，其余固定卡都往右滑。 */
const OPENING_SWIPES: readonly SwipeRecord[] = [
  { cardId: "c0", side: "left" },
  ...OPENING_CARDS.slice(1).map((card) => ({ cardId: card.id, side: "right" as const })),
];

test("滑完 11 张固定卡后生成 C11：两个不同方向、0.65 权重、坐标只轻靠 15%", () => {
  const session = resolveReignsSession(OPENING_SWIPES);
  assert.equal(session.cards.length, OPENING_CARDS.length + 1);
  assert.equal(session.total, TOTAL_CARDS);
  assert.equal(session.mainDirectionId, null);
  assert.equal(session.coldDirectionRankings.length, 20);
  assert.ok(session.inspirationDirectionIds.length > 0);

  const c11 = session.cards.at(-1);
  assert.ok(c11);
  assert.equal(c11.id, "c11");
  assert.equal(c11.act, "final_pk");
  const left = c11.left.effect;
  const right = c11.right.effect;
  assert.equal(left.addDirection?.weight, 0.65);
  assert.equal(right.addDirection?.weight, 0.65);
  assert.notEqual(left.addDirection?.directionId, right.addDirection?.directionId);

  for (const delta of [left.predigerDelta, right.predigerDelta]) {
    assert.ok(delta);
    const x = delta.x ?? 0;
    const y = delta.y ?? 0;
    // 15% 轻靠：单轴最多移动 0.15 × 2 = 0.3，允许浮点误差
    assert.ok(Math.abs(x) <= 0.3001 && Math.abs(y) <= 0.3001);
    assert.ok(Number.isFinite(x) && Number.isFinite(y));
  }
});

test("C11 选完生成 C12：同源 + 跨界，且主方向被记录、输入权重为 0.65", () => {
  const withMain: readonly SwipeRecord[] = [...OPENING_SWIPES, { cardId: "c11", side: "left" }];
  const session = resolveReignsSession(withMain);
  assert.equal(session.cards.length, OPENING_CARDS.length + 2);
  assert.ok(session.mainDirectionId);

  const c12 = session.cards.at(-1);
  assert.ok(c12);
  assert.equal(c12.id, "c12");
  assert.equal(c12.left.effect.addDirection?.weight, 0.35);
  assert.equal(c12.right.effect.addDirection?.weight, 0.35);
  assert.notEqual(c12.left.effect.addDirection?.directionId, session.mainDirectionId);
  assert.notEqual(c12.right.effect.addDirection?.directionId, session.mainDirectionId);

  const preferred = session.reduction.input.preferredDirections ?? [];
  assert.equal(preferred.length, 1);
  assert.equal(preferred[0].directionId, session.mainDirectionId);
  assert.equal(preferred[0].weight, 0.65);
});

test("滑满 13 张：主方向 0.65 + 副方向 0.35，并带上 C0 设置的年级", () => {
  const complete: readonly SwipeRecord[] = [
    ...OPENING_SWIPES,
    { cardId: "c11", side: "left" },
    { cardId: "c12", side: "right" },
  ];
  const session = resolveReignsSession(complete);
  assert.equal(session.cards.length, TOTAL_CARDS);
  assert.ok(session.mainDirectionId);

  const preferred = session.reduction.input.preferredDirections ?? [];
  assert.equal(preferred.length, 2);
  const weights = preferred.map((entry) => entry.weight).sort((left, right) => left - right);
  assert.deepEqual(weights, [0.35, 0.65]);
  assert.equal(session.reduction.input.studentGrade, "junior");
  assert.equal(session.reduction.trajectory.length, TOTAL_CARDS + 1);
});

test("纯函数：同记录同会话；撤回会自动重算动态卡，不留旧卡", () => {
  const complete: readonly SwipeRecord[] = [
    ...OPENING_SWIPES,
    { cardId: "c11", side: "left" },
    { cardId: "c12", side: "right" },
  ];
  const a = resolveReignsSession(complete);
  const b = resolveReignsSession(complete);
  assert.deepEqual(a, b);

  const beforeC12 = resolveReignsSession(complete.slice(0, -1));
  assert.equal(beforeC12.cards.length, TOTAL_CARDS);
  assert.equal(beforeC12.reduction.input.preferredDirections?.length, 1);

  const beforeC11 = resolveReignsSession(complete.slice(0, -2));
  assert.equal(beforeC11.cards.length, OPENING_CARDS.length + 1);
  assert.equal(beforeC11.mainDirectionId, null);
  assert.equal(beforeC11.reduction.input.preferredDirections, undefined);
});
