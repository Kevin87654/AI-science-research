/**
 * 毕业设计兴趣匹配模型（v1.1）核心契约。
 *
 * 对应《兴趣匹配模型与算法设计方案书》§7，严格遵循以下设计边界：
 * - 不评价导师人品、不给导师绝对排名（所有分数均定义为面向当前学生画像的契合度）；
 * - 离线增强画像仅存脱敏数学特征与客观布尔信号，不夹带私人联系方式或未授权长段原文；
 * - 前端游戏化模块仅需构造 `StudentMatchInput`，即可与后端确定性匹配引擎完全解耦。
 */
import type { IsoDate, VersionedPayload } from "./common";

/** 施恩原版 8 种职业锚键名 */
export type ScheinAnchorKey = "TF" | "CH" | "EC" | "SE" | "SV" | "AU" | "LS" | "GM";

/** 8 维归一化向量，每项取值 [0, 1] */
export type ScheinAnchorVector = Record<ScheinAnchorKey, number>;

/** Prediger 2D 连续坐标，x: Things(-1)↔People(+1), y: Data(-1)↔Ideas(+1) */
export interface PredigerCoord {
  x: number;
  y: number;
}

/** Prediger 计算机毕设四象限枚举 */
export type PredigerQuadrantId =
  | "Q1_creative_app"
  | "Q2_hardcore_algo"
  | "Q3_system_infra"
  | "Q4_product_data";

/** ACM CCS 2012 本院覆盖的 10 个一级学科缩写 */
export type AcmTopCategory =
  | "CM"
  | "CSO"
  | "HW"
  | "NET"
  | "SEC"
  | "SE"
  | "IS"
  | "HCC"
  | "APP"
  | "THEORY";

/** 导师硬性资格状态（Eligibility Gate） */
export type MentorEligibility = "eligible" | "confirm_required" | "excluded";

/** 离线画像置信度等级 */
export type ProfileConfidence = "L1_direction_prior" | "L2_public_evidence" | "L3_thesis_corpus";

/** 标准化 4 级招募公开状态 */
export type RecruitmentTier =
  | "undergrad_welcome"
  | "undergrad_mentioned"
  | "grad_only_confirmed"
  | "unspecified";

/** 基于公开招募原文抽取的客观信号标签（零主观评价） */
export interface MentorObjectiveSignals {
  /** 官网明示欢迎大二/大三本科生提前进组 */
  earlyUndergradWelcome: boolean;
  /** 官网明示支持或招募本科生竞赛/创新项目 */
  competitionFriendly: boolean;
  /** 官网明示极高工时或长周期投入要求（客观节奏提示） */
  highIntensityWarning: boolean;
}

/** 学生年级（用于激活大三提前进组软增益） */
export type StudentGrade = "junior" | "senior";

/** 方向意向权重项 */
export interface DirectionPreference {
  directionId: string;
  /** > 0，引擎内部自动归一化 */
  weight: number;
}

/**
 * 【输入契约】前端/游戏化模块交给匹配引擎的标准化学生画像
 */
export interface StudentMatchInput {
  /** Prediger 2D 兴趣坐标（必填，超界时引擎自动钳位至 [-1, 1]） */
  prediger: PredigerCoord;
  /** 施恩 8 锚个人偏好向量，各维 [0, 1]（必填，全 0 时退化为全 0.5 均匀基准） */
  anchors: ScheinAnchorVector;
  /** 可选：学生年级（大三时激活提前进组友好度软增益） */
  studentGrade?: StudentGrade;
  /**
   * 可选：学生已明确偏好的 20 方向 ID 及权重（来自方向点选 / D20 锁面 / DeepSeek 意图解析）。
   * 若为空数组或省略，引擎自动切换至「3 准则冷探索模式」。
   */
  preferredDirections?: readonly DirectionPreference[];
  /** 过滤选项 */
  options?: {
    /** 若指定，则仅在该方向簇的导师内排序（用于 D20 锁面后展开导师） */
    restrictToDirectionId?: string;
    /** 是否包含需确认资格的博士后，默认 false */
    includePostdocs?: boolean;
    /** 返回导师条数上限，默认 10 */
    limit?: number;
  };
}

/**
 * 【静态数据契约】离线预生成的脱敏导师增强画像（存放于静态 JSON，不含隐私/电话原文）
 */
export interface EnrichedMentorProfile {
  mentorId: string;
  name: string;
  title: string | null;
  eligibility: MentorEligibility;
  eligibilityNote?: string;
  /** 归一化后的 20 方向 ID 列表与对应 ACM 一级大类 */
  directionIds: string[];
  acmCategories: AcmTopCategory[];
  /** 原始研究方向词（保留用于精确标签展示） */
  rawDirections: string[];
  /** 离线建档数学画像 */
  prediger: PredigerCoord;
  anchors: ScheinAnchorVector;
  /** 基础 S4 可达性得分（不含年级动态增益）与标准化招募等级 */
  baseAccessibilityScore: number;
  recruitmentTier: RecruitmentTier;
  objectiveSignals: MentorObjectiveSignals;
  profileConfidence: ProfileConfidence;
  /** 简短脱敏建档依据标签（方便人工抽检与可解释展示，不含私人联系方式） */
  evidenceTags: string[];
}

/** 静态脱敏导师画像数据集顶层封装 */
export interface EnrichedMentorDataset extends VersionedPayload {
  generatedAt: IsoDate;
  sourceSummary: string;
  stats: {
    totalRecords: number;
    eligibleCount: number;
    confirmRequiredCount: number;
    excludedCount: number;
    l2ConfidenceCount: number;
    l1ConfidenceCount: number;
  };
  profiles: EnrichedMentorProfile[];
}

/** AHP 权重计算与一致性校验结果 */
export interface AhpResult {
  weights: number[];
  lambdaMax: number;
  ci: number;
  ri: number;
  cr: number;
  consistent: boolean;
}

/** 方向契合度条目（阶段 A 输出） */
export interface DirectionMatchResult {
  directionId: string;
  face: number;
  /** 0 ~ 100，基于等权 2 准则绝对 TOPSIS */
  fitScore: number;
  s1Interest: number;
  s2Anchor: number;
  /** 排除 Top 3 且落在高潜跨界区间的 D20 灵感暴击池标记 */
  isInspirationCandidate: boolean;
}

/** 单条导师个性化契合结果（阶段 B 输出） */
export interface MentorMatchResult {
  mentorId: string;
  name: string;
  title: string | null;
  /** 0 ~ 100，基于绝对 TOPSIS（面向当前学生画像的双向契合度，绝非导师绝对排名） */
  fitScore: number;
  breakdown: {
    s1Interest: number;
    s2Anchor: number;
    /** 冷探索或单方向锁面降维模式时为 null */
    s3Domain: number | null;
    s4Accessibility: number;
  };
  matchedDirectionIds: string[];
  /** 双方最契合的前 2 个职业锚 */
  topAlignedAnchors: ScheinAnchorKey[];
  objectiveSignals: MentorObjectiveSignals;
  eligibility: MentorEligibility;
  eligibilityNote?: string;
  profileConfidence: ProfileConfidence;
  /** 纯规则兜底解释句（DeepSeek 未调用或超时时直接展示） */
  ruleBasedReasons: string[];
  /** 固定合规免责提示 */
  disclaimer: string;
}

/**
 * 【输出契约】匹配引擎返回给前端展示层与星图的完整结果
 */
export interface MatchEngineOutput {
  /** 当前启用的 AHP 权重模式 */
  mode: "full_4_criteria" | "cold_explore_3_criteria";
  /** 是否触发了全 0 锚向量均匀兜底 */
  usedDefaultAnchors: boolean;
  /** 学生端自我认知摘要（直接驱动角色卡 & 8 锚雷达图） */
  studentSummary: {
    prediger: PredigerCoord;
    quadrantId: PredigerQuadrantId;
    /** 前 2 主导锚 */
    topAnchors: Array<{ key: ScheinAnchorKey; score: number }>;
    lowestAnchor: { key: ScheinAnchorKey; score: number };
  };
  /** 20 个方向的契合度排序（驱动候选方向推荐 & D20 锁面 / 灵感暴击池） */
  directionRankings: DirectionMatchResult[];
  /** 导师个性化契合度清单（按 FitScore 降序，绝不称为“导师排名”） */
  mentorMatches: MentorMatchResult[];
}

/** AI 能力结果来源：大模型实时生成或纯规则确定性降级 */
export type MatchingAiSource = "ai" | "rule";

/**
 * 【在线赋能 1 输入】学生自由文本想法解析请求（POST /api/matching/parse-intent）
 */
export interface IntentParseRequest {
  text: string;
}

/**
 * 【在线赋能 1 输出】从大白话想法中解析出的结构化模型增益（始终有界，不覆盖交互面板主体）
 */
export interface IntentParseResult {
  source: MatchingAiSource;
  /** 仅允许落在 20 标准方向 ID 白名单内，权重 > 0 */
  preferredDirections: DirectionPreference[];
  /** 对 Prediger 2D 坐标的温和微调（单轴 |Δ| <= 0.30） */
  predigerShift: { dx: number; dy: number };
  /** 对施恩 8 锚的局部微调（单项 |Δ| <= 0.25） */
  anchorBoost: Partial<Record<ScheinAnchorKey, number>>;
  /** 一句话确认系统听懂了学生的核心想法 */
  summary: string;
}

/**
 * 【在线赋能 2 输入】单导师白盒匹配解读与联系提纲请求（POST /api/matching/explain）
 */
export interface MentorExplainRequest {
  input: StudentMatchInput;
  mentorId: string;
}

/**
 * 【在线赋能 2 输出】基于白盒数学拆解生成的大白话解读、联系邮件草稿与面谈问题
 */
export interface MentorExplanation {
  source: MatchingAiSource;
  mentorId: string;
  /** 80~180 字大白话匹配解读，严禁编造论文、名额或导师主观评价 */
  matchNarrative: string;
  /** 可直接修改使用的首次联系邮件草稿 */
  outreachEmailDraft: string;
  /** 3 个结合该方向与客观信号的破冰好问题 */
  interviewQuestions: string[];
  /** 固定合规免责提示 */
  disclaimer: string;
}
