/**
 * 一局《王权》毕设卡牌的会话解析：固定卡组 + 终局动态 PK 卡 + 归约结果。
 *
 * 固定 11 张（C0–C10）来自 `reigns-cards.ts`；C11 / C12 在运行时生成：
 *  · 前 11 张滑完 → 先用冷探索跑一次 `runMatchEngine()`，取 Top1 vs Top2（尽量跨 ACM 大类）做 C11；
 *  · C11 选完 → 把选中的方向以 0.65 权重写入 `preferredDirections`，再从同源 Top 方向与
 *    65–85 分灵感池里各挑一个做 C12（0.35 权重）。
 *
 * 结果是纯函数：同一串 `SwipeRecord` + 同一份导师画像永远生成同一副牌、同一个输入与主线方向。
 * 撤回 = 截短 records 重新调用；动态卡会按截短后的状态重算，不会残留旧卡。
 */
import type { DirectionMatchResult, StudentMatchInput } from "../../contracts/matching-model.ts";
import { MATCH_DIRECTIONS } from "./interest-directions.ts";
import { runMatchEngine } from "./matching-engine.ts";
import { ALL_MENTOR_PROFILES } from "./mentor-profiles.ts";
import { DIRECTION_MODEL_BY_ID } from "./model-config.ts";
import { FINAL_PK_COUNT, OPENING_CARDS, TOTAL_CARDS } from "./reigns-cards.ts";
import {
  reduceSwipesToMatchInput,
  type DeckCard,
  type DeckOption,
  type DeckReduction,
  type SwipeRecord,
} from "./reigns-deck.ts";

export interface ReignsSession {
  /** 当前这一局已经确定要用到的卡（固定 11 张 + 已生成的动态卡）。 */
  cards: readonly DeckCard[];
  reduction: DeckReduction;
  /** 整局固定总张数（固定 11 + 终局 2）。 */
  total: number;
  /** C11 选中的主方向；尚未到终局时为 null。 */
  mainDirectionId: string | null;
  /** 冷探索阶段的灵感暴击池（65–85 分的高潜跨界方向）。 */
  inspirationDirectionIds: readonly string[];
  /** 冷探索阶段的方向排序（C11/C12 的取材来源，也供结算页参考）。 */
  coldDirectionRankings: readonly DirectionMatchResult[];
}

function roundTo(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function directionInfo(directionId: string) {
  const meta = MATCH_DIRECTIONS.find((direction) => direction.id === directionId);
  const model = DIRECTION_MODEL_BY_ID.get(directionId);
  return {
    id: directionId,
    name: meta?.name ?? directionId,
    topic: meta?.topics[0] ?? "",
    acmL1: model?.acmL1 ?? "",
    prediger: model?.prediger ?? { x: 0, y: 0 },
  };
}

/** C11/C12 的选项都带「选中后把方向写进 preferredDirections」的效果。 */
function directionOption(params: {
  directionId: string;
  weight: number;
  label: string;
  current: StudentMatchInput["prediger"];
  pull?: boolean;
  previewMeters: DeckOption["previewMeters"];
}): DeckOption {
  const info = directionInfo(params.directionId);
  const effect: DeckOption["effect"] = {
    addDirection: { directionId: info.id, weight: params.weight },
  };
  if (params.pull) {
    // 方案 §3：选中主方向时向该方向坐标轻靠 15%，不直接跳过去。
    effect.predigerDelta = {
      x: roundTo((info.prediger.x - params.current.x) * 0.15),
      y: roundTo((info.prediger.y - params.current.y) * 0.15),
    };
  }
  return {
    label: params.label,
    detail: info.name,
    effect,
    previewMeters: params.previewMeters,
  };
}

function mainPkCard(
  rankings: readonly DirectionMatchResult[],
  current: StudentMatchInput["prediger"],
): DeckCard {
  const top1 = rankings[0];
  const top2 = rankings.find((entry) => directionInfo(entry.directionId).acmL1 !== directionInfo(top1.directionId).acmL1)
    ?? rankings[1]
    ?? top1;
  const first = directionInfo(top1.directionId);
  const second = directionInfo(top2.directionId);

  return {
    id: "c11",
    act: "final_pk",
    title: "终局 · 主方向",
    prompt: `两个方向都算契合。A：${first.name}；B：${second.name}。你更想先看哪个？`,
    left: directionOption({
      directionId: top1.directionId,
      weight: 0.65,
      label: "A 方向",
      current,
      pull: true,
      previewMeters: ["explore"],
    }),
    right: directionOption({
      directionId: top2.directionId,
      weight: 0.65,
      label: "B 方向",
      current,
      pull: true,
      previewMeters: ["explore"],
    }),
  };
}

function secondaryPkCard(
  rankings: readonly DirectionMatchResult[],
  mainDirectionId: string,
  current: StudentMatchInput["prediger"],
): DeckCard {
  const inspiration = rankings.filter((entry) => entry.isInspirationCandidate);
  const mainAcm = directionInfo(mainDirectionId).acmL1;
  const sameSource = rankings.find(
    (entry) => entry.directionId !== mainDirectionId && directionInfo(entry.directionId).acmL1 === mainAcm,
  ) ?? rankings.find((entry) => entry.directionId !== mainDirectionId) ?? rankings[0];
  const cross = inspiration.find(
    (entry) => entry.directionId !== mainDirectionId && entry.directionId !== sameSource.directionId,
  ) ?? rankings.find((entry) => entry.directionId !== mainDirectionId && entry.directionId !== sameSource.directionId)
    ?? rankings[0];

  const same = directionInfo(sameSource.directionId);
  const other = directionInfo(cross.directionId);

  return {
    id: "c12",
    act: "final_pk",
    title: "终局 · 副方向",
    prompt: `再补一个方向：C：${same.name}（同源拓展）；D：${other.name}（跨界灵感）。`,
    left: directionOption({
      directionId: sameSource.directionId,
      weight: 0.35,
      label: "同源",
      current,
      previewMeters: ["explore"],
    }),
    right: directionOption({
      directionId: cross.directionId,
      weight: 0.35,
      label: "跨界",
      current,
      previewMeters: ["explore"],
    }),
  };
}

function directionFromRecord(card: DeckCard, record: SwipeRecord | undefined): string | null {
  if (!record) return null;
  const option = record.side === "left" ? card.left : card.right;
  return option.effect.addDirection?.directionId ?? null;
}

/**
 * 解析一局：给当前记录数组，返回卡组、当前输入、主线方向与灵感池。
 * 记录可以是任意前缀（支持逐张撤回）。
 */
export function resolveReignsSession(
  records: readonly SwipeRecord[],
  profiles = ALL_MENTOR_PROFILES,
): ReignsSession {
  const opening = OPENING_CARDS;
  const cards: DeckCard[] = [...opening];
  const openingCount = Math.min(records.length, opening.length);
  let reduction = reduceSwipesToMatchInput(records.slice(0, openingCount), cards);
  let coldDirectionRankings: readonly DirectionMatchResult[] = [];
  let mainDirectionId: string | null = null;

  if (records.length >= opening.length) {
    coldDirectionRankings = runMatchEngine(reduction.input, profiles).directionRankings;
    const c11 = mainPkCard(coldDirectionRankings, reduction.input.prediger);
    cards.push(c11);

    if (records.length >= opening.length + 1) {
      reduction = reduceSwipesToMatchInput(records.slice(0, opening.length + 1), cards);
      mainDirectionId = directionFromRecord(c11, records[opening.length]);
      const c12 = secondaryPkCard(coldDirectionRankings, mainDirectionId ?? coldDirectionRankings[0].directionId, reduction.input.prediger);
      cards.push(c12);

      if (records.length >= opening.length + FINAL_PK_COUNT) {
        reduction = reduceSwipesToMatchInput(records.slice(0, opening.length + FINAL_PK_COUNT), cards);
      }
    }
  }

  return {
    cards,
    reduction,
    total: TOTAL_CARDS,
    mainDirectionId,
    inspirationDirectionIds: coldDirectionRankings
      .filter((entry) => entry.isInspirationCandidate)
      .map((entry) => entry.directionId),
    coldDirectionRankings,
  };
}
