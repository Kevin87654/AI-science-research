import assert from "node:assert/strict";
import { test } from "node:test";

import type { MicroLabRating } from "../../../contracts/matching-model.ts";
import { DIRECTION_MODEL_BY_ID } from "../model-config.ts";
import {
  createEmptyProfileRecord,
  intentResultToSourceContribution,
  resetSourceWeights,
  setManualOverrides,
  setMicroLabState,
  setSourceWeights,
  synthesizeStudentProfile,
  upsertSourceContribution,
} from "../profile-aggregator.ts";
import { parseIntentByRules } from "../matching-ai.ts";
import {
  buildCrossModalInsight,
  computeStationMarginalImpact,
  evaluateRatingAffinity,
  inferProfileFromLabRatings,
  labRatingsToSourceContribution,
} from "./inference.ts";
import { ACADEMIC_REFERENCES, MICRO_LAB_STATIONS } from "./registry.ts";

function makeRating(
  stationId: string,
  directionId: string,
  score: number,
  unfamiliarButCurious = false,
): MicroLabRating {
  return {
    stationId,
    directionId,
    score,
    unfamiliarButCurious,
    ratedAt: "2026-12-07T06:00:00.000Z",
  };
}

test("注册表完整性：8 个工位覆盖全部 4 个 Prediger 象限且 directionId 全部有效", () => {
  assert.equal(MICRO_LAB_STATIONS.length, 8);
  assert.ok(ACADEMIC_REFERENCES.length >= 4);

  const quadrantCounts = new Map<string, number>();
  for (const station of MICRO_LAB_STATIONS) {
    const spec = DIRECTION_MODEL_BY_ID.get(station.directionId);
    assert.ok(spec, `工位 ${station.id} 的 directionId=${station.directionId} 必须存在于 DIRECTION_MODELS`);
    quadrantCounts.set(station.quadrantId, (quadrantCounts.get(station.quadrantId) ?? 0) + 1);
  }
  assert.equal(quadrantCounts.size, 4, "应精确覆盖 4 个象限");
  for (const [quad, count] of quadrantCounts.entries()) {
    assert.equal(count, 2, `象限 ${quad} 应恰好包含 2 个代表工位`);
  }
});

test("方案书 §4.2 场景 1 & 2：单关满分稳入目标象限，单关最低分非对称温和推离不贴墙", () => {
  const high = inferProfileFromLabRatings([makeRating("lab-security-sql", "security", 10)]);
  assert.ok(high.prediger.x < -0.25 && high.prediger.x > -0.5, `x=${high.prediger.x}`);
  assert.ok(high.prediger.y < -0.2 && high.prediger.y > -0.4, `y=${high.prediger.y}`);
  assert.ok(high.anchors.TF > 0.65, "高分安全应明显拉高 TF");
  assert.deepEqual(high.preferredDirections, [{ directionId: "security", weight: 1 }]);

  const low = inferProfileFromLabRatings([makeRating("lab-security-sql", "security", 1)]);
  assert.ok(low.prediger.x > 0 && low.prediger.x < 0.35, `非对称推离应温和，x=${low.prediger.x}`);
  assert.ok(low.prediger.y > 0 && low.prediger.y < 0.3, `非对称推离应温和，y=${low.prediger.y}`);
  assert.equal(low.preferredDirections.length, 0, "低分不应写入意向方向");
});

test("方案书 §4.2 场景 3 & 4：一高一低精准拉向高分象限；全打中性分保持原点附近", () => {
  const contrast = inferProfileFromLabRatings([
    makeRating("lab-hci-audit", "hci", 9),
    makeRating("lab-hpc-parallel", "hpc", 2),
  ]);
  assert.ok(contrast.prediger.x > 0.5, `x 应强指向 Q1，实际 ${contrast.prediger.x}`);
  assert.ok(contrast.prediger.y > 0.15, `y 应偏正向，实际 ${contrast.prediger.y}`);
  assert.ok(contrast.anchors.EC > 0.65);

  const neutral = inferProfileFromLabRatings([
    makeRating("lab-nlp-rag", "nlp", 5),
    makeRating("lab-vision-filter", "vision", 6),
    makeRating("lab-security-sql", "security", 5),
    makeRating("lab-se-review", "se", 6),
  ]);
  assert.ok(Math.abs(neutral.prediger.x) < 0.12);
  assert.ok(Math.abs(neutral.prediger.y) < 0.12);
});

test("方案书 §4.2 场景 5（UCI 2024 不熟保护）：打 5 分但勾选「不熟但想学」转为正向探索且加入意向", () => {
  const evalNormal = evaluateRatingAffinity(5, false);
  const evalProtected = evaluateRatingAffinity(5, true);
  assert.ok(evalNormal.effectiveWeight < 0);
  assert.equal(evalProtected.curiousProtected, true);
  assert.equal(evalProtected.effectiveWeight, 0.3);

  const inferred = inferProfileFromLabRatings([
    makeRating("lab-vision-filter", "vision", 5, true),
  ]);
  assert.ok(inferred.prediger.x < 0 && inferred.prediger.y > 0, "应保持向 vision 方向的正向引导");
  assert.equal(inferred.preferredDirections.length, 1);
  assert.equal(inferred.preferredDirections[0].directionId, "vision");
});

test("单工位边际白盒结算拆解：精确返回 ΔX/ΔY、前 3 变动锚点与意向标记", () => {
  const ratings: Record<string, MicroLabRating> = {
    "lab-se-review": makeRating("lab-se-review", "se", 9),
    "lab-vision-filter": makeRating("lab-vision-filter", "vision", 4, true),
  };
  const impact = computeStationMarginalImpact(ratings, "lab-se-review");
  assert.ok(impact);
  assert.equal(impact.directionId, "se");
  assert.equal(impact.addedToPreferred, true);
  assert.ok(impact.marginalPrediger.y < 0, "se 偏 -Y 工程落地");
  assert.ok(impact.topAnchorDeltas.length > 0);
});

test("多源 Convex Blend 权重融合：支持 70:30 / 50:50 / 0:100 自由配比，永不溢出且保留 AI 增量与手动覆写", () => {
  const t = "2026-12-07T06:10:00.000Z";
  let record = createEmptyProfileRecord("stu-blend", t);

  // 来源 1：王权卡（Q4 工程落地）
  record = upsertSourceContribution(record, {
    sourceId: "reigns-cards",
    label: "王权抉择卡",
    mergeMode: "blend",
    predigerDelta: { x: 0.4, y: -0.6 },
    anchorDeltas: { SE: 0.3, CH: -0.2 },
    preferredDirections: [{ directionId: "se", weight: 1 }],
    updatedAt: t,
  });

  // 来源 2：计院微实验室（Q2 视觉满分）
  const ratings: Record<string, MicroLabRating> = {
    "lab-vision-filter": makeRating("lab-vision-filter", "vision", 10),
  };
  const labContrib = labRatingsToSourceContribution(ratings, t);
  assert.ok(labContrib);
  record = setMicroLabState(record, ratings, labContrib, t);

  // 默认 70:30 配比
  const snap7030 = synthesizeStudentProfile(record);
  assert.equal(snap7030.blendSources.length, 2);
  const reignsRatio = snap7030.blendSources.find((s) => s.sourceId === "reigns-cards")?.normalizedRatio;
  const labRatio = snap7030.blendSources.find((s) => s.sourceId === "direction-lab")?.normalizedRatio;
  assert.equal(reignsRatio, 0.7);
  assert.equal(labRatio, 0.3);
  const expectedX7030 = Number((0.4 * 0.7 + (labContrib.predigerDelta?.x ?? 0) * 0.3).toFixed(3));
  assert.equal(snap7030.computed.prediger.x, expectedX7030);

  // 调为 30:70（实操优先）→ 坐标明显向微实验室方向移动
  record = setSourceWeights(record, { "reigns-cards": 0.3, "direction-lab": 0.7 }, t);
  const snap3070 = synthesizeStudentProfile(record);
  assert.ok(snap3070.computed.prediger.y > snap7030.computed.prediger.y);
  assert.ok(snap3070.computed.prediger.x < snap7030.computed.prediger.x);

  // 调为 0:100（纯微实验室）→ 精确等于微实验室坐标
  record = setSourceWeights(record, { "reigns-cards": 0, "direction-lab": 1 }, t);
  const snap0100 = synthesizeStudentProfile(record);
  assert.equal(snap0100.computed.prediger.x, labContrib.predigerDelta?.x);
  assert.equal(snap0100.computed.prediger.y, labContrib.predigerDelta?.y);

  // 叠加 AI 自由想法增量 + 手动覆写最高优先级
  const intent = parseIntentByRules("想做辅助视障人士出行的交互应用");
  record = upsertSourceContribution(record, intentResultToSourceContribution(intent, t));
  record = setManualOverrides(record, { prediger: { x: 0.88 } }, t);
  const snapWithOverride = synthesizeStudentProfile(record);
  assert.equal(snapWithOverride.effectiveInput.prediger.x, 0.88);
  assert.equal(snapWithOverride.overriddenFields.predigerX, true);

  // 双源认知反差洞察
  const insight = buildCrossModalInsight(record);
  assert.ok(insight);
  assert.equal(insight.kind, "contrast");
  assert.ok(insight.detail.includes("10/10"));

  // 重置权重恢复默认 70:30
  record = resetSourceWeights(record, t);
  const snapReset = synthesizeStudentProfile(record);
  assert.equal(
    snapReset.blendSources.find((s) => s.sourceId === "reigns-cards")?.normalizedRatio,
    0.7,
  );
});
