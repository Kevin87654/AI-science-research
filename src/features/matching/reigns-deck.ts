/**
 * 《王权》式毕设抉择卡的数据层：卡牌定义、滑动记录 → 匹配模型输入的纯函数归约。
 *
 * 对齐《王权抉择卡玩法设计方案（初版）》§5：
 *  · 一局 = 一串 `SwipeRecord`（哪张卡、往哪边滑、动态卡当时选中的方向）；
 *  · 归约是纯函数：同一条记录序列永远得到同一个 `StudentMatchInput`；
 *  · 顺手产出 `trajectory`（坐标轨迹）与 `meters`（顶部 4 状态条），供结算页/实时 UI 用；
 *  · 天然支持「撤回上一张」——把记录数组截短再归约即可，不需要清理任何副作用。
 *
 * 本文件只负责数据与计算，不碰 React；卡组内容（C0–C12 的文案与数值）在后续步骤接入。
 */
import type {
  PredigerCoord,
  ScheinAnchorKey,
  ScheinAnchorVector,
  StudentGrade,
  StudentMatchInput,
} from "../../contracts/matching-model.ts";

export type SwipeSide = "left" | "right";

/** 顶部 4 个状态条（底层 10 维的聚合投影，不是模型原始输入）。 */
export type MeterKey = "hardcore" | "explore" | "craft" | "steady";

export interface CardEffect {
  /** Prediger 坐标增量；正 x = 偏人/应用，正 y = 偏前沿/观念。 */
  predigerDelta?: Partial<PredigerCoord>;
  /** 施恩 8 锚增量；两难卡靠「一升一降」拉开余弦区分度。 */
  anchorDelta?: Partial<Record<ScheinAnchorKey, number>>;
  /** 序幕卡用：设置学生年级。 */
  setGrade?: StudentGrade;
  /** 终局 PK 卡用：把选中的方向写入意向列表。 */
  addDirection?: { directionId: string; weight: number };
}

export interface DeckOption {
  /** 拖动卡片时浮现的印章短句（≤10 字）。 */
  label: string;
  /** 选项补充说明（≤24 字）。 */
  detail: string;
  effect: CardEffect;
  /** 仅用于顶部状态条的影响预告亮点，不参与真实计算。 */
  previewMeters: ReadonlyArray<MeterKey>;
}

export interface DeckCard {
  id: string;
  act: "intro" | "scene" | "dilemma" | "final_pk";
  title: string;
  prompt: string;
  illustrationKey?: string;
  left: DeckOption;
  right: DeckOption;
}

export interface SwipeRecord {
  cardId: string;
  side: SwipeSide;
  /** 动态卡（方向 PK）记录当时选中的方向，保证撤回/重放确定性。 */
  resolvedDirectionId?: string;
}

export interface MeterMeta {
  key: MeterKey;
  label: string;
  /** 状态条的视觉隐喻，供 UI 选图标。 */
  icon: "chip" | "spark" | "wand" | "shield";
}

export const METER_META: Record<MeterKey, MeterMeta> = {
  hardcore: { key: "hardcore", label: "硬核度", icon: "chip" },
  explore: { key: "explore", label: "探索欲", icon: "spark" },
  craft: { key: "craft", label: "造物感", icon: "wand" },
  steady: { key: "steady", label: "稳妥值", icon: "shield" },
};

/**
 * 4 状态条的投影权重（每行合计 1）。
 *
 * 方案书只给了「哪些维度聚合到哪条」，没有给具体系数；这里先落一版可解释的初值，
 * 等 C0–C12 数值落定后，用 6 类虚拟学生画像做仿真校准（方案 §7 的下一步）。
 */
export const METER_WEIGHTS = {
  hardcore: { TF: 0.6, things: 0.4 },
  explore: { CH: 0.45, AU: 0.2, ideas: 0.35 },
  craft: { EC: 0.45, SV: 0.2, people: 0.35 },
  steady: { SE: 0.4, LS: 0.25, GM: 0.1, data: 0.25 },
} as const;

/** 方案 §4 的锚点安全区间：保证雷达图不塌陷，也避免余弦相似度全挤在两端。 */
export const ANCHOR_MIN = 0.12;
export const ANCHOR_MAX = 0.96;

const ZERO_COORD: PredigerCoord = { x: 0, y: 0 };
const NEUTRAL_ANCHORS: ScheinAnchorVector = {
  TF: 0.5, CH: 0.5, EC: 0.5, SE: 0.5, SV: 0.5, AU: 0.5, LS: 0.5, GM: 0.5,
};

export interface DeckReduction {
  input: StudentMatchInput;
  /** 从原点开始、每一步之后的坐标快照（长度 = 记录数 + 1）。 */
  trajectory: readonly PredigerCoord[];
  /** 当前顶部 4 状态条百分比（0–100 整数）。 */
  meters: Record<MeterKey, number>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** 顶部 4 状态条：把 10 维图像聚合投影成 0–100 的展示值（只读，不参与匹配计算）。 */
export function projectMeters(prediger: PredigerCoord, anchors: ScheinAnchorVector): Record<MeterKey, number> {
  const things = (1 - prediger.x) / 2;
  const people = (prediger.x + 1) / 2;
  const ideas = (prediger.y + 1) / 2;
  const data = (1 - prediger.y) / 2;

  const hardcore = METER_WEIGHTS.hardcore.TF * anchors.TF + METER_WEIGHTS.hardcore.things * things;
  const explore = METER_WEIGHTS.explore.CH * anchors.CH +
    METER_WEIGHTS.explore.AU * anchors.AU +
    METER_WEIGHTS.explore.ideas * ideas;
  const craft = METER_WEIGHTS.craft.EC * anchors.EC +
    METER_WEIGHTS.craft.SV * anchors.SV +
    METER_WEIGHTS.craft.people * people;
  const steady = METER_WEIGHTS.steady.SE * anchors.SE +
    METER_WEIGHTS.steady.LS * anchors.LS +
    METER_WEIGHTS.steady.GM * anchors.GM +
    METER_WEIGHTS.steady.data * data;

  return {
    hardcore: Math.round(clamp(hardcore, 0, 1) * 100),
    explore: Math.round(clamp(explore, 0, 1) * 100),
    craft: Math.round(clamp(craft, 0, 1) * 100),
    steady: Math.round(clamp(steady, 0, 1) * 100),
  };
}

interface ReductionState {
  prediger: PredigerCoord;
  anchors: ScheinAnchorVector;
  grade?: StudentGrade;
  directions: Map<string, number>;
  trajectory: PredigerCoord[];
}

function applyEffect(state: ReductionState, effect: CardEffect): void {
  if (effect.setGrade) state.grade = effect.setGrade;

  if (effect.predigerDelta) {
    const { x = 0, y = 0 } = effect.predigerDelta;
    state.prediger = {
      x: clamp(state.prediger.x + x, -1, 1),
      y: clamp(state.prediger.y + y, -1, 1),
    };
  }

  if (effect.anchorDelta) {
    for (const [key, delta] of Object.entries(effect.anchorDelta)) {
      const anchor = key as ScheinAnchorKey;
      state.anchors[anchor] = clamp(state.anchors[anchor] + (delta ?? 0), ANCHOR_MIN, ANCHOR_MAX);
    }
  }

  if (effect.addDirection) {
    const { directionId, weight } = effect.addDirection;
    if (weight > 0) {
      state.directions.set(directionId, (state.directions.get(directionId) ?? 0) + weight);
    }
  }

  state.trajectory.push({
    x: roundTo(state.prediger.x),
    y: roundTo(state.prediger.y),
  });
}

export interface MeterPreview {
  /** 应用该选项后，顶部 4 状态条的新值（0–100 整数）。 */
  next: Record<MeterKey, number>;
  /** 相对当前 4 状态条的精确整数差值（正数加点、负数扣减、0 无变化）。 */
  delta: Record<MeterKey, number>;
}

/**
 * 预测对当前状态应用某选项效果后，顶部 4 状态条的新值与精确差值。
 * 与 `reduceSwipesToMatchInput` 共用同一套钳位与投影规则，保证滑动未松手时的预览值与松手后 100% 一致。
 */
export function previewMeterDelta(
  current: Pick<StudentMatchInput, "prediger" | "anchors">,
  effect: CardEffect,
): MeterPreview {
  const before = projectMeters(current.prediger, current.anchors);
  const nextPrediger: PredigerCoord = effect.predigerDelta
    ? {
        x: clamp(current.prediger.x + (effect.predigerDelta.x ?? 0), -1, 1),
        y: clamp(current.prediger.y + (effect.predigerDelta.y ?? 0), -1, 1),
      }
    : { ...current.prediger };

  const nextAnchors: ScheinAnchorVector = { ...current.anchors };
  if (effect.anchorDelta) {
    for (const [key, delta] of Object.entries(effect.anchorDelta)) {
      const anchor = key as ScheinAnchorKey;
      nextAnchors[anchor] = clamp(nextAnchors[anchor] + (delta ?? 0), ANCHOR_MIN, ANCHOR_MAX);
    }
  }

  const next = projectMeters(nextPrediger, nextAnchors);
  return {
    next,
    delta: {
      hardcore: next.hardcore - before.hardcore,
      explore: next.explore - before.explore,
      craft: next.craft - before.craft,
      steady: next.steady - before.steady,
    },
  };
}

/**
 * 把一串滑动记录归约为模型输入 + 轨迹 + 状态条。
 *
 * @param records 按发生顺序排列的滑动记录；撤回 = 截掉最后一条后重新调用
 * @param cards 当前牌组（动态 PK 卡的选项已在出牌时确定）
 */
export function reduceSwipesToMatchInput(
  records: readonly SwipeRecord[],
  cards: readonly DeckCard[],
): DeckReduction {
  const byId = new Map(cards.map((card) => [card.id, card]));

  const state: ReductionState = {
    prediger: { ...ZERO_COORD },
    anchors: { ...NEUTRAL_ANCHORS },
    directions: new Map<string, number>(),
    trajectory: [{ x: ZERO_COORD.x, y: ZERO_COORD.y }],
  };

  for (const record of records) {
    const card = byId.get(record.cardId);
    if (!card) throw new Error(`未知卡牌：${record.cardId}`);
    const option = record.side === "left" ? card.left : record.side === "right" ? card.right : null;
    if (!option) throw new Error(`第 ${record.cardId} 张的滑动方向无效：${String(record.side)}`);
    applyEffect(state, option.effect);
  }

  const input: StudentMatchInput = {
    prediger: { x: roundTo(state.prediger.x), y: roundTo(state.prediger.y) },
    anchors: Object.fromEntries(
      (Object.keys(state.anchors) as ScheinAnchorKey[]).map((key) => [key, roundTo(state.anchors[key])]),
    ) as unknown as ScheinAnchorVector,
  };

  if (state.grade) input.studentGrade = state.grade;
  if (state.directions.size > 0) {
    input.preferredDirections = [...state.directions.entries()].map(([directionId, weight]) => ({
      directionId,
      weight: roundTo(weight),
    }));
  }

  return {
    input,
    trajectory: state.trajectory,
    meters: projectMeters(state.prediger, state.anchors),
  };
}
