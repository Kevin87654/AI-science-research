/**
 * 毕业设计兴趣匹配模型（v1.1）确定性白盒核心引擎。
 *
 * 严格遵循《兴趣匹配模型与算法设计方案书》v1.1 §5：
 * - 纯函数、零副作用、相同输入永远产生完全一致的排序与契合度分值；
 * - 阶段 A：20 个标准方向簇等权 2 准则绝对 TOPSIS + D20 灵感暴击池判定；
 * - 阶段 B：硬资格过滤 + 4/3 准则自动切换 + AHP 权重 + 改进绝对理想解 TOPSIS；
 * - 所有输出分值均定义为“面向当前学生画像的双向契合度”，严守不给导师绝对排名的红线。
 */
import type {
  AcmTopCategory,
  DirectionMatchResult,
  DirectionPreference,
  EnrichedMentorProfile,
  MatchEngineOutput,
  MentorMatchResult,
  PredigerCoord,
  PredigerQuadrantId,
  ScheinAnchorKey,
  ScheinAnchorVector,
  StudentGrade,
  StudentMatchInput,
} from "../../contracts/matching-model.ts";
import {
  ACM_CROSS_L1_PAIRS,
  DIRECTION_MODEL_BY_ID,
  DIRECTION_MODELS,
  EXTRA_ADJACENT_DIRECTION_PAIRS,
  MATCHING_CONSTANTS,
  PREDIGER_QUADRANT_META,
  PRESET_AHP_ANCHOR,
  PRESET_AHP_COLD,
  PRESET_AHP_TOP,
  SCHEIN_ANCHOR_KEYS,
  SCHEIN_ANCHOR_META,
} from "./model-config.ts";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** 将输入 Prediger 坐标安全钳位至 [-1, 1]^2 */
export function clampPredigerCoord(coord: PredigerCoord): PredigerCoord {
  const x = Number.isFinite(coord.x) ? clamp(coord.x, -1, 1) : 0;
  const y = Number.isFinite(coord.y) ? clamp(coord.y, -1, 1) : 0;
  return { x, y };
}

/** 根据 Prediger 坐标判定所属计算机毕设四象限 */
export function resolvePredigerQuadrant(coord: PredigerCoord): PredigerQuadrantId {
  if (coord.x >= 0 && coord.y >= 0) return "Q1_creative_app";
  if (coord.x < 0 && coord.y >= 0) return "Q2_hardcore_algo";
  if (coord.x < 0 && coord.y < 0) return "Q3_system_infra";
  return "Q4_product_data";
}

/** 校验并归一化学生 8 锚向量；全 0 时退化为全 0.5 均匀基准 */
export function normalizeStudentAnchors(input: ScheinAnchorVector): {
  vector: ScheinAnchorVector;
  usedDefault: boolean;
} {
  const sanitized = Object.fromEntries(
    SCHEIN_ANCHOR_KEYS.map((key) => {
      const raw = input[key];
      const safe = Number.isFinite(raw) ? clamp(raw, 0, 1) : 0;
      return [key, safe];
    }),
  ) as ScheinAnchorVector;

  const normSq = SCHEIN_ANCHOR_KEYS.reduce((sum, key) => sum + sanitized[key] ** 2, 0);
  if (normSq <= MATCHING_CONSTANTS.EPSILON) {
    const fallback = Object.fromEntries(
      SCHEIN_ANCHOR_KEYS.map((key) => [key, 0.5]),
    ) as ScheinAnchorVector;
    return { vector: fallback, usedDefault: true };
  }

  return { vector: sanitized, usedDefault: false };
}

/** 维度 S1：Prediger 2D 高斯径向衰减契合度 (0, 1] */
export function computePredigerScore(student: PredigerCoord, target: PredigerCoord): number {
  const dx = student.x - target.x;
  const dy = student.y - target.y;
  const distSq = dx * dx + dy * dy;
  const sigma = MATCHING_CONSTANTS.PREDIGER_SIGMA;
  return Math.exp(-distSq / (2 * sigma * sigma));
}

/** 维度 S2：施恩 8 锚加权余弦相似度 [0, 1] */
export function computeAnchorCosine(
  studentAnchors: ScheinAnchorVector,
  targetAnchors: ScheinAnchorVector,
  anchorWeights: readonly number[] = PRESET_AHP_ANCHOR.weights,
): number {
  let numerator = 0;
  let studentNormSq = 0;
  let targetNormSq = 0;

  for (let i = 0; i < SCHEIN_ANCHOR_KEYS.length; i += 1) {
    const key = SCHEIN_ANCHOR_KEYS[i];
    const u = anchorWeights[i] ?? 0;
    const sVal = clamp(studentAnchors[key] ?? 0, 0, 1);
    const tVal = clamp(targetAnchors[key] ?? 0, 0, 1);

    numerator += u * sVal * tVal;
    studentNormSq += u * sVal * sVal;
    targetNormSq += u * tVal * tVal;
  }

  const denom = Math.sqrt(studentNormSq) * Math.sqrt(targetNormSq) + MATCHING_CONSTANTS.EPSILON;
  return clamp(numerator / denom, 0, 1);
}

/** 计算双方加权契合贡献最高的前 k 个职业锚 */
export function findTopAlignedAnchors(
  studentAnchors: ScheinAnchorVector,
  targetAnchors: ScheinAnchorVector,
  anchorWeights: readonly number[] = PRESET_AHP_ANCHOR.weights,
  count = 2,
): ScheinAnchorKey[] {
  return SCHEIN_ANCHOR_KEYS.map((key, index) => ({
    key,
    contribution: (anchorWeights[index] ?? 0) * studentAnchors[key] * targetAnchors[key],
  }))
    .sort((a, b) => b.contribution - a.contribution || a.key.localeCompare(b.key))
    .slice(0, count)
    .map((entry) => entry.key);
}

const CROSS_L1_SET = new Set<string>(
  ACM_CROSS_L1_PAIRS.flatMap(([a, b]) => [`${a}:${b}`, `${b}:${a}`]),
);

const EXTRA_DIRECTION_PAIR_SET = new Set<string>(
  EXTRA_ADJACENT_DIRECTION_PAIRS.flatMap(([a, b]) => [`${a}:${b}`, `${b}:${a}`]),
);

function areCrossL1Adjacent(a: AcmTopCategory, b: AcmTopCategory): boolean {
  return CROSS_L1_SET.has(`${a}:${b}`);
}

/** 计算两个标准方向 ID 之间的 ACM CCS 层级相似度 */
export function acmDirectionSimilarity(dirIdA: string, dirIdB: string): number {
  if (dirIdA === dirIdB) return 1.0;

  if (EXTRA_DIRECTION_PAIR_SET.has(`${dirIdA}:${dirIdB}`)) {
    return 0.3;
  }

  const specA = DIRECTION_MODEL_BY_ID.get(dirIdA);
  const specB = DIRECTION_MODEL_BY_ID.get(dirIdB);
  if (!specA || !specB) return 0;

  if (specA.acmL1 === specB.acmL1) return 0.5;
  if (areCrossL1Adjacent(specA.acmL1, specB.acmL1)) return 0.3;
  return 0;
}

function normalizeDirectionPreferences(
  prefs: readonly DirectionPreference[] | undefined,
): Array<{ directionId: string; alpha: number }> {
  if (!prefs || prefs.length === 0) return [];
  const valid = prefs.filter(
    (item) =>
      DIRECTION_MODEL_BY_ID.has(item.directionId) &&
      Number.isFinite(item.weight) &&
      item.weight > 0,
  );
  if (valid.length === 0) return [];

  // 若存在重复 directionId，合并其权重
  const merged = new Map<string, number>();
  for (const item of valid) {
    merged.set(item.directionId, (merged.get(item.directionId) ?? 0) + item.weight);
  }
  const totalWeight = [...merged.values()].reduce((sum, w) => sum + w, 0);
  if (totalWeight <= 0) return [];

  return [...merged.entries()].map(([directionId, weight]) => ({
    directionId,
    alpha: weight / totalWeight,
  }));
}

/** 维度 S3：ACM CCS 学科方向层级契合度 [0, 1] */
export function computeAcmDomainScore(
  normalizedPrefs: ReadonlyArray<{ directionId: string; alpha: number }>,
  mentorDirectionIds: readonly string[],
): number {
  if (normalizedPrefs.length === 0 || mentorDirectionIds.length === 0) return 0;

  let total = 0;
  for (const pref of normalizedPrefs) {
    let bestSim = 0;
    for (const mentorDirId of mentorDirectionIds) {
      const sim = acmDirectionSimilarity(pref.directionId, mentorDirId);
      if (sim > bestSim) bestSim = sim;
    }
    total += pref.alpha * bestSim;
  }

  return clamp(total, 0, 1);
}

/** 维度 S4：本科生招募公开可达性（含大三提前进组动态增益） [0, 1] */
export function computeAccessibilityScore(
  mentor: EnrichedMentorProfile,
  studentGrade?: StudentGrade,
): number {
  const gradeBoost =
    studentGrade === "junior" && mentor.objectiveSignals.earlyUndergradWelcome
      ? MATCHING_CONSTANTS.JUNIOR_EARLY_WELCOME_BOOST
      : 0;
  return clamp(mentor.baseAccessibilityScore + gradeBoost, 0, 1);
}

export interface AbsoluteTopsisResult {
  dPlus: number;
  dMinus: number;
  closeness: number;
  /** 0 ~ 100，保留 1 位小数 */
  fitScore: number;
}

/**
 * 改进绝对理想解 TOPSIS（Absolute TOPSIS）：
 * 正理想解固定为 Z+ = (w_1, ..., w_m)，负理想解固定为 Z- = (0, ..., 0)。
 */
export function computeAbsoluteTopsis(
  scores: readonly number[],
  weights: readonly number[],
): AbsoluteTopsisResult {
  if (scores.length === 0 || scores.length !== weights.length) {
    throw new Error("TOPSIS 分数向量与权重向量长度必须一致且非空");
  }

  let dPlusSq = 0;
  let dMinusSq = 0;
  for (let i = 0; i < scores.length; i += 1) {
    const s = clamp(scores[i], 0, 1);
    const w = weights[i];
    dPlusSq += (w * (1 - s)) ** 2;
    dMinusSq += (w * s) ** 2;
  }

  const dPlus = Math.sqrt(dPlusSq);
  const dMinus = Math.sqrt(dMinusSq);
  const denom = dPlus + dMinus;
  const closeness = denom <= MATCHING_CONSTANTS.EPSILON ? 0 : dMinus / denom;

  return {
    dPlus,
    dMinus,
    closeness,
    fitScore: roundTo(closeness * 100, 1),
  };
}

/**
 * 阶段 A：计算 20 个标准方向簇的个性化契合度排序，并标记 D20 灵感暴击池。
 */
export function rankDirections(
  studentCoord: PredigerCoord,
  studentAnchors: ScheinAnchorVector,
): DirectionMatchResult[] {
  const equalWeights = [0.5, 0.5] as const;

  const ranked = DIRECTION_MODELS.map((spec) => {
    const s1 = computePredigerScore(studentCoord, spec.prediger);
    const s2 = computeAnchorCosine(studentAnchors, spec.anchors);
    const topsis = computeAbsoluteTopsis([s1, s2], equalWeights);

    return {
      directionId: spec.id,
      face: spec.face,
      fitScore: topsis.fitScore,
      s1Interest: roundTo(s1, 4),
      s2Anchor: roundTo(s2, 4),
      topsis: {
        dPlus: roundTo(topsis.dPlus, 4),
        dMinus: roundTo(topsis.dMinus, 4),
        closeness: roundTo(topsis.closeness, 4),
      },
      isInspirationCandidate: false,
    };
  }).sort((a, b) => b.fitScore - a.fitScore || a.face - b.face);

  // 判定 D20 灵感暴击池：排除 Top 3 且 65 <= fitScore <= 85；若为空则降级取第 4–8 名
  let inspirationCount = 0;
  for (let i = 3; i < ranked.length; i += 1) {
    const score = ranked[i].fitScore;
    if (
      score >= MATCHING_CONSTANTS.INSPIRATION_MIN_SCORE &&
      score <= MATCHING_CONSTANTS.INSPIRATION_MAX_SCORE
    ) {
      ranked[i].isInspirationCandidate = true;
      inspirationCount += 1;
    }
  }

  if (inspirationCount === 0) {
    for (let i = 3; i < Math.min(8, ranked.length); i += 1) {
      ranked[i].isInspirationCandidate = true;
    }
  }

  return ranked;
}

function buildRuleBasedReasons(params: {
  mentor: EnrichedMentorProfile;
  studentQuadrant: PredigerQuadrantId;
  studentGrade?: StudentGrade;
  s1: number;
  s2: number;
  s3: number | null;
  matchedDirectionIds: readonly string[];
  topAlignedAnchors: readonly ScheinAnchorKey[];
}): string[] {
  const {
    mentor,
    studentQuadrant,
    studentGrade,
    s1,
    s2,
    s3,
    matchedDirectionIds,
    topAlignedAnchors,
  } = params;
  const reasons: string[] = [];

  if (matchedDirectionIds.length > 0) {
    const dirNames = matchedDirectionIds
      .map((id) => DIRECTION_MODEL_BY_ID.get(id)?.name ?? id)
      .slice(0, 2)
      .join("、");
    reasons.push(`方向契合：覆盖你关注的【${dirNames}】方向`);
  } else if (s3 !== null && s3 >= 0.45) {
    reasons.push("跨领域关联：与你的意向方向同属相近 ACM 学科大类，迁移成本较低");
  }

  if (s1 >= 0.78) {
    const qName = PREDIGER_QUADRANT_META[studentQuadrant].name;
    reasons.push(`兴趣空间贴近：课题定位接近你所在的「${qName}」`);
  }

  if (s2 >= 0.75 && topAlignedAnchors.length > 0) {
    const anchorLabels = topAlignedAnchors
      .map((key) => `${SCHEIN_ANCHOR_META[key].name}(${key})`)
      .join("、");
    reasons.push(`诉求结构吻合：在【${anchorLabels}】维度与你的毕设目标高度一致`);
  }

  if (studentGrade === "junior" && mentor.objectiveSignals.earlyUndergradWelcome) {
    reasons.push("大三提前进组友好：官网明确欢迎大二/大三本科生提前开展科研");
  } else if (mentor.recruitmentTier === "undergrad_welcome") {
    reasons.push("本科生可达性高：官网公开信息明确欢迎本科生联系");
  }

  if (mentor.objectiveSignals.competitionFriendly) {
    reasons.push("实战/竞赛加分：公开资料提及支持本科生竞赛或创新项目");
  }

  if (mentor.objectiveSignals.highIntensityWarning) {
    reasons.push("节奏提醒：官网明示课题组有较高投入强度要求，建议提前评估时间安排");
  }

  if (reasons.length === 0) {
    reasons.push("综合多维契合：在兴趣坐标与课题特征上与你的当前画像较为接近");
  }

  return reasons.slice(0, 4);
}

/**
 * 兴趣匹配模型主入口（双阶段确定性白盒计算）。
 */
export function runMatchEngine(
  input: StudentMatchInput,
  profiles: readonly EnrichedMentorProfile[],
): MatchEngineOutput {
  const studentCoord = clampPredigerCoord(input.prediger);
  const quadrantId = resolvePredigerQuadrant(studentCoord);
  const { vector: studentAnchors, usedDefault: usedDefaultAnchors } = normalizeStudentAnchors(
    input.anchors,
  );

  // 学生端 8 锚自我认知摘要（前 2 主导锚 + 1 最弱锚）
  const sortedAnchors = SCHEIN_ANCHOR_KEYS.map((key) => ({
    key,
    score: roundTo(studentAnchors[key], 4),
  })).sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));

  const studentSummary: MatchEngineOutput["studentSummary"] = {
    prediger: studentCoord,
    quadrantId,
    topAnchors: sortedAnchors.slice(0, 2),
    lowestAnchor: sortedAnchors[sortedAnchors.length - 1],
  };

  // 阶段 A：20 方向契合度排序
  const directionRankings = rankDirections(studentCoord, studentAnchors);

  // 阶段 B：解析方向意向与模式判定
  const normalizedPrefs = normalizeDirectionPreferences(input.preferredDirections);
  const restrictDirId = input.options?.restrictToDirectionId;
  const includePostdocs = input.options?.includePostdocs ?? false;
  const limit = Math.max(1, input.options?.limit ?? 10);

  // 单方向锁面且无额外交叉意向时，池内所有导师 S3 恒为 1.0，自动切为 3 准则避免稀释区分度
  const isSingleLockedDirectionOnly =
    Boolean(restrictDirId) &&
    (normalizedPrefs.length === 0 ||
      (normalizedPrefs.length === 1 && normalizedPrefs[0].directionId === restrictDirId));

  const useColdThreeCriteria = normalizedPrefs.length === 0 || isSingleLockedDirectionOnly;
  const mode: MatchEngineOutput["mode"] = useColdThreeCriteria
    ? "cold_explore_3_criteria"
    : "full_4_criteria";

  const activeWeights = useColdThreeCriteria ? PRESET_AHP_COLD.weights : PRESET_AHP_TOP.weights;

  // 1. 硬性资格过滤层（Eligibility Gate） + 可选方向簇限定
  const candidates = profiles.filter((mentor) => {
    if (mentor.eligibility === "excluded") return false;
    if (mentor.eligibility === "confirm_required" && !includePostdocs) return false;
    if (restrictDirId && !mentor.directionIds.includes(restrictDirId)) return false;
    return true;
  });

  // 2. 逐位导师计算四维子得分与绝对 TOPSIS 综合契合分
  const preferredIdSet = new Set(normalizedPrefs.map((item) => item.directionId));
  if (restrictDirId) preferredIdSet.add(restrictDirId);

  const mentorMatches: MentorMatchResult[] = candidates
    .map((mentor) => {
      const s1 = computePredigerScore(studentCoord, mentor.prediger);
      const s2 = computeAnchorCosine(studentAnchors, mentor.anchors);
      const s3 = useColdThreeCriteria
        ? null
        : computeAcmDomainScore(normalizedPrefs, mentor.directionIds);
      const s4 = computeAccessibilityScore(mentor, input.studentGrade);

      const criteriaScores = s3 === null ? [s1, s2, s4] : [s1, s2, s3, s4];
      const topsis = computeAbsoluteTopsis(criteriaScores, activeWeights);

      const matchedDirectionIds = mentor.directionIds.filter((id) => preferredIdSet.has(id));
      const topAlignedAnchors = findTopAlignedAnchors(studentAnchors, mentor.anchors);
      const ruleBasedReasons = buildRuleBasedReasons({
        mentor,
        studentQuadrant: quadrantId,
        studentGrade: input.studentGrade,
        s1,
        s2,
        s3,
        matchedDirectionIds,
        topAlignedAnchors,
      });

      return {
        mentorId: mentor.mentorId,
        name: mentor.name,
        title: mentor.title,
        fitScore: topsis.fitScore,
        breakdown: {
          s1Interest: roundTo(s1, 4),
          s2Anchor: roundTo(s2, 4),
          s3Domain: s3 === null ? null : roundTo(s3, 4),
          s4Accessibility: roundTo(s4, 4),
        },
        topsis: {
          dPlus: roundTo(topsis.dPlus, 4),
          dMinus: roundTo(topsis.dMinus, 4),
          closeness: roundTo(topsis.closeness, 4),
        },
        matchedDirectionIds,
        topAlignedAnchors,
        objectiveSignals: mentor.objectiveSignals,
        eligibility: mentor.eligibility,
        ...(mentor.eligibilityNote ? { eligibilityNote: mentor.eligibilityNote } : {}),
        profileConfidence: mentor.profileConfidence,
        ruleBasedReasons,
        disclaimer: MATCHING_CONSTANTS.COMPLIANCE_DISCLAIMER,
      };
    })
    .sort(
      (a, b) =>
        b.fitScore - a.fitScore ||
        b.breakdown.s4Accessibility - a.breakdown.s4Accessibility ||
        b.breakdown.s1Interest - a.breakdown.s1Interest ||
        a.mentorId.localeCompare(b.mentorId),
    )
    .slice(0, limit);

  return {
    mode,
    usedDefaultAnchors,
    studentSummary,
    directionRankings,
    mentorMatches,
  };
}
