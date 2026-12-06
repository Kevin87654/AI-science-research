import "server-only";

/**
 * 毕业设计兴趣匹配模型的 DeepSeek 在线赋能薄封装（对应方案书 v1.1 §6）。
 *
 * 两条铁律：
 * 1. 严禁让大模型参与 150 位导师的实时排序打分（排序永远由 `matching-engine.ts` 决定）；
 * 2. 任何失败（未配密钥、超时、并发满、JSON 校验未通过）一律返回 `null`，
 *    由 API handler 无缝回落至 `matching-ai.ts` 的确定性纯规则版本。
 */
import type { IntentParseResult, MentorExplanation } from "@/contracts";
import {
  buildIntentPrompt,
  buildMentorExplainPrompt,
  parseExplainModelOutput,
  parseIntentModelOutput,
  type MentorExplainContext,
} from "@/features/matching/matching-ai";

import { askText, isAiConfigured } from "./client";

/** 调用 DeepSeek 将一句大白话毕设想法解析为有界模型增益；失败返回 null */
export async function parseMatchingIntentWithAi(text: string): Promise<IntentParseResult | null> {
  if (!isAiConfigured()) return null;

  const result = await askText(buildIntentPrompt(text), {
    json: true,
    temperature: 0.2,
    reasoningEffort: "low",
    maxTokens: 900,
    timeoutMs: 25_000,
  });
  if (!result.ok) {
    console.error(`[ai] 兴趣意图解析降级为规则：code=${result.code}`);
    return null;
  }

  const parsed = parseIntentModelOutput(result.text);
  if (!parsed) {
    console.error("[ai] 兴趣意图解析降级为规则：输出未通过白名单校验");
    return null;
  }

  console.error(
    `[ai] 兴趣意图解析完成 耗时=${result.durationMs}ms 命中方向=${parsed.preferredDirections.length}`,
  );
  return parsed;
}

/** 调用 DeepSeek 将白盒数学拆解翻译为大白话解读 + 联系提纲；失败返回 null */
export async function explainMentorMatchWithAi(
  context: MentorExplainContext,
): Promise<MentorExplanation | null> {
  if (!isAiConfigured()) return null;

  const result = await askText(buildMentorExplainPrompt(context), {
    json: true,
    temperature: 0.35,
    reasoningEffort: "low",
    maxTokens: 1800,
    timeoutMs: 35_000,
  });
  if (!result.ok) {
    console.error(`[ai] 导师白盒解读降级为规则：code=${result.code}`);
    return null;
  }

  const explanation = parseExplainModelOutput(result.text, context.mentorProfile.mentorId);
  if (!explanation) {
    console.error("[ai] 导师白盒解读降级为规则：输出未通过校验");
    return null;
  }

  console.error(
    `[ai] 导师白盒解读完成 耗时=${result.durationMs}ms mentor=${context.mentorProfile.mentorId}`,
  );
  return explanation;
}
