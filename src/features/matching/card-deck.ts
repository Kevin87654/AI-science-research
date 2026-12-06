/**
 * 「是 / 否」卡牌 → 匹配模型输入 的映射层（占位卡组）。
 *
 * 交互参考《Reigns（王权）》：一张卡片、一个二选一，玩家不需要理解坐标轴，
 * 只要连续做判断；全部判断完后再由 D20 揭晓方向。
 *
 * 现阶段卡片内容只是**占位**：每张卡声明自己对 Prediger 双轴（x = 器物↔人、
 * y = 数据↔观念）和施恩 8 锚的偏移量，答「是」取正、答「否」取反。
 * 文案、插画与具体数值都集中在这个文件里，产品确定后直接替换，交互链路不用改。
 */
import type {
  PredigerCoord,
  ScheinAnchorKey,
  ScheinAnchorVector,
  StudentMatchInput,
} from "../../contracts/matching-model.ts";

export interface CardEffect {
  /** Prediger 双轴偏移；答「否」时自动取反。 */
  prediger?: Partial<PredigerCoord>;
  /** 8 锚偏移；答「否」时自动取反。 */
  anchors?: Partial<Record<ScheinAnchorKey, number>>;
}

export interface MatchCard {
  id: string;
  /** 卡片顶部的场景标签。 */
  scene: string;
  /** 卡面判断句（占位文案）。 */
  statement: string;
  /** 卡面下方的补充说明（可选）。 */
  note?: string;
  effect: CardEffect;
}

export const DECK_CARDS: readonly MatchCard[] = [
  {
    id: "system-vs-people",
    scene: "场景 01",
    statement: "你愿意把毕设的大部分时间花在调服务器、抠性能上吗？",
    effect: { prediger: { x: -0.5 }, anchors: { TF: 0.1 } },
  },
  {
    id: "frontier-vs-safe",
    scene: "场景 02",
    statement: "如果做了半年还只有一堆跑不通的实验，你还愿意继续吗？",
    effect: { prediger: { y: 0.4 }, anchors: { CH: 0.1, SE: -0.05 } },
  },
  {
    id: "product-shape",
    scene: "场景 03",
    statement: "有公司想把你的毕设做成上线产品，但要多做两个月界面。",
    effect: { prediger: { x: 0.35 }, anchors: { EC: 0.1 } },
  },
  {
    id: "real-users",
    scene: "场景 04",
    statement: "这个题目需要长期和医院、社区里的真实用户打交道。",
    effect: { prediger: { x: 0.25 }, anchors: { SV: 0.12 } },
  },
  {
    id: "own-architecture",
    scene: "场景 05",
    statement: "导师让你一个人负责整个项目的架构和分工。",
    effect: { prediger: { x: 0.15 }, anchors: { GM: 0.12 } },
  },
  {
    id: "open-brief",
    scene: "场景 06",
    statement: "题目只给一句话，具体做什么全靠你自己定义。",
    effect: { prediger: { y: 0.22 }, anchors: { AU: 0.12, CH: 0.05 } },
  },
  {
    id: "bounded-time",
    scene: "场景 07",
    statement: "毕设期间你还要实习或考研，希望每周投入可控。",
    effect: { prediger: { y: -0.2 }, anchors: { LS: 0.12, SE: 0.06 } },
  },
  {
    id: "late-night",
    scene: "场景 08",
    statement: "你愿意为了一次结果，反复调参到凌晨吗？",
    effect: { prediger: { y: 0.18 }, anchors: { TF: 0.1, CH: 0.06 } },
  },
  {
    id: "tutorial-first",
    scene: "场景 09",
    statement: "你更希望每一步都有成熟教程和开源基线可以照着做。",
    effect: { prediger: { y: -0.35 }, anchors: { SE: 0.12 } },
  },
  {
    id: "help-people",
    scene: "场景 10",
    statement: "如果题目能帮到具体的人、但技术并不新，你会选它吗？",
    effect: { prediger: { x: 0.2 }, anchors: { SV: 0.1, SE: 0.05 } },
  },
];

export const DECK_SIZE = DECK_CARDS.length;

const ZERO_POINT = { x: 0, y: 0 } as const;

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function blankAnchors(): ScheinAnchorVector {
  return { TF: 0.5, CH: 0.5, EC: 0.5, SE: 0.5, SV: 0.5, AU: 0.5, LS: 0.5, GM: 0.5 };
}

/**
 * 把一轮「是 / 否」答案折叠成引擎输入。
 *
 * 规则刻意保持简单可解释：答「是」按卡片声明加分，答「否」等量减分；
 * 坐标钳位到 [-1, 1]、8 锚钳位到 [0, 1]，四舍五入到 3 位小数保证可复现。
 */
export function buildStudentInput(
  answers: readonly boolean[],
  cards: readonly MatchCard[] = DECK_CARDS,
): StudentMatchInput {
  if (answers.length !== cards.length) {
    throw new Error(`答案数量 ${answers.length} 与卡片数量 ${cards.length} 不一致`);
  }
  return accumulateProfile(answers, cards);
}

/**
 * 只累积前 N 张卡的答案，返回当前画像（供卡牌上方的实时指标条使用）。
 *
 * 与 `buildStudentInput` 共用同一套累加与钳位逻辑，所以「看到第 3 张时的画像」
 * 与「答到第 3 张时最终会得到的画像」永远不会出现两套算法。
 */
export function accumulateProfile(
  answers: readonly boolean[],
  cards: readonly MatchCard[] = DECK_CARDS,
): Pick<StudentMatchInput, "prediger" | "anchors"> {
  const limit = Math.min(answers.length, cards.length);
  let x = ZERO_POINT.x;
  let y = ZERO_POINT.y;
  const anchors = blankAnchors();

  for (let index = 0; index < limit; index++) {
    const card = cards[index];
    const sign = answers[index] ? 1 : -1;
    x += (card.effect.prediger?.x ?? 0) * sign;
    y += (card.effect.prediger?.y ?? 0) * sign;

    for (const [key, delta] of Object.entries(card.effect.anchors ?? {})) {
      const anchor = key as ScheinAnchorKey;
      anchors[anchor] += (delta ?? 0) * sign;
    }
  }

  return {
    prediger: {
      x: roundTo(clamp(x, -1, 1), 3),
      y: roundTo(clamp(y, -1, 1), 3),
    },
    anchors: Object.fromEntries(
      Object.entries(anchors).map(([key, value]) => [key, roundTo(clamp(value, 0, 1), 3)]),
    ) as unknown as ScheinAnchorVector,
  };
}
