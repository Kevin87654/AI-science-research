import assert from "node:assert/strict";
import { test } from "node:test";

import { ALL_MENTOR_PROFILES } from "./mentor-profiles.ts";
import { accumulateProfile, buildStudentInput, DECK_CARDS, DECK_SIZE } from "./card-deck.ts";
import { runMatchEngine } from "./matching-engine.ts";

const ALL_YES = Array.from({ length: DECK_SIZE }, () => true);
const ALL_NO = Array.from({ length: DECK_SIZE }, () => false);

test("全部答「是」与全部答「否」互为镜像，坐标与 8 锚都在模型取值范围内", () => {
  const yes = buildStudentInput(ALL_YES);
  const no = buildStudentInput(ALL_NO);

  assert.equal(yes.prediger.x, -no.prediger.x);
  assert.equal(yes.prediger.y, -no.prediger.y);
  assert.ok(Math.abs(yes.prediger.x) <= 1 && Math.abs(yes.prediger.y) <= 1);

  for (const [key, value] of Object.entries(yes.anchors)) {
    const other = no.anchors[key as keyof typeof no.anchors];
    assert.ok(value >= 0 && value <= 1, `${key} 越界：${value}`);
    assert.ok(other >= 0 && other <= 1, `${key} 越界：${other}`);
    assert.ok(Math.abs(value + other - 1) < 1e-9, `${key} 应关于 0.5 镜像：${value} / ${other}`);
  }
});

test("漏答或多答时拒绝折叠，避免把半轮答案当成完整体验", () => {
  assert.throws(() => buildStudentInput(ALL_YES.slice(0, DECK_SIZE - 1)));
  assert.throws(() => buildStudentInput([...ALL_YES, true]));
});

test("实时指标与最终画像共用同一套累加：空答案从 0.5 起，答满等于 buildStudentInput", () => {
  const empty = accumulateProfile([]);
  assert.deepEqual(empty.prediger, { x: 0, y: 0 });
  assert.equal(empty.anchors.TF, 0.5);
  assert.equal(empty.anchors.SE, 0.5);

  const first = accumulateProfile([true]);
  assert.equal(first.anchors.TF, 0.6);
  assert.equal(first.prediger.x, -0.5);

  const second = accumulateProfile([true, false]);
  assert.equal(second.anchors.TF, 0.6);
  assert.equal(second.anchors.CH, 0.4);
  assert.equal(second.prediger.y, -0.4);

  // 答满后与正式输入完全一致。
  assert.deepEqual(accumulateProfile(ALL_YES), buildStudentInput(ALL_YES));
});

test("卡组声明合法：每条卡只含已知的 8 锚与双轴偏移，且偏移量在合理范围", () => {
  const keys = new Set(["TF", "CH", "EC", "SE", "SV", "AU", "LS", "GM"]);
  for (const card of DECK_CARDS) {
    assert.ok(card.statement.length > 0);
    assert.ok(card.scene.length > 0);
    for (const [key, value] of Object.entries(card.effect.anchors ?? {})) {
      assert.ok(keys.has(key), `未知锚：${key}`);
      assert.ok(Math.abs(value) <= 0.2, `${card.id} 的 ${key} 偏移过大：${value}`);
    }
    for (const value of Object.values(card.effect.prediger ?? {})) {
      assert.ok(Math.abs(value) <= 0.5, `${card.id} 的坐标偏移过大：${value}`);
    }
  }
});

test("不同答案组合得到不同画像；同一答案永远得到同一画像", () => {
  const mixed = [true, false, true, false, true, false, true, false, true, false];
  const a = buildStudentInput(mixed);
  const b = buildStudentInput(mixed);
  assert.deepEqual(a, b);

  const other = buildStudentInput(mixed.map((value) => !value));
  assert.notDeepEqual(a.prediger, other.prediger);
});

test("判断结果能直接驱动 v1.1 引擎：20 个方向、D20 骰面与锁定方向的导师清单", () => {
  const input = buildStudentInput(ALL_YES);
  const result = runMatchEngine(input, ALL_MENTOR_PROFILES);

  assert.equal(result.directionRankings.length, 20);
  assert.deepEqual(
    [...result.directionRankings.map((entry) => entry.face)].sort((left, right) => left - right),
    Array.from({ length: 20 }, (_, index) => index + 1),
  );
  assert.equal(result.usedDefaultAnchors, false);

  const top = result.directionRankings[0];
  const locked = runMatchEngine(
    { ...input, options: { restrictToDirectionId: top.directionId, limit: 8 } },
    ALL_MENTOR_PROFILES,
  );
  assert.ok(locked.mentorMatches.length > 0, "锁定方向后应至少有一位导师");
  assert.ok(locked.mentorMatches.length <= 8);
  assert.equal(locked.mode, "cold_explore_3_criteria");
  for (const match of locked.mentorMatches) {
    assert.ok(match.fitScore >= 0 && match.fitScore <= 100);
    assert.ok(match.disclaimer.length > 0);
  }
});
