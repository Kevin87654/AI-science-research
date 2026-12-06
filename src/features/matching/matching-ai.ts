/**
 * 毕业设计兴趣匹配模型（v1.1）DeepSeek 在线赋能层的纯函数逻辑。
 *
 * 对应《兴趣匹配模型与算法设计方案书》v1.1 §6，严格遵循项目前后端分离原则：
 * - 不碰网络、不引 `server-only`，可在 `node --test` 中完全脱离外网单测；
 * - 负责两项赋能的：入参校验、提示词构造、大模型 JSON 严格白名单解析与纯规则降级兜底；
 * - 严守四条红线：不编造论文、不猜测名额、不给导师绝对排名、不评价导师严厉/松弛。
 */
import type {
  DirectionPreference,
  EnrichedMentorProfile,
  IntentParseResult,
  MatchEngineOutput,
  MentorExplainRequest,
  MentorExplanation,
  MentorMatchResult,
  ScheinAnchorKey,
  ScheinAnchorVector,
  StudentGrade,
  StudentMatchInput,
} from "../../contracts/matching-model.ts";
import { MATCH_DIRECTIONS } from "./interest-directions.ts";
import { clampPredigerCoord } from "./matching-engine.ts";
import {
  DIRECTION_MODEL_BY_ID,
  DIRECTION_MODELS,
  MATCHING_CONSTANTS,
  PREDIGER_QUADRANT_META,
  SCHEIN_ANCHOR_KEYS,
  SCHEIN_ANCHOR_META,
} from "./model-config.ts";

export const MAX_INTENT_TEXT_LENGTH = 500;
const MAX_PARSED_DIRECTIONS = 3;
const MAX_PREDIGER_SHIFT = 0.3;
const MAX_ANCHOR_BOOST = 0.25;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clipText(text: string, maxLen: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length <= maxLen ? normalized : `${normalized.slice(0, maxLen - 1)}…`;
}

function clipMultiline(text: string, maxLen: number): string {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  return normalized.length <= maxLen ? normalized : `${normalized.slice(0, maxLen - 1)}…`;
}

/** 从可能带 ```json 代码块或前言的模型文本中提取最外层 JSON 对象 */
export function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const start = rawText.indexOf("{");
  const end = rawText.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(rawText.slice(start, end + 1));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 校验自由意图解析接口的入参 */
export function parseIntentRequest(body: unknown): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const raw = (body as Record<string, unknown>).text;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > MAX_INTENT_TEXT_LENGTH) return null;
  return trimmed;
}

/** 校验单导师白盒解读接口的入参 */
export function parseMentorExplainRequest(body: unknown): MentorExplainRequest | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const mentorId = typeof record.mentorId === "string" ? record.mentorId.trim() : "";
  if (!mentorId || mentorId.length > 100) return null;

  const rawInput = record.input;
  if (typeof rawInput !== "object" || rawInput === null || Array.isArray(rawInput)) return null;
  const inputObj = rawInput as Record<string, unknown>;

  const rawPrediger = inputObj.prediger;
  if (typeof rawPrediger !== "object" || rawPrediger === null || Array.isArray(rawPrediger)) {
    return null;
  }
  const px = (rawPrediger as Record<string, unknown>).x;
  const py = (rawPrediger as Record<string, unknown>).y;
  if (typeof px !== "number" || !Number.isFinite(px) || typeof py !== "number" || !Number.isFinite(py)) {
    return null;
  }

  const rawAnchors = inputObj.anchors;
  if (typeof rawAnchors !== "object" || rawAnchors === null || Array.isArray(rawAnchors)) {
    return null;
  }
  const anchorsObj = rawAnchors as Record<string, unknown>;
  const anchors = {} as ScheinAnchorVector;
  for (const key of SCHEIN_ANCHOR_KEYS) {
    const val = anchorsObj[key];
    if (typeof val !== "number" || !Number.isFinite(val)) return null;
    anchors[key] = clamp(val, 0, 1);
  }

  let studentGrade: StudentGrade | undefined;
  if (inputObj.studentGrade === "junior" || inputObj.studentGrade === "senior") {
    studentGrade = inputObj.studentGrade;
  }

  const preferredDirections: DirectionPreference[] = [];
  if (Array.isArray(inputObj.preferredDirections)) {
    for (const item of inputObj.preferredDirections.slice(0, 10)) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
      const dirId = (item as Record<string, unknown>).directionId;
      const weight = (item as Record<string, unknown>).weight;
      if (
        typeof dirId === "string" &&
        DIRECTION_MODEL_BY_ID.has(dirId) &&
        typeof weight === "number" &&
        Number.isFinite(weight) &&
        weight > 0
      ) {
        preferredDirections.push({ directionId: dirId, weight });
      }
    }
  }

  let options: StudentMatchInput["options"];
  if (typeof inputObj.options === "object" && inputObj.options !== null && !Array.isArray(inputObj.options)) {
    const optObj = inputObj.options as Record<string, unknown>;
    options = {
      ...(typeof optObj.restrictToDirectionId === "string" &&
      DIRECTION_MODEL_BY_ID.has(optObj.restrictToDirectionId)
        ? { restrictToDirectionId: optObj.restrictToDirectionId }
        : {}),
      ...(typeof optObj.includePostdocs === "boolean"
        ? { includePostdocs: optObj.includePostdocs }
        : {}),
    };
  }

  return {
    mentorId,
    input: {
      prediger: clampPredigerCoord({ x: px, y: py }),
      anchors,
      ...(studentGrade ? { studentGrade } : {}),
      ...(preferredDirections.length > 0 ? { preferredDirections } : {}),
      ...(options ? { options } : {}),
    },
  };
}

// ============================================================================
// 能力 1：在线自由意图解析（大白话想法 → 结构化模型增益）
// ============================================================================

export function buildIntentPrompt(text: string): string {
  const dirList = DIRECTION_MODELS.map(
    (d) => `- ${d.id}：${d.name}（ACM:${d.acmL1}）`,
  ).join("\n");

  const anchorList = SCHEIN_ANCHOR_KEYS.map(
    (key) => `- ${key}（${SCHEIN_ANCHOR_META[key].name}）：${SCHEIN_ANCHOR_META[key].studentDescription}`,
  ).join("\n");

  return [
    "你是深圳大学计算机与软件学院「毕业设计兴趣匹配模型」的参数解析助手。",
    "学生写了一句关于毕业设计方向或诉求的大白话，请将其客观映射为标准模型增益参数（仅做小幅微调，不做导师推荐）。",
    "",
    "【学生原文】",
    text,
    "",
    "【可选方向 ID 白名单（严禁自造新 ID，最多选 3 个）】",
    dirList,
    "",
    "【Prediger 2D 坐标微调约定（dx, dy 均必须在 -0.30 到 0.30 之间）】",
    "- dx < 0 偏底层机器/硬件/系统，dx > 0 偏人机交互/产品/社会应用；",
    "- dy < 0 偏数据规律/成熟工程落地，dy > 0 偏前沿算法/理论创新。",
    "",
    "【施恩 8 锚局部微调（每项必须在 -0.25 到 0.25 之间，只填有明确依据的键）】",
    anchorList,
    "",
    "【输出要求】仅输出一个合法 JSON 对象，不要 markdown 代码块或额外解释：",
    '{"preferredDirections":[{"directionId":"hci","weight":0.7}],"predigerShift":{"dx":0.15,"dy":0.05},"anchorBoost":{"SV":0.2,"EC":0.15},"summary":"一句不超过60字的话确认理解到的核心方向与诉求"}',
  ].join("\n");
}

/** 严格解析并钳位 DeepSeek 返回的意图 JSON；无效输出返回 null 触发规则降级 */
export function parseIntentModelOutput(rawText: string): IntentParseResult | null {
  const parsed = extractJsonObject(rawText);
  if (!parsed) return null;

  const preferredDirections: DirectionPreference[] = [];
  const seen = new Set<string>();
  if (Array.isArray(parsed.preferredDirections)) {
    for (const item of parsed.preferredDirections) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
      const dirId = (item as Record<string, unknown>).directionId;
      const weight = (item as Record<string, unknown>).weight;
      if (
        typeof dirId === "string" &&
        DIRECTION_MODEL_BY_ID.has(dirId) &&
        !seen.has(dirId)
      ) {
        const safeWeight =
          typeof weight === "number" && Number.isFinite(weight) && weight > 0
            ? clamp(weight, 0.1, 1)
            : 0.5;
        preferredDirections.push({ directionId: dirId, weight: roundTo(safeWeight, 3) });
        seen.add(dirId);
        if (preferredDirections.length >= MAX_PARSED_DIRECTIONS) break;
      }
    }
  }

  let dx = 0;
  let dy = 0;
  if (
    typeof parsed.predigerShift === "object" &&
    parsed.predigerShift !== null &&
    !Array.isArray(parsed.predigerShift)
  ) {
    const shiftObj = parsed.predigerShift as Record<string, unknown>;
    if (typeof shiftObj.dx === "number" && Number.isFinite(shiftObj.dx)) {
      dx = roundTo(clamp(shiftObj.dx, -MAX_PREDIGER_SHIFT, MAX_PREDIGER_SHIFT), 3);
    }
    if (typeof shiftObj.dy === "number" && Number.isFinite(shiftObj.dy)) {
      dy = roundTo(clamp(shiftObj.dy, -MAX_PREDIGER_SHIFT, MAX_PREDIGER_SHIFT), 3);
    }
  }

  const anchorBoost: Partial<Record<ScheinAnchorKey, number>> = {};
  if (
    typeof parsed.anchorBoost === "object" &&
    parsed.anchorBoost !== null &&
    !Array.isArray(parsed.anchorBoost)
  ) {
    const boostObj = parsed.anchorBoost as Record<string, unknown>;
    for (const key of SCHEIN_ANCHOR_KEYS) {
      const val = boostObj[key];
      if (typeof val === "number" && Number.isFinite(val) && Math.abs(val) >= 0.02) {
        anchorBoost[key] = roundTo(clamp(val, -MAX_ANCHOR_BOOST, MAX_ANCHOR_BOOST), 3);
      }
    }
  }

  const hasSignal =
    preferredDirections.length > 0 ||
    Math.abs(dx) >= 0.02 ||
    Math.abs(dy) >= 0.02 ||
    Object.keys(anchorBoost).length > 0;
  if (!hasSignal) return null;

  const summaryRaw = typeof parsed.summary === "string" ? parsed.summary : "";
  const summary =
    clipText(summaryRaw, 80) || "已根据你的想法提取出方向意向与诉求微调，并同步更新匹配结果。";

  return {
    source: "ai",
    preferredDirections,
    predigerShift: { dx, dy },
    anchorBoost,
    summary,
  };
}

const DIRECTION_RULE_KEYWORDS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  { id: "graphics", pattern: /(图形学|三维|3D|点云|渲染|可视化|建模|Unity|Unreal)/i },
  { id: "vision", pattern: /(计算机视觉|图像|视频识别|目标检测|人脸|识别红绿灯|拍照|CV)/i },
  { id: "multimodal", pattern: /(多模态|大模型|LLM|AIGC|智能体|Agent|文生图|视频生成)/i },
  { id: "nlp", pattern: /(自然语言|NLP|问答|聊天机器人|文本|知识图谱|摘要|情感分析)/i },
  { id: "ml", pattern: /(机器学习|深度学习|数据挖掘|大数据|预测|联邦学习|数据分析)/i },
  { id: "recsys", pattern: /(推荐系统|个性推荐|信息检索|搜索引擎|广告推荐)/i },
  { id: "ai", pattern: /(人工智能|AI|智能系统|智能算法)/i },
  { id: "embodied", pattern: /(机器人|具身|机械臂|无人车|自动驾驶|车联网)/i },
  { id: "chip", pattern: /(芯片|嵌入式|单片机|FPGA|硬件|存储体系|EDA)/i },
  { id: "hpc", pattern: /(高性能|并行计算|分布式训练|GPU加速|CUDA|集群调度)/i },
  { id: "cloud", pattern: /(云计算|边缘计算|容器|微服务|K8s|5G)/i },
  { id: "network", pattern: /(计算机网络|协议|通信|路由|弱网|拥塞|SDN)/i },
  { id: "wireless", pattern: /(无线|物联网|IoT|传感器|可穿戴|移动计算|Wi-Fi)/i },
  { id: "security", pattern: /(安全|隐私|漏洞|攻防|加密|密码|区块链|诈骗|反诈)/i },
  { id: "se", pattern: /(软件工程|全栈|后端|小程序|App|Web|系统开发|测试|静态分析)/i },
  { id: "database", pattern: /(数据库|SQL|数据治理|查询引擎|存储引擎)/i },
  { id: "hci", pattern: /(人机交互|HCI|界面|用户体验|UI|UX|无障碍|盲人|视障|老年人|脑机)/i },
  { id: "biomed", pattern: /(医疗|医学|医院|健康|疾病|肿瘤|生物信息|诊断|影像)/i },
  { id: "remote", pattern: /(遥感|卫星|地理信息|GIS|高光谱)/i },
  { id: "optimize", pattern: /(优化|运筹|强化学习|路径规划|排课|调度|量化|进化算法)/i },
];

/** 纯规则降级版自由意图解析（DeepSeek 未配置或超时时无缝兜底） */
export function parseIntentByRules(text: string): IntentParseResult {
  const matchedIds: string[] = [];
  for (const rule of DIRECTION_RULE_KEYWORDS) {
    if (rule.pattern.test(text)) {
      matchedIds.push(rule.id);
      if (matchedIds.length >= MAX_PARSED_DIRECTIONS) break;
    }
  }

  // 若同时命中泛词 ai 与更具体子类，优先保留具体方向
  const refinedIds =
    matchedIds.length > 1 ? matchedIds.filter((id) => id !== "ai") : matchedIds;

  const preferredDirections: DirectionPreference[] = refinedIds.map((directionId, index) => ({
    directionId,
    weight: roundTo(1 - index * 0.2, 2),
  }));

  let dx = 0;
  let dy = 0;
  const anchorBoost: Partial<Record<ScheinAnchorKey, number>> = {};

  if (/(盲人|视障|无障碍|老人|老年人|医疗|健康|公益|帮大家|社会|反诈|隐私)/.test(text)) {
    dx += 0.15;
    anchorBoost.SV = 0.2;
  }
  if (/(App|小程序|网页|界面|交互|产品|作品|好玩|酷炫|游戏|工具)/i.test(text)) {
    dx += 0.12;
    anchorBoost.EC = 0.18;
  }
  if (/(发论文|顶会|保研|申博|深造|科研|理论|算法创新|挑战)/.test(text)) {
    dy += 0.18;
    anchorBoost.CH = 0.2;
  }
  if (/(找工作|秋招|实习|简历|工程|稳妥|顺利毕业|好上手|落地)/.test(text)) {
    dy -= 0.15;
    anchorBoost.SE = 0.18;
    anchorBoost.LS = 0.12;
  }
  if (/(考研|时间紧|兼顾|不熬夜|轻量)/.test(text)) {
    anchorBoost.LS = Math.max(anchorBoost.LS ?? 0, 0.2);
  }
  if (/(底层|芯片|内核|硬件|机器人|高性能|架构)/.test(text)) {
    dx -= 0.15;
    anchorBoost.TF = 0.18;
  }

  dx = roundTo(clamp(dx, -MAX_PREDIGER_SHIFT, MAX_PREDIGER_SHIFT), 3);
  dy = roundTo(clamp(dy, -MAX_PREDIGER_SHIFT, MAX_PREDIGER_SHIFT), 3);

  const dirNames = preferredDirections
    .map((item) => DIRECTION_MODEL_BY_ID.get(item.directionId)?.name ?? item.directionId)
    .join("、");

  const summary = dirNames
    ? `已通过规则解析识别出你关注【${dirNames}】及相关诉求信号，并融入匹配计算。`
    : "已从你的描述中提取出兴趣与毕业诉求微调信号，建议结合左侧交互面板获得更精准匹配。";

  return {
    source: "rule",
    preferredDirections,
    predigerShift: { dx, dy },
    anchorBoost,
    summary,
  };
}

/** 将解析出的自由意图增益无副作用地合并进 `StudentMatchInput` */
export function applyIntentToMatchInput(
  base: StudentMatchInput,
  intent: IntentParseResult,
): StudentMatchInput {
  const prediger = clampPredigerCoord({
    x: base.prediger.x + intent.predigerShift.dx,
    y: base.prediger.y + intent.predigerShift.dy,
  });

  const anchors = Object.fromEntries(
    SCHEIN_ANCHOR_KEYS.map((key) => {
      const delta = intent.anchorBoost[key] ?? 0;
      return [key, roundTo(clamp(base.anchors[key] + delta, 0, 1), 4)];
    }),
  ) as ScheinAnchorVector;

  const mergedDirs = new Map<string, number>();
  for (const item of base.preferredDirections ?? []) {
    mergedDirs.set(item.directionId, (mergedDirs.get(item.directionId) ?? 0) + item.weight);
  }
  for (const item of intent.preferredDirections) {
    mergedDirs.set(item.directionId, (mergedDirs.get(item.directionId) ?? 0) + item.weight);
  }

  const preferredDirections: DirectionPreference[] = [...mergedDirs.entries()].map(
    ([directionId, weight]) => ({ directionId, weight }),
  );

  return {
    ...base,
    prediger,
    anchors,
    ...(preferredDirections.length > 0 ? { preferredDirections } : {}),
  };
}

// ============================================================================
// 能力 2：白盒匹配人话解读 & 首次联系提纲生成
// ============================================================================

export interface MentorExplainContext {
  studentSummary: MatchEngineOutput["studentSummary"];
  studentGrade?: StudentGrade;
  mentorProfile: EnrichedMentorProfile;
  matchResult: MentorMatchResult;
}

export function buildMentorExplainPrompt(ctx: MentorExplainContext): string {
  const { studentSummary, studentGrade, mentorProfile, matchResult } = ctx;
  const quadrantName = PREDIGER_QUADRANT_META[studentSummary.quadrantId].name;
  const topAnchorText = studentSummary.topAnchors
    .map((a) => `${SCHEIN_ANCHOR_META[a.key].name}(${a.key}:${Math.round(a.score * 100)}%)`)
    .join("、");
  const alignedAnchorText = matchResult.topAlignedAnchors
    .map((key) => `${SCHEIN_ANCHOR_META[key].name}(${key})`)
    .join("、");
  const dirNames = mentorProfile.directionIds
    .map((id) => DIRECTION_MODEL_BY_ID.get(id)?.name ?? id)
    .join("、");
  const sampleTopics = mentorProfile.directionIds
    .flatMap((id) => MATCH_DIRECTIONS.find((d) => d.id === id)?.topics ?? [])
    .slice(0, 2)
    .join("；");

  return [
    "你是深圳大学计算机与软件学院「毕业设计选导助手」的白盒匹配解读顾问。",
    "请严格依据下方由确定性数学引擎算出的事实数据，为学生生成大白话契合解读、首次联系邮件草稿与 3 个面谈/邮件破冰问题。",
    "",
    "【学生画像摘要】",
    `- 年级：${studentGrade === "junior" ? "大三（提前探索）" : "大四（毕设选题）"}`,
    `- Prediger 兴趣象限：${quadrantName}`,
    `- 主导职业锚：${topAnchorText}`,
    "",
    "【目标导师客观档案与白盒匹配拆解】",
    `- 导师：${mentorProfile.name}（${mentorProfile.title ?? "教师"}）`,
    `- 资格提示：${mentorProfile.eligibilityNote ?? "学院正式指导教师"}`,
    `- 覆盖标准方向：${dirNames}（原始方向词：${mentorProfile.rawDirections.join("、")}）`,
    `- 方向级灵感示例（非官方课题）：${sampleTopics || "以导师官网及学院平台发布为准"}`,
    `- 综合双向契合度：${matchResult.fitScore}%（兴趣空间 S1=${Math.round(matchResult.breakdown.s1Interest * 100)}%，职业锚诉求 S2=${Math.round(matchResult.breakdown.s2Anchor * 100)}%，学科领域 S3=${matchResult.breakdown.s3Domain === null ? "冷探索/锁面自动降维" : `${Math.round(matchResult.breakdown.s3Domain * 100)}%`}，招募可达性 S4=${Math.round(matchResult.breakdown.s4Accessibility * 100)}%）`,
    `- 双方最契合的职业锚：${alignedAnchorText}`,
    `- 客观特征标签：${mentorProfile.evidenceTags.join("、")}`,
    `- 客观信号：欢迎大三提前进组=${mentorProfile.objectiveSignals.earlyUndergradWelcome}，支持竞赛=${mentorProfile.objectiveSignals.competitionFriendly}，高强度投入提醒=${mentorProfile.objectiveSignals.highIntensityWarning}`,
    "",
    "【四条绝对红线（违反即作废）】",
    "1. 严禁把契合度表述为“导师排名/实力评分”，只能说“与你当前画像的双向契合度”；",
    "2. 严禁评价导师个人性格或“严厉/松弛/水/卷”；",
    "3. 严禁编造任何未给出的论文题目、项目名称或招生名额；",
    "4. 提到的选题想法必须明确是“方向探讨设想”，绝不冒充学院官方发布课题。",
    "",
    "【输出要求】仅输出一个合法 JSON 对象，不要代码块标记：",
    '{"matchNarrative":"100~160字大白话契合解读","outreachEmailDraft":"含主题行与正文的简洁联系邮件草稿，180~320字，保留[你的姓名/专业]占位符","interviewQuestions":["问题1","问题2","问题3"]}',
  ].join("\n");
}

/** 严格解析 DeepSeek 返回的白盒解读 JSON；缺项或非法返回 null 触发规则降级 */
export function parseExplainModelOutput(
  rawText: string,
  mentorId: string,
): MentorExplanation | null {
  const parsed = extractJsonObject(rawText);
  if (!parsed) return null;

  const narrativeRaw = typeof parsed.matchNarrative === "string" ? parsed.matchNarrative : "";
  const emailRaw = typeof parsed.outreachEmailDraft === "string" ? parsed.outreachEmailDraft : "";
  const questionsRaw = Array.isArray(parsed.interviewQuestions)
    ? parsed.interviewQuestions
        .filter((item): item is string => typeof item === "string")
        .map((item) => clipText(item, 80))
        .filter((item) => item.length >= 6)
        .slice(0, 3)
    : [];

  const matchNarrative = clipText(narrativeRaw, 240);
  const outreachEmailDraft = clipMultiline(emailRaw, 600);

  if (matchNarrative.length < 20 || outreachEmailDraft.length < 40 || questionsRaw.length < 2) {
    return null;
  }

  return {
    source: "ai",
    mentorId,
    matchNarrative,
    outreachEmailDraft,
    interviewQuestions: questionsRaw,
    disclaimer: MATCHING_CONSTANTS.COMPLIANCE_DISCLAIMER,
  };
}

/** 纯规则降级版白盒匹配解读与联系提纲（DeepSeek 未配置、并发满或超时时 100% 可用） */
export function buildRuleMentorExplanation(ctx: MentorExplainContext): MentorExplanation {
  const { studentSummary, studentGrade, mentorProfile, matchResult } = ctx;
  const dirNames = mentorProfile.directionIds
    .map((id) => DIRECTION_MODEL_BY_ID.get(id)?.name ?? id)
    .slice(0, 2)
    .join("、");
  const alignedLabels = matchResult.topAlignedAnchors
    .map((key) => `${SCHEIN_ANCHOR_META[key].name}(${key})`)
    .join("与");
  const quadrantName = PREDIGER_QUADRANT_META[studentSummary.quadrantId].name;
  const gradeLabel = studentGrade === "junior" ? "大三" : "大四";

  const narrativeParts = [
    `你与${mentorProfile.name}老师研究方向的双向契合度为 ${matchResult.fitScore}%。`,
    `你的兴趣落在「${quadrantName}」，在【${alignedLabels}】诉求上与该老师的【${dirNames || mentorProfile.rawDirections.join("、")}】课题特征较为贴合。`,
  ];
  if (mentorProfile.objectiveSignals.highIntensityWarning) {
    narrativeParts.push("需要特别留意：官网公开资料提示该课题组投入强度较高，建议结合自身时间规划慎重评估。");
  } else if (mentorProfile.recruitmentTier === "undergrad_welcome") {
    narrativeParts.push("官网公开信息明确欢迎本科生交流，建议提前准备好个人基础说明再发起联系。");
  }

  const primaryRawDir = mentorProfile.rawDirections[0] ?? dirNames ?? "相关研究方向";
  const outreachEmailDraft = [
    `主题：计软学院${gradeLabel}本科生毕设方向请教 - [你的姓名]`,
    "",
    `${mentorProfile.name}老师您好：`,
    "",
    `我是深圳大学计算机与软件学院[你的年级/专业]的本科生[你的姓名]。近期在梳理毕业设计方向时，看到您在【${primaryRawDir}】方向的研究工作，与我个人偏好的【${alignedLabels}】目标非常契合，因此冒昧来信请教。`,
    "",
    `目前我已掌握[简述1-2门核心课程或项目经历/技术栈]，希望能围绕【${dirNames || primaryRawDir}】探索可落地的毕设选题。不知您近期是否方便指导本科毕业设计，或是否有推荐我提前阅读的入门资料？`,
    "",
    `随信附上我的简要情况，期待您的回复，祝您工作顺利！`,
    `此致`,
    `敬礼`,
    `[你的姓名]  [学号/联系方式]`,
  ].join("\n");

  const interviewQuestions: string[] = [
    `围绕【${primaryRawDir}】方向，本科毕设通常更偏重工程系统实现还是算法实验验证？需要提前补齐哪些前置技术栈？`,
    studentGrade === "junior"
      ? "我目前是大三学生，如果希望能提前进入课题组做准备或参与小型任务，通常需要具备什么基础？"
      : "如果在学院毕设双选阶段希望报选您的课题，请问您对本科生每周投入节奏与阶段交付有哪些基本期望？",
  ];

  if (mentorProfile.eligibility === "confirm_required") {
    interviewQuestions.push("请问您本学年是否具备本科毕业设计独立指导资格，或是与课题组其他教授联合指导？");
  } else if (mentorProfile.objectiveSignals.highIntensityWarning) {
    interviewQuestions.push("看到主页提及课题组对科研投入强度要求较高，请问针对本科毕设阶段的具体时间安排要求是怎样的？");
  } else {
    interviewQuestions.push("联系前您建议我先阅读您课题组的哪类代表性方向资料，以便我准备更具体的开题设想？");
  }

  return {
    source: "rule",
    mentorId: mentorProfile.mentorId,
    matchNarrative: narrativeParts.join(""),
    outreachEmailDraft,
    interviewQuestions,
    disclaimer: MATCHING_CONSTANTS.COMPLIANCE_DISCLAIMER,
  };
}
