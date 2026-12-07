/**
 * 「计院微实验室」白盒画像反推引擎（纯函数，零 DOM 依赖）。
 *
 * 严格遵循《计院微实验室（方向微体验）与多源权重融合设计方案书》v1.1 §四：
 * - 100% 复用 `model-config.ts` 中 `DIRECTION_MODEL_BY_ID` 的官方先验坐标与 8 锚向量，零魔法常数；
 * - 唯一输入：用户 1~10 分主观喜好评分 + UCI 2024「目前还不熟，但很想学」防误扣分保护；
 * - 采用非对称负向推离（λ_neg = 0.45）与平滑置信阻尼（τ = 0.65），避免单关过激贴墙。
 */
import type { IsoDateTime } from "../../../contracts/common.ts";
import type {
  DirectionPreference,
  MicroLabRating,
  PredigerCoord,
  ProfileSourceContribution,
  ScheinAnchorKey,
  ScheinAnchorVector,
  StudentProfileRecord,
} from "../../../contracts/matching-model.ts";
import { resolvePredigerQuadrant } from "../matching-engine.ts";
import {
  DIRECTION_MODEL_BY_ID,
  PREDIGER_QUADRANT_META,
  SCHEIN_ANCHOR_KEYS,
} from "../model-config.ts";
import { MICRO_LAB_SOURCE_ID, MICRO_LAB_STATION_BY_ID } from "./registry.ts";
import type {
  CrossModalInsight,
  MicroLabInferenceResult,
  MicroLabStationImpact,
} from "./types.ts";

export const MICRO_LAB_MATH = {
  /** 中性分值（1~10 的对称中点） */
  NEUTRAL_SCORE: 5.5,
  /** 半幅（10 - 5.5 = 4.5） */
  HALF_SPAN: 4.5,
  /** UCI 2024「目前还不熟，但很想学」正向保护下限 */
  CURIOUS_MIN_AFFINITY: 0.3,
  /** 负向非对称推离衰减系数（不喜欢 A ≠ 狂爱 A 的反面） */
  NEGATIVE_PUSH_SCALE: 0.45,
  /** Prediger 平滑置信阻尼与缩放增益 */
  PREDIGER_DAMPING: 0.65,
  PREDIGER_GAIN: 1.25,
  /** 施恩 8 锚平滑置信阻尼与缩放增益 */
  ANCHOR_DAMPING: 0.65,
  ANCHOR_GAIN: 1.2,
  /** 单源 8 锚最大偏移界限（保证落在 [0.08, 0.92] 美观区间） */
  ANCHOR_DELTA_LIMIT: 0.42,
  /** 写入意向方向的最低评分阈值 */
  PREFERRED_MIN_SCORE: 7,
  /** 勾选「不熟但想学」时写入意向方向的放宽阈值 */
  CURIOUS_PREFERRED_MIN_SCORE: 5,
  /** 最多写入前 3 个高分意向方向 */
  MAX_PREFERRED_DIRECTIONS: 3,
} as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** 计算单个评分的标准化偏好系数与有效引力/推离权重 */
export function evaluateRatingAffinity(
  score: number,
  unfamiliarButCurious: boolean,
): {
  sanitizedScore: number;
  rawAffinity: number;
  protectedAffinity: number;
  effectiveWeight: number;
  curiousProtected: boolean;
} {
  const sanitizedScore = Math.round(clamp(Number.isFinite(score) ? score : 5, 1, 10));
  const rawAffinity = (sanitizedScore - MICRO_LAB_MATH.NEUTRAL_SCORE) / MICRO_LAB_MATH.HALF_SPAN;
  const curiousProtected =
    unfamiliarButCurious && rawAffinity < MICRO_LAB_MATH.CURIOUS_MIN_AFFINITY;
  const protectedAffinity = curiousProtected ? MICRO_LAB_MATH.CURIOUS_MIN_AFFINITY : rawAffinity;
  const effectiveWeight =
    protectedAffinity >= 0
      ? protectedAffinity
      : protectedAffinity * MICRO_LAB_MATH.NEGATIVE_PUSH_SCALE;

  return {
    sanitizedScore,
    rawAffinity: roundTo(rawAffinity, 4),
    protectedAffinity: roundTo(protectedAffinity, 4),
    effectiveWeight: roundTo(effectiveWeight, 4),
    curiousProtected,
  };
}

function isPreferredRating(score: number, unfamiliarButCurious: boolean): boolean {
  if (score >= MICRO_LAB_MATH.PREFERRED_MIN_SCORE) return true;
  return unfamiliarButCurious && score >= MICRO_LAB_MATH.CURIOUS_PREFERRED_MIN_SCORE;
}

/**
 * 核心反推纯函数：将用户对若干代表性工位的 1~10 分评分反推为完整的 Prediger + 8 锚 + 意向方向画像。
 */
export function inferProfileFromLabRatings(
  ratings: Readonly<Record<string, MicroLabRating>> | readonly MicroLabRating[],
): MicroLabInferenceResult {
  const list = Array.isArray(ratings) ? ratings : Object.values(ratings);
  const validEntries = list
    .map((item) => {
      const spec = DIRECTION_MODEL_BY_ID.get(item.directionId);
      if (!spec) return null;
      const evalRes = evaluateRatingAffinity(item.score, item.unfamiliarButCurious);
      return { item, spec, evalRes };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  if (validEntries.length === 0) {
    const zeroDeltas = Object.fromEntries(
      SCHEIN_ANCHOR_KEYS.map((key) => [key, 0]),
    ) as Record<ScheinAnchorKey, number>;
    const neutralAnchors = Object.fromEntries(
      SCHEIN_ANCHOR_KEYS.map((key) => [key, 0.5]),
    ) as ScheinAnchorVector;
    return {
      ratedCount: 0,
      prediger: { x: 0, y: 0 },
      anchorDeltas: zeroDeltas,
      anchors: neutralAnchors,
      preferredDirections: [],
    };
  }

  let weightAbsSum = 0;
  let weightedX = 0;
  let weightedY = 0;
  const weightedAnchorDelta: Record<ScheinAnchorKey, number> = {
    TF: 0,
    CH: 0,
    EC: 0,
    SE: 0,
    SV: 0,
    AU: 0,
    LS: 0,
    GM: 0,
  };

  const preferredRaw = new Map<string, number>();

  for (const { item, spec, evalRes } of validEntries) {
    const g = evalRes.effectiveWeight;
    weightAbsSum += Math.abs(g);
    weightedX += g * spec.prediger.x;
    weightedY += g * spec.prediger.y;

    for (const key of SCHEIN_ANCHOR_KEYS) {
      weightedAnchorDelta[key] += g * (spec.anchors[key] - 0.5);
    }

    if (isPreferredRating(evalRes.sanitizedScore, item.unfamiliarButCurious)) {
      const rawPref = Math.max(evalRes.protectedAffinity, 0.25);
      preferredRaw.set(spec.id, (preferredRaw.get(spec.id) ?? 0) + rawPref);
    }
  }

  const predigerDenom = weightAbsSum + MICRO_LAB_MATH.PREDIGER_DAMPING;
  const prediger: PredigerCoord = {
    x: roundTo(clamp((weightedX / predigerDenom) * MICRO_LAB_MATH.PREDIGER_GAIN, -1, 1), 3),
    y: roundTo(clamp((weightedY / predigerDenom) * MICRO_LAB_MATH.PREDIGER_GAIN, -1, 1), 3),
  };

  const anchorDenom = weightAbsSum + MICRO_LAB_MATH.ANCHOR_DAMPING;
  const anchorDeltas = Object.fromEntries(
    SCHEIN_ANCHOR_KEYS.map((key) => {
      const rawDelta = (weightedAnchorDelta[key] / anchorDenom) * MICRO_LAB_MATH.ANCHOR_GAIN;
      return [
        key,
        roundTo(clamp(rawDelta, -MICRO_LAB_MATH.ANCHOR_DELTA_LIMIT, MICRO_LAB_MATH.ANCHOR_DELTA_LIMIT), 4),
      ];
    }),
  ) as Record<ScheinAnchorKey, number>;

  const anchors = Object.fromEntries(
    SCHEIN_ANCHOR_KEYS.map((key) => [key, roundTo(clamp(0.5 + anchorDeltas[key], 0.08, 0.92), 3)]),
  ) as ScheinAnchorVector;

  const topPreferred = [...preferredRaw.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MICRO_LAB_MATH.MAX_PREFERRED_DIRECTIONS);

  const preferredSum = topPreferred.reduce((sum, [, val]) => sum + val, 0);
  const preferredDirections: DirectionPreference[] =
    preferredSum > 0
      ? topPreferred.map(([directionId, val]) => ({
          directionId,
          weight: roundTo(val / preferredSum, 4),
        }))
      : [];

  return {
    ratedCount: validEntries.length,
    prediger,
    anchorDeltas,
    anchors,
    preferredDirections,
  };
}

/**
 * 适配器 3：将「计院微实验室」全部工位评分转为多源聚合器标准贡献（`sourceId = "direction-lab"`, `mergeMode = "blend"`）。
 * 若尚无任何评分，返回 `null`（触发清除来源）。
 */
export function labRatingsToSourceContribution(
  ratings: Readonly<Record<string, MicroLabRating>>,
  now: IsoDateTime = new Date().toISOString(),
): ProfileSourceContribution | null {
  const inferred = inferProfileFromLabRatings(ratings);
  if (inferred.ratedCount === 0) return null;

  return {
    sourceId: MICRO_LAB_SOURCE_ID,
    label: `计院微实验室（已评 ${inferred.ratedCount}/8）`,
    mergeMode: "blend",
    predigerDelta: { x: inferred.prediger.x, y: inferred.prediger.y },
    anchorDeltas: { ...inferred.anchorDeltas },
    ...(inferred.preferredDirections.length > 0
      ? { preferredDirections: inferred.preferredDirections }
      : {}),
    updatedAt: now,
  };
}

/**
 * 计算单个工位评分对「计院微实验室」画像的边际影响（用于工位白盒结算卡）。
 */
export function computeStationMarginalImpact(
  ratings: Readonly<Record<string, MicroLabRating>>,
  stationId: string,
): MicroLabStationImpact | null {
  const target = ratings[stationId];
  if (!target) return null;

  const evalRes = evaluateRatingAffinity(target.score, target.unfamiliarButCurious);
  const withTarget = inferProfileFromLabRatings(ratings);

  const withoutRatings: Record<string, MicroLabRating> = {};
  for (const [id, item] of Object.entries(ratings)) {
    if (id !== stationId) withoutRatings[id] = item;
  }
  const withoutTarget = inferProfileFromLabRatings(withoutRatings);

  const marginalPrediger: PredigerCoord = {
    x: roundTo(withTarget.prediger.x - withoutTarget.prediger.x, 3),
    y: roundTo(withTarget.prediger.y - withoutTarget.prediger.y, 3),
  };

  const topAnchorDeltas = SCHEIN_ANCHOR_KEYS.map((key) => ({
    key,
    delta: roundTo(withTarget.anchorDeltas[key] - withoutTarget.anchorDeltas[key], 3),
  }))
    .filter((entry) => Math.abs(entry.delta) >= 0.005)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.key.localeCompare(b.key))
    .slice(0, 3);

  const addedToPreferred = withTarget.preferredDirections.some(
    (pref) => pref.directionId === target.directionId,
  );

  return {
    stationId: target.stationId,
    directionId: target.directionId,
    score: evalRes.sanitizedScore,
    unfamiliarButCurious: target.unfamiliarButCurious,
    rawAffinity: evalRes.rawAffinity,
    effectiveWeight: evalRes.effectiveWeight,
    curiousProtected: evalRes.curiousProtected,
    marginalPrediger,
    topAnchorDeltas,
    addedToPreferred,
  };
}

/**
 * 纯规则双源交叉验证 / 认知反差洞察：对比「王权抉择卡」与「计院微实验室」结果。
 */
export function buildCrossModalInsight(record: StudentProfileRecord): CrossModalInsight | null {
  const reigns = record.sources["reigns-cards"];
  const lab = record.sources[MICRO_LAB_SOURCE_ID];
  if (!reigns || !lab) return null;

  const reignsCoord: PredigerCoord = {
    x: reigns.predigerDelta?.x ?? 0,
    y: reigns.predigerDelta?.y ?? 0,
  };
  const labCoord: PredigerCoord = {
    x: lab.predigerDelta?.x ?? 0,
    y: lab.predigerDelta?.y ?? 0,
  };

  const reignsQuad = resolvePredigerQuadrant(reignsCoord);
  const labQuad = resolvePredigerQuadrant(labCoord);
  const reignsQuadName = PREDIGER_QUADRANT_META[reignsQuad].name;
  const labQuadName = PREDIGER_QUADRANT_META[labQuad].name;

  if (reignsQuad === labQuad) {
    return {
      kind: "aligned",
      headline: "双源交叉验证一致",
      detail: `你在「王权抉择卡」与「计院微实验室」中均落在【${reignsQuadName}】，价值观取舍与真实工作体感高度吻合，当前推荐置信度更高。`,
    };
  }

  const ratingsList = Object.values(record.microLabRatings ?? {});
  const topRated = [...ratingsList].sort((a, b) => b.score - a.score)[0];
  const topStation = topRated ? MICRO_LAB_STATION_BY_ID.get(topRated.stationId) : null;
  const topDirName = topRated
    ? (DIRECTION_MODEL_BY_ID.get(topRated.directionId)?.name ?? topRated.directionId)
    : labQuadName;

  if (topRated && topRated.score >= 7) {
    return {
      kind: "contrast",
      headline: "发现有趣的跨源认知反差",
      detail: `王权抉择卡中你偏向【${reignsQuadName}】，但在微实验室里给【${topDirName}${topStation ? ` · ${topStation.title}` : ""}】打出了 ${topRated.score}/10 高分——建议拖动上方 STEP 02 来源权重滑块，对比不同配比下全院星图的新导师组合。`,
    };
  }

  return {
    kind: "contrast",
    headline: "双源视角略有差异",
    detail: `王权抉择卡指向【${reignsQuadName}】，而微实验室评分偏向【${labQuadName}】；你可以在 STEP 02 自由调整两者权重配比，观察全院科研星图与契合导师的实时变化。`,
  };
}
