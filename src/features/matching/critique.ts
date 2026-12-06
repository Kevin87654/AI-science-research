/**
 * 结算页的「快速挑刺」：对学生画像做一次有界的定向微调，再重跑引擎。
 *
 * 对应策划案 §6 P1：4 个一键胶囊，点完 0ms 重排方向与导师。
 * 只在卡牌结果之上做增量，不改卡牌记录；再次点击同一胶囊可取消，回到原始结果。
 */
import type { ScheinAnchorVector, StudentMatchInput } from "../../contracts/matching-model.ts";

export type CritiqueKey = "internship" | "product" | "frontier" | "inspiration";

export interface CritiqueSpec {
  key: CritiqueKey;
  label: string;
  hint: string;
}

export const CRITIQUES: readonly CritiqueSpec[] = [
  { key: "internship", label: "太硬核了，想兼顾实习", hint: "降低技术深度与投入要求" },
  { key: "product", label: "想更偏产品 / 可视化", hint: "向人、交互与造物方向靠" },
  { key: "frontier", label: "想冲前沿硬骨头", hint: "向观念、挑战与新技术靠" },
  { key: "inspiration", label: "想换一批跨界方向", hint: "从灵感池换一个高潜方向" },
];

/** 纯画像偏好微调胶囊（跨界抽签由常驻 3D D20「灵感暴击」承载，避免重复入口）。 */
export const PREFERENCE_CRITIQUES: readonly CritiqueSpec[] = CRITIQUES.filter(
  (item) => item.key !== "inspiration",
);

const ANCHOR_MIN = 0.05;
const ANCHOR_MAX = 0.95;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function shiftAnchors(
  anchors: ScheinAnchorVector,
  delta: Partial<ScheinAnchorVector>,
): ScheinAnchorVector {
  return Object.fromEntries(
    Object.entries(anchors).map(([key, value]) => {
      const change = delta[key as keyof ScheinAnchorVector] ?? 0;
      return [key, roundTo(clamp(value + change, ANCHOR_MIN, ANCHOR_MAX))];
    }),
  ) as unknown as ScheinAnchorVector;
}

/**
 * 返回微调后的新输入（不修改原对象）。
 * `inspiration` 不画像调整，由调用方从灵感池换方向。
 */
export function applyCritique(input: StudentMatchInput, key: CritiqueKey): StudentMatchInput {
  if (key === "inspiration") return input;

  const x = input.prediger.x;
  const y = input.prediger.y;

  if (key === "internship") {
    return {
      ...input,
      prediger: { x: roundTo(clamp(x, -1, 1)), y: roundTo(clamp(y - 0.1, -1, 1)) },
      anchors: shiftAnchors(input.anchors, { TF: -0.12, LS: 0.2, SE: 0.05 }),
    };
  }

  if (key === "product") {
    return {
      ...input,
      prediger: { x: roundTo(clamp(x + 0.2, -1, 1)), y: roundTo(clamp(y + 0.05, -1, 1)) },
      anchors: shiftAnchors(input.anchors, { EC: 0.15, SV: 0.05, TF: -0.05 }),
    };
  }

  // frontier
  return {
    ...input,
    prediger: { x: roundTo(clamp(x, -1, 1)), y: roundTo(clamp(y + 0.2, -1, 1)) },
    anchors: shiftAnchors(input.anchors, { CH: 0.15, TF: 0.08, LS: -0.1 }),
  };
}
