import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import type {
  EnrichedMentorProfile,
  ScheinAnchorVector,
  StudentMatchInput,
} from "../../contracts/matching-model.ts";
import { MATCH_DIRECTIONS } from "./interest-directions.ts";
import {
  acmDirectionSimilarity,
  computeAbsoluteTopsis,
  computeAccessibilityScore,
  computeAnchorCosine,
  computePredigerScore,
  runMatchEngine,
} from "./matching-engine.ts";
import { ALL_MENTOR_PROFILES, MENTOR_PROFILE_DATASET } from "./mentor-profiles.ts";
import {
  DIRECTION_MODELS,
  PRESET_AHP_ANCHOR,
  PRESET_AHP_COLD,
  PRESET_AHP_TOP,
  SCHEIN_ANCHOR_KEYS,
} from "./model-config.ts";

const BALANCED_ANCHORS: ScheinAnchorVector = {
  TF: 0.7,
  CH: 0.6,
  EC: 0.7,
  SE: 0.7,
  SV: 0.5,
  AU: 0.6,
  LS: 0.6,
  GM: 0.5,
};

function makeSyntheticMentor(
  overrides: Partial<EnrichedMentorProfile> & { mentorId: string; name: string },
): EnrichedMentorProfile {
  return {
    title: "副教授",
    eligibility: "eligible",
    directionIds: ["vision"],
    acmCategories: ["CM"],
    rawDirections: ["计算机视觉"],
    prediger: { x: -0.2, y: 0.4 },
    anchors: { ...BALANCED_ANCHORS },
    baseAccessibilityScore: 0.8,
    recruitmentTier: "undergrad_welcome",
    objectiveSignals: {
      earlyUndergradWelcome: false,
      competitionFriendly: false,
      highIntensityWarning: false,
    },
    profileConfidence: "L2_public_evidence",
    evidenceTags: ["测试构造样本"],
    ...overrides,
  };
}

test("AHP 预设判断矩阵全部通过一致性检验（CR < 0.1），且 20 方向与 D20 骰面严格对齐", () => {
  for (const ahp of [PRESET_AHP_TOP, PRESET_AHP_COLD, PRESET_AHP_ANCHOR]) {
    assert.equal(ahp.consistent, true);
    assert.ok(ahp.cr < 0.1, `CR=${ahp.cr} 应严格小于 0.1`);
    const weightSum = ahp.weights.reduce((sum, w) => sum + w, 0);
    assert.ok(Math.abs(weightSum - 1) < 1e-6, `权重和应为 1，实际为 ${weightSum}`);
  }

  assert.ok(PRESET_AHP_TOP.cr < 0.01);
  assert.equal(DIRECTION_MODELS.length, MATCH_DIRECTIONS.length);
  assert.deepEqual(
    DIRECTION_MODELS.map((item) => [item.face, item.id]),
    MATCH_DIRECTIONS.map((item) => [item.face, item.id]),
  );
});

test("离线脱敏导师画像数据集结构完整、L2 占比高，且零隐私字段泄露", async () => {
  const { stats, profiles } = MENTOR_PROFILE_DATASET;
  assert.equal(profiles.length, 163);
  assert.equal(stats.totalRecords, 163);
  assert.equal(stats.eligibleCount, 141);
  assert.equal(stats.confirmRequiredCount, 9);
  assert.equal(stats.excludedCount, 13);

  const activeCount = stats.eligibleCount + stats.confirmRequiredCount;
  assert.ok(stats.l2ConfidenceCount / activeCount >= 0.85, "深度表 L2 覆盖率应不低于 85%");

  for (const profile of profiles) {
    assert.ok(profile.prediger.x >= -1 && profile.prediger.x <= 1);
    assert.ok(profile.prediger.y >= -1 && profile.prediger.y <= 1);
    assert.ok(profile.baseAccessibilityScore >= 0 && profile.baseAccessibilityScore <= 1);
    for (const key of SCHEIN_ANCHOR_KEYS) {
      assert.ok(profile.anchors[key] >= 0 && profile.anchors[key] <= 1);
    }
  }

  const rawText = await readFile(
    new URL("../../../data/szu-mentor-profiles.json", import.meta.url),
    "utf8",
  );
  assert.equal(/0755-/.test(rawText), false, "脱敏画像 JSON 不得包含办公电话");
  assert.equal(/@szu\.edu\.cn/.test(rawText), false, "脱敏画像 JSON 不得包含邮箱");
});

test("硬性资格过滤：13 位非导师人员永不推荐，博士后默认隔离且开关可控", () => {
  const input: StudentMatchInput = {
    prediger: { x: 0, y: 0.4 },
    anchors: BALANCED_ANCHORS,
    options: { limit: 200 },
  };

  const defaultOut = runMatchEngine(input, ALL_MENTOR_PROFILES);
  assert.equal(defaultOut.mentorMatches.length, 141);
  assert.equal(
    defaultOut.mentorMatches.some((item) => item.eligibility !== "eligible"),
    false,
  );

  const withPostdocs = runMatchEngine(
    { ...input, options: { limit: 200, includePostdocs: true } },
    ALL_MENTOR_PROFILES,
  );
  assert.equal(withPostdocs.mentorMatches.length, 150);
  const postdocs = withPostdocs.mentorMatches.filter(
    (item) => item.eligibility === "confirm_required",
  );
  assert.equal(postdocs.length, 9);
  for (const postdoc of postdocs) {
    assert.ok(postdoc.eligibilityNote && postdoc.eligibilityNote.includes("博士后"));
  }
  assert.equal(
    withPostdocs.mentorMatches.some((item) => item.eligibility === "excluded"),
    false,
  );
});

test("改进绝对 TOPSIS 算例精确校验：惩罚严重偏科冲突，且低匹配池不虚高", () => {
  const weights = PRESET_AHP_TOP.weights;
  const mentorA = computeAbsoluteTopsis([0.86, 0.84, 0.85, 1.0], weights);
  const mentorC = computeAbsoluteTopsis([0.76, 0.78, 0.7, 0.8], weights);
  const mentorB = computeAbsoluteTopsis([0.96, 0.15, 0.95, 0.5], weights);

  assert.ok(Math.abs(mentorA.fitScore - 85.1) <= 0.2);
  assert.ok(Math.abs(mentorC.fitScore - 76.1) <= 0.2);
  assert.ok(Math.abs(mentorB.fitScore - 56.1) <= 0.2);
  assert.ok(mentorA.fitScore > mentorC.fitScore);
  assert.ok(mentorC.fitScore > mentorB.fitScore);

  // 极端不匹配时绝不会像传统相对 TOPSIS 那样打出 90+ 虚高分
  const weakMentor = computeAbsoluteTopsis([0.2, 0.25, 0.1, 0.35], weights);
  assert.ok(weakMentor.fitScore < 30, `弱匹配得分不应虚高，实际=${weakMentor.fitScore}`);
});

test("冷探索模式与 D20 单方向锁面自动降维边界校验", () => {
  const mentorVision = makeSyntheticMentor({
    mentorId: "m-vision",
    name: "视觉导师",
    directionIds: ["vision"],
    acmCategories: ["CM"],
  });
  const mentorCross = makeSyntheticMentor({
    mentorId: "m-cross",
    name: "视觉医学交叉导师",
    directionIds: ["vision", "biomed"],
    acmCategories: ["CM", "APP"],
  });

  // 1. 无意向方向 → 冷探索 3 准则
  const coldOut = runMatchEngine(
    { prediger: { x: 0, y: 0.4 }, anchors: BALANCED_ANCHORS },
    [mentorVision, mentorCross],
  );
  assert.equal(coldOut.mode, "cold_explore_3_criteria");
  assert.equal(coldOut.mentorMatches[0].breakdown.s3Domain, null);

  // 2. 单方向锁面且只锁定同一方向 → 自动降维为 3 准则，避免 S3 恒 1.0 稀释区分度
  const singleLockOut = runMatchEngine(
    {
      prediger: { x: 0, y: 0.4 },
      anchors: BALANCED_ANCHORS,
      preferredDirections: [{ directionId: "vision", weight: 1 }],
      options: { restrictToDirectionId: "vision" },
    },
    [mentorVision, mentorCross],
  );
  assert.equal(singleLockOut.mode, "cold_explore_3_criteria");
  assert.equal(singleLockOut.mentorMatches[0].breakdown.s3Domain, null);

  // 3. 单方向锁面但存在多意向方向 → 保留 4 准则，优先奖励交叉覆盖导师
  const crossLockOut = runMatchEngine(
    {
      prediger: { x: 0, y: 0.4 },
      anchors: BALANCED_ANCHORS,
      preferredDirections: [
        { directionId: "vision", weight: 0.5 },
        { directionId: "biomed", weight: 0.5 },
      ],
      options: { restrictToDirectionId: "vision" },
    },
    [mentorVision, mentorCross],
  );
  assert.equal(crossLockOut.mode, "full_4_criteria");
  assert.equal(crossLockOut.mentorMatches[0].mentorId, "m-cross");
  assert.equal(crossLockOut.mentorMatches[0].breakdown.s3Domain, 1);
  assert.ok((crossLockOut.mentorMatches[1].breakdown.s3Domain ?? 1) < 1);
});

test("确定性、同分打破与大三年级提前进组增益校验", () => {
  const mWelcome = makeSyntheticMentor({
    mentorId: "m-welcome",
    name: "欢迎本科生导师",
    baseAccessibilityScore: 0.9,
    recruitmentTier: "undergrad_welcome",
    objectiveSignals: {
      earlyUndergradWelcome: true,
      competitionFriendly: true,
      highIntensityWarning: false,
    },
  });
  const mUnspecified = makeSyntheticMentor({
    mentorId: "m-unspec",
    name: "未确认导师",
    baseAccessibilityScore: 0.4,
    recruitmentTier: "unspecified",
  });

  const input: StudentMatchInput = {
    prediger: { x: -0.2, y: 0.4 },
    anchors: BALANCED_ANCHORS,
    studentGrade: "junior",
  };

  const run1 = runMatchEngine(input, [mUnspecified, mWelcome]);
  const run2 = runMatchEngine(input, [mUnspecified, mWelcome]);
  assert.deepEqual(run1, run2);

  assert.equal(run1.mentorMatches[0].mentorId, "m-welcome");
  assert.ok(
    Math.abs(computeAccessibilityScore(mWelcome, "junior") - 0.98) < 1e-6,
    "大三学生命中提前进组应获得 +0.08 增益",
  );
  assert.ok(
    Math.abs(computeAccessibilityScore(mWelcome, "senior") - 0.9) < 1e-6,
    "大四学生不叠加大三提前进组增益",
  );
  assert.ok(
    run1.mentorMatches[0].ruleBasedReasons.some((reason) => reason.includes("大三提前进组")),
  );
});

test("边界鲁棒性：越界坐标钳位、全 0 锚向量兜底、ACM 层级相似度与 D20 灵感池规则", () => {
  assert.equal(acmDirectionSimilarity("vision", "vision"), 1.0);
  assert.equal(acmDirectionSimilarity("vision", "multimodal"), 0.5); // 同属 CM
  assert.equal(acmDirectionSimilarity("vision", "biomed"), 0.3); // CM <-> APP
  assert.equal(acmDirectionSimilarity("hci", "graphics"), 0.3); // 方向补充邻接
  assert.equal(acmDirectionSimilarity("chip", "hci"), 0); // 无直接关联

  const zeroAnchors: ScheinAnchorVector = {
    TF: 0,
    CH: 0,
    EC: 0,
    SE: 0,
    SV: 0,
    AU: 0,
    LS: 0,
    GM: 0,
  };

  const out = runMatchEngine(
    {
      prediger: { x: 9.5, y: -4.2 },
      anchors: zeroAnchors,
      options: { limit: 5 },
    },
    ALL_MENTOR_PROFILES,
  );

  assert.equal(out.usedDefaultAnchors, true);
  assert.deepEqual(out.studentSummary.prediger, { x: 1, y: -1 });
  assert.equal(out.studentSummary.quadrantId, "Q4_product_data");
  assert.equal(out.directionRankings.length, 20);
  assert.equal(Number.isNaN(out.mentorMatches[0].fitScore), false);

  // D20 灵感池严格排除前 3 名，且至少存在候选
  for (let i = 0; i < 3; i += 1) {
    assert.equal(out.directionRankings[i].isInspirationCandidate, false);
  }
  assert.ok(out.directionRankings.some((item) => item.isInspirationCandidate));

  // 基础核验 S1 与 S2 数值范围
  assert.equal(computePredigerScore({ x: 0, y: 0 }, { x: 0, y: 0 }), 1);
  assert.ok(computeAnchorCosine(BALANCED_ANCHORS, BALANCED_ANCHORS) > 0.999);
});

test("端到端真实数据验证：截然不同的两位学生应获得差异化的方向与导师推荐（印证双向契合而非固定排名）", () => {
  // 学生甲：偏人机交互/创意造物/社会赋能/节奏可控
  const studentA = runMatchEngine(
    {
      prediger: { x: 0.85, y: 0.35 },
      anchors: { TF: 0.5, CH: 0.4, EC: 0.95, SE: 0.7, SV: 0.9, AU: 0.8, LS: 0.85, GM: 0.5 },
      options: { limit: 5 },
    },
    ALL_MENTOR_PROFILES,
  );

  // 学生乙：偏底层芯片与系统/硬核技术/前沿攻坚
  const studentB = runMatchEngine(
    {
      prediger: { x: -0.85, y: 0.25 },
      anchors: { TF: 0.98, CH: 0.95, EC: 0.4, SE: 0.35, SV: 0.25, AU: 0.5, LS: 0.25, GM: 0.3 },
      options: { limit: 5 },
    },
    ALL_MENTOR_PROFILES,
  );

  const topDirsA = studentA.directionRankings.slice(0, 3).map((d) => d.directionId);
  const topDirsB = studentB.directionRankings.slice(0, 3).map((d) => d.directionId);
  assert.ok(topDirsA.includes("hci") || topDirsA.includes("biomed"));
  assert.ok(topDirsB.includes("chip") || topDirsB.includes("hpc") || topDirsB.includes("embodied"));
  assert.notDeepEqual(topDirsA, topDirsB);

  const topMentorsA = new Set(studentA.mentorMatches.map((m) => m.mentorId));
  const topMentorsB = new Set(studentB.mentorMatches.map((m) => m.mentorId));
  const overlap = [...topMentorsA].filter((id) => topMentorsB.has(id));
  assert.ok(overlap.length <= 1, `截然不同画像的 Top 5 导师不应高度雷同，重合=${overlap.join(",")}`);
});
