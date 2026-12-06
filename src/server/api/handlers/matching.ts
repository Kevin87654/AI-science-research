/**
 * 兴趣匹配模型的 DeepSeek 在线赋能 API 处理器。
 *
 * - POST /api/matching/parse-intent：将学生一句大白话毕设想法解析为有界模型增益；
 * - POST /api/matching/explain：对指定导师做服务端白盒重算，并生成大白话解读与联系提纲。
 *
 * 共同约定：
 * - 需携带学生登录会话或匿名站点会话，防止无会话脚本刷额度；
 * - 任何大模型超时/不可用/校验失败均无缝回落纯规则版本，保证 200 返回并标注 `source: "rule"`。
 */
import type { IntentParseResult, MentorExplanation } from "@/contracts";
import {
  buildRuleMentorExplanation,
  parseIntentByRules,
  parseIntentRequest,
  parseMentorExplainRequest,
  type MentorExplainContext,
} from "@/features/matching/matching-ai";
import { runMatchEngine } from "@/features/matching/matching-engine";
import { ALL_MENTOR_PROFILES, getMentorProfileById } from "@/features/matching/mentor-profiles";
import {
  explainMentorMatchWithAi,
  parseMatchingIntentWithAi,
} from "@/server/ai/matching-advisor";
import { jsonError, jsonOk, toErrorResponse } from "@/server/services/api-response";
import { readSession } from "@/server/services/identity";
import { readStudentSession, studentTokenFromRequest } from "@/server/services/student-identity";

async function hasValidSession(request: Request): Promise<boolean> {
  const studentSession = await readStudentSession(studentTokenFromRequest(request));
  if (studentSession) return true;
  const siteSession = await readSession(request.headers.get("cookie"));
  return Boolean(siteSession);
}

export async function handleMatchingParseIntent(request: Request) {
  try {
    if (!(await hasValidSession(request))) {
      return jsonError("UNAUTHORIZED", "会话还没建立，请刷新页面或登录后再试。");
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("BAD_REQUEST", "请求体不是合法的 JSON。");
    }

    const text = parseIntentRequest(body);
    if (!text) {
      return jsonError("BAD_REQUEST", "请提供 2～500 字的毕业设计想法描述（text 字段）。");
    }

    const parsed = (await parseMatchingIntentWithAi(text)) ?? parseIntentByRules(text);
    return jsonOk<IntentParseResult>(parsed);
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleMatchingExplain(request: Request) {
  try {
    if (!(await hasValidSession(request))) {
      return jsonError("UNAUTHORIZED", "会话还没建立，请刷新页面或登录后再试。");
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("BAD_REQUEST", "请求体不是合法的 JSON。");
    }

    const req = parseMentorExplainRequest(body);
    if (!req) {
      return jsonError("BAD_REQUEST", "匹配解读入参不完整或格式不正确。");
    }

    const mentorProfile = getMentorProfileById(req.mentorId);
    if (!mentorProfile || mentorProfile.eligibility === "excluded") {
      return jsonError("NOT_FOUND", "未找到对应的有效指导教师档案。");
    }

    // 服务端基于白盒引擎实时重算该导师的真实分项得分，不盲信客户端分数
    const engineOutput = runMatchEngine(
      {
        ...req.input,
        options: {
          ...req.input.options,
          includePostdocs:
            mentorProfile.eligibility === "confirm_required" ||
            Boolean(req.input.options?.includePostdocs),
          limit: ALL_MENTOR_PROFILES.length,
        },
      },
      [mentorProfile],
    );

    const matchResult = engineOutput.mentorMatches[0];
    if (!matchResult) {
      return jsonError("BAD_REQUEST", "该导师不在当前筛选方向范围内，无法生成解读。");
    }

    const context: MentorExplainContext = {
      studentSummary: engineOutput.studentSummary,
      studentGrade: req.input.studentGrade,
      mentorProfile,
      matchResult,
    };

    const explanation =
      (await explainMentorMatchWithAi(context)) ?? buildRuleMentorExplanation(context);
    return jsonOk<MentorExplanation>(explanation);
  } catch (error) {
    return toErrorResponse(error);
  }
}
