/**
 * 多源用户画像聚合器（纯函数，零 DOM 依赖，可脱离浏览器单测）。
 *
 * 解决三个核心扩展问题：
 * 1. **多小游戏并行扩展**：每个小游戏/交互模块按唯一 `sourceId` 独立记账（如 "reigns-cards"、
 *    "gpu-balloon"、"ai-intent"），重玩或重置单个模块互不污染；
 * 2. **用户手动微调数值**：`manualOverrides` 覆盖层具有最高优先级，支持逐项微调与单项/一键恢复；
 * 3. **算法透明展示**：`synthesizeStudentProfile()` 同时吐出「自动测算基准值」「用户覆写标记」
 *    「最终生效输入」与「来源贡献拆解」，前端可直接可视化。
 */
import type { IsoDateTime } from "../../contracts/common.ts";
import type {
  BlendSourceRatio,
  DirectionPreference,
  IntentParseResult,
  ManualProfileOverrides,
  MicroLabRating,
  PredigerCoord,
  ProfileSourceContribution,
  ScheinAnchorKey,
  ScheinAnchorVector,
  StudentGrade,
  StudentMatchInput,
  StudentProfileRecord,
  SynthesizedProfileSnapshot,
} from "../../contracts/matching-model.ts";
import { DIRECTION_MODEL_BY_ID, SCHEIN_ANCHOR_KEYS } from "./model-config.ts";
import type { DeckReduction } from "./reigns-deck.ts";

export const PROFILE_SCHEMA_VERSION = "1.1.0";

/** 主评估来源的默认相对权重（仅当多个 blend 来源共存时生效；单来源自动归一化为 100%） */
export const DEFAULT_BLEND_SOURCE_WEIGHTS: Readonly<Record<string, number>> = {
  "reigns-cards": 0.7,
  "direction-lab": 0.3,
};

/** 默认基准点：与 `card-deck.ts` 保持完全同源（Prediger 原点、8 锚均 0.5） */
export const DEFAULT_PREDIGER: Readonly<PredigerCoord> = { x: 0, y: 0 };

export function createDefaultAnchors(): ScheinAnchorVector {
  return { TF: 0.5, CH: 0.5, EC: 0.5, SE: 0.5, SV: 0.5, AU: 0.5, LS: 0.5, GM: 0.5 };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function sanitizeDirectionPreferences(
  list: readonly DirectionPreference[] | undefined,
): DirectionPreference[] {
  if (!list || list.length === 0) return [];
  const merged = new Map<string, number>();
  for (const item of list) {
    if (
      typeof item.directionId === "string" &&
      DIRECTION_MODEL_BY_ID.has(item.directionId) &&
      typeof item.weight === "number" &&
      Number.isFinite(item.weight) &&
      item.weight > 0
    ) {
      merged.set(item.directionId, (merged.get(item.directionId) ?? 0) + item.weight);
    }
  }
  return [...merged.entries()].map(([directionId, weight]) => ({
    directionId,
    weight: roundTo(weight, 4),
  }));
}

/** 创建指定账号的空个人画像档案 */
export function createEmptyProfileRecord(
  accountId: string,
  now: IsoDateTime = new Date().toISOString(),
): StudentProfileRecord {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    accountId,
    sources: {},
    manualOverrides: null,
    updatedAt: now,
  };
}

/** 写入或更新单个小游戏/交互模块的独立贡献（按 sourceId 隔离，不影响其他来源） */
export function upsertSourceContribution(
  record: StudentProfileRecord,
  contribution: ProfileSourceContribution,
): StudentProfileRecord {
  const sourceId = contribution.sourceId.trim();
  if (!sourceId) return record;

  const weight =
    typeof contribution.weight === "number" &&
    Number.isFinite(contribution.weight) &&
    contribution.weight > 0
      ? contribution.weight
      : 1;

  const predigerDelta: Partial<PredigerCoord> | undefined = contribution.predigerDelta
    ? {
        ...(typeof contribution.predigerDelta.x === "number" &&
        Number.isFinite(contribution.predigerDelta.x)
          ? { x: roundTo(contribution.predigerDelta.x, 4) }
          : {}),
        ...(typeof contribution.predigerDelta.y === "number" &&
        Number.isFinite(contribution.predigerDelta.y)
          ? { y: roundTo(contribution.predigerDelta.y, 4) }
          : {}),
      }
    : undefined;

  const anchorDeltas: Partial<Record<ScheinAnchorKey, number>> | undefined =
    contribution.anchorDeltas
      ? (Object.fromEntries(
          SCHEIN_ANCHOR_KEYS.flatMap((key) => {
            const val = contribution.anchorDeltas?.[key];
            return typeof val === "number" && Number.isFinite(val)
              ? [[key, roundTo(val, 4)]]
              : [];
          }),
        ) as Partial<Record<ScheinAnchorKey, number>>)
      : undefined;

  const preferredDirections = sanitizeDirectionPreferences(contribution.preferredDirections);

  const sanitized: ProfileSourceContribution = {
    sourceId,
    label: contribution.label.trim() || sourceId,
    ...(predigerDelta && Object.keys(predigerDelta).length > 0 ? { predigerDelta } : {}),
    ...(anchorDeltas && Object.keys(anchorDeltas).length > 0 ? { anchorDeltas } : {}),
    ...(preferredDirections.length > 0 ? { preferredDirections } : {}),
    ...(weight !== 1 ? { weight } : {}),
    ...(contribution.mergeMode ? { mergeMode: contribution.mergeMode } : {}),
    updatedAt: contribution.updatedAt,
  };

  return {
    ...record,
    sources: {
      ...record.sources,
      [sourceId]: sanitized,
    },
    updatedAt: contribution.updatedAt,
  };
}

/** 移除单个小游戏/交互模块的贡献记录（支持单独重置某个小游戏） */
export function removeSourceContribution(
  record: StudentProfileRecord,
  sourceId: string,
  now: IsoDateTime = new Date().toISOString(),
): StudentProfileRecord {
  const hasSource = sourceId in record.sources;
  const shouldClearLabRatings =
    sourceId === "direction-lab" &&
    Boolean(record.microLabRatings && Object.keys(record.microLabRatings).length > 0);
  if (!hasSource && !shouldClearLabRatings) return record;

  const nextSources = { ...record.sources };
  delete nextSources[sourceId];

  const next: StudentProfileRecord = {
    ...record,
    sources: nextSources,
    updatedAt: now,
  };
  if (shouldClearLabRatings) {
    delete next.microLabRatings;
  }
  return next;
}

/** 更新用户自定义的主评估来源相对权重（每项安全钳位至 [0, 10]） */
export function setSourceWeights(
  record: StudentProfileRecord,
  patch: Record<string, number>,
  now: IsoDateTime = new Date().toISOString(),
): StudentProfileRecord {
  const nextWeights: Record<string, number> = { ...(record.sourceWeights ?? {}) };
  for (const [sourceId, raw] of Object.entries(patch)) {
    const key = sourceId.trim();
    if (!key || typeof raw !== "number" || !Number.isFinite(raw)) continue;
    nextWeights[key] = roundTo(clamp(raw, 0, 10), 4);
  }
  return {
    ...record,
    sourceWeights: nextWeights,
    updatedAt: now,
  };
}

/** 清空用户自定义的来源权重，恢复默认配比（王权 70% : 微实验室 30%） */
export function resetSourceWeights(
  record: StudentProfileRecord,
  now: IsoDateTime = new Date().toISOString(),
): StudentProfileRecord {
  if (!record.sourceWeights) return record;
  const next = { ...record, updatedAt: now };
  delete next.sourceWeights;
  return next;
}

/** 原子写入「计院微实验室」评分记录及其同步聚合后的来源贡献 */
export function setMicroLabState(
  record: StudentProfileRecord,
  ratings: Record<string, MicroLabRating>,
  contribution: ProfileSourceContribution | null,
  now: IsoDateTime = new Date().toISOString(),
): StudentProfileRecord {
  const hasRatings = Object.keys(ratings).length > 0;
  let next: StudentProfileRecord = contribution
    ? upsertSourceContribution(record, contribution)
    : removeSourceContribution(record, "direction-lab", now);

  if (hasRatings) {
    next = {
      ...next,
      microLabRatings: { ...ratings },
      updatedAt: now,
    };
  } else {
    next = { ...next, updatedAt: now };
    delete next.microLabRatings;
  }
  return next;
}

/** 用户手动微调补丁（仅需传本次拖动/修改的字段，其余保持不变） */
export interface ManualOverridePatch {
  prediger?: Partial<PredigerCoord>;
  anchors?: Partial<Record<ScheinAnchorKey, number>>;
  preferredDirections?: DirectionPreference[];
}

/** 增量写入用户手动微调覆盖值（自动钳位至合法数学区间） */
export function setManualOverrides(
  record: StudentProfileRecord,
  patch: ManualOverridePatch,
  now: IsoDateTime = new Date().toISOString(),
): StudentProfileRecord {
  const prev = record.manualOverrides;

  const nextPrediger: Partial<PredigerCoord> = { ...(prev?.prediger ?? {}) };
  if (patch.prediger) {
    if (typeof patch.prediger.x === "number" && Number.isFinite(patch.prediger.x)) {
      nextPrediger.x = roundTo(clamp(patch.prediger.x, -1, 1), 3);
    }
    if (typeof patch.prediger.y === "number" && Number.isFinite(patch.prediger.y)) {
      nextPrediger.y = roundTo(clamp(patch.prediger.y, -1, 1), 3);
    }
  }

  const nextAnchors: Partial<Record<ScheinAnchorKey, number>> = { ...(prev?.anchors ?? {}) };
  if (patch.anchors) {
    for (const key of SCHEIN_ANCHOR_KEYS) {
      const val = patch.anchors[key];
      if (typeof val === "number" && Number.isFinite(val)) {
        nextAnchors[key] = roundTo(clamp(val, 0, 1), 3);
      }
    }
  }

  const nextDirections =
    patch.preferredDirections !== undefined
      ? sanitizeDirectionPreferences(patch.preferredDirections)
      : prev?.preferredDirections;

  const hasPrediger = Object.keys(nextPrediger).length > 0;
  const hasAnchors = Object.keys(nextAnchors).length > 0;
  const hasDirections = nextDirections !== undefined;

  const manualOverrides: ManualProfileOverrides | null =
    hasPrediger || hasAnchors || hasDirections
      ? {
          ...(hasPrediger ? { prediger: nextPrediger } : {}),
          ...(hasAnchors ? { anchors: nextAnchors } : {}),
          ...(hasDirections ? { preferredDirections: nextDirections } : {}),
          updatedAt: now,
        }
      : null;

  return {
    ...record,
    manualOverrides,
    updatedAt: now,
  };
}

export type ManualOverrideFieldTarget =
  | { kind: "prediger" }
  | { kind: "predigerX" }
  | { kind: "predigerY" }
  | { kind: "preferredDirections" }
  | { kind: "anchor"; key: ScheinAnchorKey };

/** 单独撤销某一项手动微调，使其立刻恢复为各小游戏自动测算值 */
export function clearManualOverrideField(
  record: StudentProfileRecord,
  target: ManualOverrideFieldTarget,
  now: IsoDateTime = new Date().toISOString(),
): StudentProfileRecord {
  const prev = record.manualOverrides;
  if (!prev) return record;

  const nextPrediger: Partial<PredigerCoord> = { ...(prev.prediger ?? {}) };
  const nextAnchors: Partial<Record<ScheinAnchorKey, number>> = { ...(prev.anchors ?? {}) };
  let nextDirections = prev.preferredDirections;

  if (target.kind === "prediger") {
    delete nextPrediger.x;
    delete nextPrediger.y;
  } else if (target.kind === "predigerX") {
    delete nextPrediger.x;
  } else if (target.kind === "predigerY") {
    delete nextPrediger.y;
  } else if (target.kind === "preferredDirections") {
    nextDirections = undefined;
  } else if (target.kind === "anchor") {
    delete nextAnchors[target.key];
  }

  const hasPrediger = Object.keys(nextPrediger).length > 0;
  const hasAnchors = Object.keys(nextAnchors).length > 0;
  const hasDirections = nextDirections !== undefined;

  return {
    ...record,
    manualOverrides:
      hasPrediger || hasAnchors || hasDirections
        ? {
            ...(hasPrediger ? { prediger: nextPrediger } : {}),
            ...(hasAnchors ? { anchors: nextAnchors } : {}),
            ...(hasDirections ? { preferredDirections: nextDirections } : {}),
            updatedAt: now,
          }
        : null,
    updatedAt: now,
  };
}

/** 一键清空全部手动微调，完全恢复为小游戏/交互模块的自动测算值 */
export function clearAllManualOverrides(
  record: StudentProfileRecord,
  now: IsoDateTime = new Date().toISOString(),
): StudentProfileRecord {
  if (!record.manualOverrides) return record;
  return {
    ...record,
    manualOverrides: null,
    updatedAt: now,
  };
}

/** 设置或清空学生年级（大三 / 大四） */
export function setStudentGrade(
  record: StudentProfileRecord,
  studentGrade: StudentGrade | undefined,
  now: IsoDateTime = new Date().toISOString(),
): StudentProfileRecord {
  const next = { ...record, updatedAt: now };
  if (studentGrade) {
    next.studentGrade = studentGrade;
  } else {
    delete next.studentGrade;
  }
  return next;
}

/**
 * 核心聚合函数：把多源小游戏贡献 + 用户权重配比 + 用户手动微调实时合成为透明快照与标准 `StudentMatchInput`。
 *
 * 双层融合架构（向后兼容旧版纯 additive 测试）：
 * 1. 主评估来源层（`mergeMode === "blend"`，如 `reigns-cards` 与 `direction-lab`）：
 *    按用户自定义相对权重做归一化加权平均（Convex Blend），绝不溢出饱和；单来源时权重自动为 100%；
 * 2. 增量补充层（`mergeMode === "additive"` 或未显式标记的轻量来源，如 `ai-intent`）：
 *    在主融合基准上做有界叠加并钳位；
 * 3. 手动覆写层（`manualOverrides`）：最高优先级。
 */
export function synthesizeStudentProfile(
  record: StudentProfileRecord,
): SynthesizedProfileSnapshot {
  let x = DEFAULT_PREDIGER.x;
  let y = DEFAULT_PREDIGER.y;
  const anchorAcc = createDefaultAnchors();
  const dirWeights = new Map<string, number>();

  const activeSources = Object.values(record.sources).sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.sourceId.localeCompare(b.sourceId),
  );

  const hasExplicitBlend = activeSources.some(
    (src) => src.mergeMode === "blend" || src.sourceId === "direction-lab",
  );

  const blendPool: ProfileSourceContribution[] = [];
  const additivePool: ProfileSourceContribution[] = [];

  for (const source of activeSources) {
    const isBlend =
      source.mergeMode === "blend" ||
      source.sourceId === "direction-lab" ||
      (hasExplicitBlend && source.sourceId === "reigns-cards" && source.mergeMode !== "additive");
    if (isBlend) {
      blendPool.push(source);
    } else {
      additivePool.push(source);
    }
  }

  // 第一层：主评估来源归一化混合（Convex Blending）
  const blendSources: BlendSourceRatio[] = [];
  if (blendPool.length > 0) {
    const rawEntries = blendPool.map((src) => {
      const userW = record.sourceWeights?.[src.sourceId];
      const rawWeight =
        typeof userW === "number" && Number.isFinite(userW) && userW >= 0
          ? userW
          : (DEFAULT_BLEND_SOURCE_WEIGHTS[src.sourceId] ?? src.weight ?? 1);
      return { src, rawWeight };
    });

    const totalRaw = rawEntries.reduce((sum, item) => sum + item.rawWeight, 0);

    for (const { src, rawWeight } of rawEntries) {
      const ratio = totalRaw > 0 ? rawWeight / totalRaw : 1 / rawEntries.length;
      blendSources.push({
        sourceId: src.sourceId,
        label: src.label,
        rawWeight: roundTo(rawWeight, 4),
        normalizedRatio: roundTo(ratio, 4),
      });

      if (src.predigerDelta?.x !== undefined) x += src.predigerDelta.x * ratio;
      if (src.predigerDelta?.y !== undefined) y += src.predigerDelta.y * ratio;

      if (src.anchorDeltas) {
        for (const key of SCHEIN_ANCHOR_KEYS) {
          const delta = src.anchorDeltas[key];
          if (delta !== undefined) {
            anchorAcc[key] += delta * ratio;
          }
        }
      }

      if (src.preferredDirections) {
        for (const pref of src.preferredDirections) {
          if (DIRECTION_MODEL_BY_ID.has(pref.directionId) && pref.weight > 0) {
            dirWeights.set(
              pref.directionId,
              (dirWeights.get(pref.directionId) ?? 0) + pref.weight * ratio,
            );
          }
        }
      }
    }
  }

  // 第二层：增量补充来源直接叠加
  for (const source of additivePool) {
    const w = source.weight ?? 1;
    if (source.predigerDelta?.x !== undefined) x += source.predigerDelta.x * w;
    if (source.predigerDelta?.y !== undefined) y += source.predigerDelta.y * w;

    if (source.anchorDeltas) {
      for (const key of SCHEIN_ANCHOR_KEYS) {
        const delta = source.anchorDeltas[key];
        if (delta !== undefined) {
          anchorAcc[key] += delta * w;
        }
      }
    }

    if (source.preferredDirections) {
      for (const pref of source.preferredDirections) {
        if (DIRECTION_MODEL_BY_ID.has(pref.directionId) && pref.weight > 0) {
          dirWeights.set(
            pref.directionId,
            (dirWeights.get(pref.directionId) ?? 0) + pref.weight * w,
          );
        }
      }
    }
  }

  const computedPrediger: PredigerCoord = {
    x: roundTo(clamp(x, -1, 1), 3),
    y: roundTo(clamp(y, -1, 1), 3),
  };

  const computedAnchors = Object.fromEntries(
    SCHEIN_ANCHOR_KEYS.map((key) => [key, roundTo(clamp(anchorAcc[key], 0, 1), 3)]),
  ) as ScheinAnchorVector;

  const computedDirections: DirectionPreference[] = [...dirWeights.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([directionId, weight]) => ({ directionId, weight: roundTo(weight, 4) }));

  // 叠加用户手动覆写层（最高优先级）
  const manual = record.manualOverrides;
  const predigerXOverridden = manual?.prediger?.x !== undefined;
  const predigerYOverridden = manual?.prediger?.y !== undefined;
  const overriddenAnchors: ScheinAnchorKey[] = [];

  const effectivePrediger: PredigerCoord = {
    x: predigerXOverridden ? roundTo(clamp(manual.prediger!.x!, -1, 1), 3) : computedPrediger.x,
    y: predigerYOverridden ? roundTo(clamp(manual.prediger!.y!, -1, 1), 3) : computedPrediger.y,
  };

  const effectiveAnchors = Object.fromEntries(
    SCHEIN_ANCHOR_KEYS.map((key) => {
      const overrideVal = manual?.anchors?.[key];
      if (overrideVal !== undefined) {
        overriddenAnchors.push(key);
        return [key, roundTo(clamp(overrideVal, 0, 1), 3)];
      }
      return [key, computedAnchors[key]];
    }),
  ) as ScheinAnchorVector;

  const directionsOverridden = manual?.preferredDirections !== undefined;
  const effectiveDirections = directionsOverridden
    ? sanitizeDirectionPreferences(manual.preferredDirections)
    : computedDirections;

  const effectiveInput: StudentMatchInput = {
    prediger: effectivePrediger,
    anchors: effectiveAnchors,
    ...(record.studentGrade ? { studentGrade: record.studentGrade } : {}),
    ...(effectiveDirections.length > 0 ? { preferredDirections: effectiveDirections } : {}),
  };

  return {
    computed: {
      prediger: computedPrediger,
      anchors: computedAnchors,
      preferredDirections: computedDirections,
    },
    effectiveInput,
    overriddenFields: {
      predigerX: predigerXOverridden,
      predigerY: predigerYOverridden,
      anchors: overriddenAnchors,
      preferredDirections: directionsOverridden,
    },
    activeSources,
    blendSources,
  };
}

// ============================================================================
// 现成来源适配器（直接桥接新版 13 张《王权》卡牌会话与 DeepSeek 自由意图解析）
// ============================================================================

/**
 * 适配器 1：将《王权》卡牌归约结果（`resolveReignsSession().reduction`）转为标准来源贡献
 * （sourceId = "reigns-cards"）。仅启用该单一来源时，合成结果与 `reduction.input` 精确等价。
 */
export function reignsReductionToSourceContribution(
  reduction: DeckReduction,
  now: IsoDateTime = new Date().toISOString(),
): ProfileSourceContribution {
  const { prediger, anchors, preferredDirections } = reduction.input;

  const anchorDeltas = Object.fromEntries(
    SCHEIN_ANCHOR_KEYS.map((key) => [key, roundTo(anchors[key] - 0.5, 4)]),
  ) as Partial<Record<ScheinAnchorKey, number>>;

  return {
    sourceId: "reigns-cards",
    label: "王权抉择卡",
    mergeMode: "blend",
    predigerDelta: { x: roundTo(prediger.x, 4), y: roundTo(prediger.y, 4) },
    anchorDeltas,
    ...(preferredDirections && preferredDirections.length > 0
      ? { preferredDirections: [...preferredDirections] }
      : {}),
    updatedAt: now,
  };
}

/**
 * 适配器 2：将 DeepSeek / 规则版自由意图解析结果转为标准来源贡献（sourceId = "ai-intent"）。
 */
export function intentResultToSourceContribution(
  intent: IntentParseResult,
  now: IsoDateTime = new Date().toISOString(),
): ProfileSourceContribution {
  return {
    sourceId: "ai-intent",
    label: intent.source === "ai" ? "AI 自由想法解析" : "自由想法关键词解析",
    mergeMode: "additive",
    predigerDelta: { x: intent.predigerShift.dx, y: intent.predigerShift.dy },
    anchorDeltas: { ...intent.anchorBoost },
    preferredDirections: [...intent.preferredDirections],
    updatedAt: now,
  };
}
