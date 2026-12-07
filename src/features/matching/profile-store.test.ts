import assert from "node:assert/strict";
import { test } from "node:test";

import { parseIntentByRules } from "./matching-ai.ts";
import { runMatchEngine } from "./matching-engine.ts";
import { ALL_MENTOR_PROFILES } from "./mentor-profiles.ts";
import {
  clearAllManualOverrides,
  clearManualOverrideField,
  createEmptyProfileRecord,
  intentResultToSourceContribution,
  reignsReductionToSourceContribution,
  removeSourceContribution,
  setManualOverrides,
  setStudentGrade,
  synthesizeStudentProfile,
  upsertSourceContribution,
} from "./profile-aggregator.ts";
import {
  createMatchingProfileStore,
  MATCHING_PROFILE_STORAGE_KEY,
  type KeyValueStorage,
} from "./profile-store.ts";
import { OPENING_CARDS } from "./reigns-cards.ts";
import type { SwipeRecord } from "./reigns-deck.ts";
import { resolveReignsSession } from "./reigns-session.ts";

function createMemoryStorage(): KeyValueStorage & { dump: () => Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

test("适配器等价性：13 张王权卡牌会话单来源聚合结果与 resolveReignsSession 完全一致", () => {
  const swipes: SwipeRecord[] = [
    ...OPENING_CARDS.map((card, idx) => ({
      cardId: card.id,
      side: (idx % 2 === 0 ? "left" : "right") as "left" | "right",
    })),
    { cardId: "c11", side: "left" },
    { cardId: "c12", side: "right" },
  ];
  const session = resolveReignsSession(swipes, ALL_MENTOR_PROFILES);
  const direct = session.reduction.input;

  let record = createEmptyProfileRecord("stu-01", "2026-12-06T00:00:00.000Z");
  record = setStudentGrade(record, direct.studentGrade, "2026-12-06T00:01:00.000Z");
  record = upsertSourceContribution(
    record,
    reignsReductionToSourceContribution(session.reduction, "2026-12-06T00:01:00.000Z"),
  );
  const snapshot = synthesizeStudentProfile(record);

  assert.deepEqual(snapshot.computed.prediger, direct.prediger);
  assert.deepEqual(snapshot.computed.anchors, direct.anchors);
  assert.deepEqual(snapshot.effectiveInput.prediger, direct.prediger);
  assert.deepEqual(snapshot.effectiveInput.anchors, direct.anchors);
  assert.equal(snapshot.effectiveInput.studentGrade, direct.studentGrade);
  assert.deepEqual(snapshot.effectiveInput.preferredDirections, direct.preferredDirections);
});

test("多小游戏分源记账：多模块叠加、单独重玩与单独重置互不污染", () => {
  const t1 = "2026-12-06T01:00:00.000Z";
  const t2 = "2026-12-06T01:05:00.000Z";
  const t3 = "2026-12-06T01:10:00.000Z";

  let record = createEmptyProfileRecord("stu-multi", t1);

  // 来源 1：王权抉择卡
  record = upsertSourceContribution(record, {
    sourceId: "reigns-cards",
    label: "王权抉择卡",
    predigerDelta: { x: 0.3, y: 0.2 },
    anchorDeltas: { EC: 0.2, CH: 0.1 },
    updatedAt: t1,
  });

  // 来源 2：未来新小游戏（GPU 超频气球）
  record = upsertSourceContribution(record, {
    sourceId: "gpu-balloon",
    label: "GPU 超频试炼",
    predigerDelta: { y: 0.25 },
    anchorDeltas: { CH: 0.2, LS: -0.15 },
    updatedAt: t2,
  });

  // 来源 3：自由想法解析（附带意向方向，含非法方向自动过滤）
  const intent = parseIntentByRules("我想做面向视障人士的视觉辅助 App");
  record = upsertSourceContribution(record, intentResultToSourceContribution(intent, t3));

  const combined = synthesizeStudentProfile(record);
  assert.equal(combined.activeSources.length, 3);
  assert.ok(combined.computed.prediger.y > 0.4);
  assert.ok(combined.computed.anchors.CH >= 0.8);
  assert.ok(combined.computed.preferredDirections.length > 0);

  // 单独重玩 gpu-balloon：改为极度稳健，不影响其他两个来源
  record = upsertSourceContribution(record, {
    sourceId: "gpu-balloon",
    label: "GPU 超频试炼",
    predigerDelta: { y: -0.2 },
    anchorDeltas: { CH: -0.1, LS: 0.2 },
    updatedAt: "2026-12-06T01:15:00.000Z",
  });
  const afterReplay = synthesizeStudentProfile(record);
  assert.ok(afterReplay.computed.anchors.LS > combined.computed.anchors.LS);
  assert.equal(afterReplay.activeSources.length, 3);

  // 单独清除 gpu-balloon：只回退它的影响
  record = removeSourceContribution(record, "gpu-balloon", "2026-12-06T01:20:00.000Z");
  const afterRemove = synthesizeStudentProfile(record);
  assert.equal(afterRemove.activeSources.length, 2);
  assert.equal(afterRemove.activeSources.some((s) => s.sourceId === "gpu-balloon"), false);
});

test("用户手动微调覆写：最高优先级生效、支持单项恢复与一键恢复，且不破坏测算基准", () => {
  let record = createEmptyProfileRecord("stu-manual", "2026-12-06T02:00:00.000Z");
  record = upsertSourceContribution(record, {
    sourceId: "reigns-cards",
    label: "王权抉择卡",
    predigerDelta: { x: -0.3, y: 0.2 },
    anchorDeltas: { CH: 0.15, LS: -0.1 },
    updatedAt: "2026-12-06T02:01:00.000Z",
  });

  // 手动拖动 x 到 +0.8（越界自动钳位）以及 CH 到 0.95
  record = setManualOverrides(
    record,
    { prediger: { x: 1.5 }, anchors: { CH: 0.95 } },
    "2026-12-06T02:02:00.000Z",
  );
  const snap1 = synthesizeStudentProfile(record);
  assert.equal(snap1.computed.prediger.x, -0.3, "测算基准值不得被手动覆写污染");
  assert.equal(snap1.effectiveInput.prediger.x, 1, "越界手动值应钳位至 1");
  assert.equal(snap1.effectiveInput.prediger.y, 0.2, "未覆写的 y 轴仍使用测算值");
  assert.equal(snap1.effectiveInput.anchors.CH, 0.95);
  assert.equal(snap1.overriddenFields.predigerX, true);
  assert.equal(snap1.overriddenFields.predigerY, false);
  assert.deepEqual(snap1.overriddenFields.anchors, ["CH"]);

  // 单项恢复 CH → CH 回到测算值 0.65，x 仍保持手动值 1
  record = clearManualOverrideField(
    record,
    { kind: "anchor", key: "CH" },
    "2026-12-06T02:03:00.000Z",
  );
  const snap2 = synthesizeStudentProfile(record);
  assert.equal(snap2.effectiveInput.anchors.CH, 0.65);
  assert.equal(snap2.effectiveInput.prediger.x, 1);
  assert.deepEqual(snap2.overriddenFields.anchors, []);

  // 一键清空全部手动微调
  record = clearAllManualOverrides(record, "2026-12-06T02:04:00.000Z");
  const snap3 = synthesizeStudentProfile(record);
  assert.equal(record.manualOverrides, null);
  assert.deepEqual(snap3.effectiveInput.prediger, snap3.computed.prediger);
  assert.deepEqual(snap3.effectiveInput.anchors, snap3.computed.anchors);
});

test("持久化 Store：多账号隔离、刷新恢复、清空缓存哨兵、脏数据容错与隐私模式降级", () => {
  const mem = createMemoryStorage();
  const store = createMatchingProfileStore(() => mem);

  // 账号 A 写入来源 + 年级 + 手动微调
  const resA = store.saveSource("20230001", {
    sourceId: "reigns-cards",
    label: "王权抉择卡",
    predigerDelta: { x: 0.4, y: 0.3 },
    anchorDeltas: { EC: 0.25 },
    updatedAt: "2026-12-06T03:00:00.000Z",
  });
  assert.equal(resA.ok, true);
  store.saveGrade("20230001", "junior", "2026-12-06T03:01:00.000Z");
  store.patchManualOverrides("20230001", { anchors: { SV: 0.9 } }, "2026-12-06T03:02:00.000Z");

  // 账号 B 写入不同数据
  store.saveSource("20230002", {
    sourceId: "reigns-cards",
    label: "王权抉择卡",
    predigerDelta: { x: -0.7, y: -0.4 },
    anchorDeltas: { TF: 0.35 },
    updatedAt: "2026-12-06T03:03:00.000Z",
  });

  // 模拟刷新页面：新建 Store 实例读同一份 localStorage
  const reloadedStore = createMatchingProfileStore(() => mem);
  const recA = reloadedStore.readRecord("20230001");
  const recB = reloadedStore.readRecord("20230002");
  assert.equal(recA.studentGrade, "junior");
  assert.equal(synthesizeStudentProfile(recA).effectiveInput.anchors.SV, 0.9);
  assert.equal(recB.studentGrade, undefined);
  assert.equal(synthesizeStudentProfile(recB).effectiveInput.prediger.x, -0.7);

  // 清空账号 A 后不得读回陈旧缓存，且不影响账号 B
  reloadedStore.clearAccount("20230001");
  assert.deepEqual(reloadedStore.readRecord("20230001").sources, {});
  assert.equal(Object.keys(reloadedStore.readRecord("20230002").sources).length, 1);

  // 脏 JSON 容错：自动忽略不崩溃
  mem.setItem(MATCHING_PROFILE_STORAGE_KEY, "{broken json");
  const corruptStore = createMatchingProfileStore(() => mem);
  assert.deepEqual(corruptStore.readRecord("20230001").sources, {});

  // 隐私模式 / Storage 不可用：无声降级返回 ok: false，不抛异常
  const privateStore = createMatchingProfileStore(() => null);
  const outcome = privateStore.saveSource("20230001", {
    sourceId: "reigns-cards",
    label: "王权抉择卡",
    updatedAt: "2026-12-06T03:10:00.000Z",
  });
  assert.equal(outcome.ok, false);
});

test("算法透明透视字段：runMatchEngine 透出精确 TOPSIS 几何距离 dPlus / dMinus / closeness", () => {
  let record = createEmptyProfileRecord("stu-topsis", "2026-12-06T04:00:00.000Z");
  record = upsertSourceContribution(record, {
    sourceId: "reigns-cards",
    label: "王权抉择卡",
    predigerDelta: { x: 0.25, y: 0.45 },
    anchorDeltas: { CH: 0.25, EC: 0.2, TF: 0.15 },
    preferredDirections: [{ directionId: "multimodal", weight: 1 }],
    updatedAt: "2026-12-06T04:01:00.000Z",
  });

  const snapshot = synthesizeStudentProfile(record);
  const output = runMatchEngine(snapshot.effectiveInput, ALL_MENTOR_PROFILES);

  const topDir = output.directionRankings[0];
  assert.ok(topDir.topsis.dPlus >= 0 && topDir.topsis.dMinus > 0);
  const dirCloseness = topDir.topsis.dMinus / (topDir.topsis.dPlus + topDir.topsis.dMinus);
  assert.ok(Math.abs(dirCloseness - topDir.topsis.closeness) < 1e-3);

  const topMentor = output.mentorMatches[0];
  assert.ok(topMentor.topsis.dPlus >= 0 && topMentor.topsis.dMinus > 0);
  const mentorCloseness =
    topMentor.topsis.dMinus / (topMentor.topsis.dPlus + topMentor.topsis.dMinus);
  assert.ok(Math.abs(mentorCloseness - topMentor.topsis.closeness) < 1e-3);
  assert.ok(Math.abs(topMentor.topsis.closeness * 100 - topMentor.fitScore) <= 0.15);
});

test("clearManualOverrideField({ kind: 'prediger' })：一次性同步回多源小游戏综合坐标且保留锚点微调", () => {
  let record = createEmptyProfileRecord("stu-multi-sync", "2026-12-07T04:00:00.000Z");
  record = upsertSourceContribution(record, {
    sourceId: "reigns-cards",
    label: "王权抉择卡",
    predigerDelta: { x: 0.2, y: -0.5 },
    updatedAt: "2026-12-07T04:01:00.000Z",
  });
  record = upsertSourceContribution(record, {
    sourceId: "future-mini-game",
    label: "未来新小游戏",
    predigerDelta: { x: 0.15, y: 0.2 },
    updatedAt: "2026-12-07T04:02:00.000Z",
  });
  record = setManualOverrides(
    record,
    { prediger: { x: -0.8, y: 0.9 }, anchors: { LS: 0.88 } },
    "2026-12-07T04:03:00.000Z",
  );

  const before = synthesizeStudentProfile(record);
  assert.equal(before.effectiveInput.prediger.x, -0.8);
  assert.equal(before.effectiveInput.prediger.y, 0.9);
  assert.equal(before.overriddenFields.predigerX, true);
  assert.equal(before.overriddenFields.predigerY, true);

  record = clearManualOverrideField(record, { kind: "prediger" }, "2026-12-07T04:04:00.000Z");
  const after = synthesizeStudentProfile(record);
  assert.equal(after.overriddenFields.predigerX, false);
  assert.equal(after.overriddenFields.predigerY, false);
  assert.equal(after.effectiveInput.prediger.x, after.computed.prediger.x);
  assert.equal(after.effectiveInput.prediger.y, after.computed.prediger.y);
  assert.equal(after.effectiveInput.prediger.x, 0.35);
  assert.equal(after.effectiveInput.prediger.y, -0.3);
  assert.equal(after.effectiveInput.anchors.LS, 0.88, "锚点手动微调应原样保留");
});
