/**
 * 毕业设计兴趣匹配模型（v1.1）基准配置与 AHP 数学参数。
 *
 * 包含四部分纯静态配置与校验函数：
 * 1. 施恩 8 种职业锚元信息与三梯队定义；
 * 2. Prediger 四象限元信息；
 * 3. ACM CCS 2012 ↔ 本院 20 方向簇映射表（含先验坐标、先验 8 锚向量与跨领域邻接图）；
 * 4. AHP 专家判断矩阵与精确幂法特征向量 / 一致性检验函数。
 */
import type {
  AcmTopCategory,
  AhpResult,
  PredigerCoord,
  PredigerQuadrantId,
  ScheinAnchorKey,
  ScheinAnchorVector,
} from "../../contracts/matching-model.ts";

export const SCHEIN_ANCHOR_KEYS: readonly ScheinAnchorKey[] = [
  "TF",
  "CH",
  "EC",
  "SE",
  "SV",
  "AU",
  "LS",
  "GM",
] as const;

export interface ScheinAnchorMeta {
  key: ScheinAnchorKey;
  name: string;
  shortLabel: string;
  tier: 1 | 2 | 3;
  studentDescription: string;
}

export const SCHEIN_ANCHOR_META: Record<ScheinAnchorKey, ScheinAnchorMeta> = {
  TF: {
    key: "TF",
    name: "技术/职能型",
    shortLabel: "专业技术",
    tier: 1,
    studentDescription: "侧重锻炼编程、算法或底层系统的专业技术深度，希望毕业设计具备较高的技术含量。",
  },
  CH: {
    key: "CH",
    name: "纯粹挑战型",
    shortLabel: "前沿攻坚",
    tier: 1,
    studentDescription: "侧重攻克难度较高或前沿未解的研究问题，适合计划发表论文、推免或继续深造的学生。",
  },
  EC: {
    key: "EC",
    name: "创业/创造型",
    shortLabel: "原创应用",
    tier: 1,
    studentDescription: "侧重独立设计并做出完整、可运行、可展示的新软件或交互应用，关注作品的原创性与完整度。",
  },
  SE: {
    key: "SE",
    name: "安全/稳定型",
    shortLabel: "稳妥落地",
    tier: 1,
    studentDescription: "侧重选择技术路线成熟、开源参考资料充足、实验风险较低的方向，确保按期顺利完成毕业设计。",
  },
  SV: {
    key: "SV",
    name: "服务/奉献型",
    shortLabel: "社会应用",
    tier: 2,
    studentDescription: "侧重将计算机技术应用于医疗、教育、隐私保护、无障碍辅助等具体的社会或民生需求中。",
  },
  AU: {
    key: "AU",
    name: "自主/独立型",
    shortLabel: "自主选题",
    tier: 2,
    studentDescription: "侧重在选题阶段拥有较大的自主决定空间，能够自行定义子问题与实现方案，而非按固定模板执行。",
  },
  LS: {
    key: "LS",
    name: "生活方式型",
    shortLabel: "时间可控",
    tier: 2,
    studentDescription: "侧重时间安排可控、对专用硬件或高强度实验室排期依赖较低，便于同时兼顾实习、秋招或考研复习。",
  },
  GM: {
    key: "GM",
    name: "综合管理型",
    shortLabel: "系统统筹",
    tier: 3,
    studentDescription: "侧重大型软件系统的整体架构设计、多模块划分、业务流程梳理与全局统筹。",
  },
};

export interface PredigerQuadrantMeta {
  id: PredigerQuadrantId;
  name: string;
  axisSummary: string;
  description: string;
}

export const PREDIGER_QUADRANT_META: Record<PredigerQuadrantId, PredigerQuadrantMeta> = {
  Q1_creative_app: {
    id: "Q1_creative_app",
    name: "创意交互与前沿应用区",
    axisSummary: "People × Ideas",
    description: "偏向面向用户与社会场景的前沿应用、交互设计与智能生成",
  },
  Q2_hardcore_algo: {
    id: "Q2_hardcore_algo",
    name: "硬核算法与前沿攻坚区",
    axisSummary: "Things × Ideas",
    description: "偏向数学建模、前沿算法、智能机器人与底层芯片创新",
  },
  Q3_system_infra: {
    id: "Q3_system_infra",
    name: "底层架构与系统工程区",
    axisSummary: "Things × Data",
    description: "偏向高性能系统、网络通信、安全攻防、数据库与数据挖掘",
  },
  Q4_product_data: {
    id: "Q4_product_data",
    name: "业务工程与数据产品区",
    axisSummary: "People × Data",
    description: "偏向成熟软件工程、服务计算、推荐检索与数据产品落地",
  },
};

export interface DirectionModelSpec {
  id: string;
  face: number;
  name: string;
  acmL1: AcmTopCategory;
  acmL2: string;
  prediger: PredigerCoord;
  anchors: ScheinAnchorVector;
}

/**
 * 本院 20 个标准方向簇的 ACM CCS 2012 映射与方向先验画像。
 * `id` 与 `face` 和 `src/features/matching/interest-directions.ts` 保持严格 1:1 对齐。
 */
export const DIRECTION_MODELS: readonly DirectionModelSpec[] = [
  {
    id: "graphics",
    face: 1,
    name: "计算机图形学与可视计算",
    acmL1: "CM",
    acmL2: "Computer graphics / Visualization",
    prediger: { x: 0.15, y: 0.45 },
    anchors: { TF: 0.8, CH: 0.7, EC: 0.85, SE: 0.45, SV: 0.45, AU: 0.7, LS: 0.5, GM: 0.35 },
  },
  {
    id: "vision",
    face: 2,
    name: "计算机视觉与图像处理",
    acmL1: "CM",
    acmL2: "Computer vision",
    prediger: { x: -0.2, y: 0.4 },
    anchors: { TF: 0.78, CH: 0.72, EC: 0.72, SE: 0.62, SV: 0.58, AU: 0.65, LS: 0.5, GM: 0.35 },
  },
  {
    id: "multimodal",
    face: 3,
    name: "多模态与大模型",
    acmL1: "CM",
    acmL2: "Artificial intelligence / Foundation models",
    prediger: { x: 0.1, y: 0.65 },
    anchors: { TF: 0.75, CH: 0.88, EC: 0.85, SE: 0.42, SV: 0.6, AU: 0.78, LS: 0.38, GM: 0.45 },
  },
  {
    id: "nlp",
    face: 4,
    name: "自然语言处理与知识工程",
    acmL1: "CM",
    acmL2: "Natural language processing / Knowledge representation",
    prediger: { x: 0.25, y: 0.55 },
    anchors: { TF: 0.72, CH: 0.75, EC: 0.75, SE: 0.6, SV: 0.65, AU: 0.72, LS: 0.58, GM: 0.48 },
  },
  {
    id: "ml",
    face: 5,
    name: "机器学习与数据挖掘",
    acmL1: "CM",
    acmL2: "Machine learning",
    prediger: { x: -0.15, y: -0.1 },
    anchors: { TF: 0.78, CH: 0.7, EC: 0.55, SE: 0.72, SV: 0.55, AU: 0.65, LS: 0.65, GM: 0.45 },
  },
  {
    id: "recsys",
    face: 6,
    name: "推荐系统与信息检索",
    acmL1: "IS",
    acmL2: "Information retrieval / Recommender systems",
    prediger: { x: 0.45, y: -0.35 },
    anchors: { TF: 0.72, CH: 0.58, EC: 0.68, SE: 0.78, SV: 0.55, AU: 0.6, LS: 0.72, GM: 0.62 },
  },
  {
    id: "ai",
    face: 7,
    name: "人工智能与智能系统",
    acmL1: "CM",
    acmL2: "Artificial intelligence",
    prediger: { x: -0.05, y: 0.5 },
    anchors: { TF: 0.78, CH: 0.8, EC: 0.7, SE: 0.55, SV: 0.58, AU: 0.72, LS: 0.52, GM: 0.5 },
  },
  {
    id: "embodied",
    face: 8,
    name: "具身智能与机器人",
    acmL1: "CSO",
    acmL2: "Robotics / Embedded & cyber-physical systems",
    prediger: { x: -0.55, y: 0.55 },
    anchors: { TF: 0.85, CH: 0.88, EC: 0.82, SE: 0.32, SV: 0.55, AU: 0.7, LS: 0.28, GM: 0.4 },
  },
  {
    id: "chip",
    face: 9,
    name: "智能芯片与嵌入式系统",
    acmL1: "HW",
    acmL2: "Integrated circuits / Embedded systems",
    prediger: { x: -0.85, y: 0.05 },
    anchors: { TF: 0.92, CH: 0.82, EC: 0.55, SE: 0.45, SV: 0.38, AU: 0.52, LS: 0.32, GM: 0.35 },
  },
  {
    id: "hpc",
    face: 10,
    name: "高性能计算与并行分布式",
    acmL1: "CSO",
    acmL2: "Architectures / Parallel & distributed",
    prediger: { x: -0.8, y: -0.15 },
    anchors: { TF: 0.9, CH: 0.82, EC: 0.45, SE: 0.52, SV: 0.38, AU: 0.55, LS: 0.4, GM: 0.48 },
  },
  {
    id: "cloud",
    face: 11,
    name: "云计算与边缘计算",
    acmL1: "CSO",
    acmL2: "Cloud computing / Edge computing",
    prediger: { x: -0.55, y: -0.45 },
    anchors: { TF: 0.82, CH: 0.65, EC: 0.6, SE: 0.72, SV: 0.48, AU: 0.58, LS: 0.6, GM: 0.65 },
  },
  {
    id: "network",
    face: 12,
    name: "计算机网络与通信",
    acmL1: "NET",
    acmL2: "Network protocols & architectures",
    prediger: { x: -0.65, y: -0.25 },
    anchors: { TF: 0.82, CH: 0.68, EC: 0.48, SE: 0.68, SV: 0.48, AU: 0.55, LS: 0.58, GM: 0.55 },
  },
  {
    id: "wireless",
    face: 13,
    name: "无线网络与移动计算",
    acmL1: "NET",
    acmL2: "Mobile networks / Wireless & IoT",
    prediger: { x: -0.4, y: -0.3 },
    anchors: { TF: 0.78, CH: 0.65, EC: 0.65, SE: 0.62, SV: 0.58, AU: 0.6, LS: 0.52, GM: 0.5 },
  },
  {
    id: "security",
    face: 14,
    name: "网络安全与隐私",
    acmL1: "SEC",
    acmL2: "Systems security / Cryptography & privacy",
    prediger: { x: -0.45, y: -0.35 },
    anchors: { TF: 0.86, CH: 0.78, EC: 0.58, SE: 0.6, SV: 0.75, AU: 0.65, LS: 0.58, GM: 0.52 },
  },
  {
    id: "se",
    face: 15,
    name: "软件工程与服务计算",
    acmL1: "SE",
    acmL2: "Software creation, management & verification",
    prediger: { x: 0.1, y: -0.55 },
    anchors: { TF: 0.78, CH: 0.52, EC: 0.72, SE: 0.88, SV: 0.55, AU: 0.58, LS: 0.78, GM: 0.82 },
  },
  {
    id: "database",
    face: 16,
    name: "数据库与数据管理",
    acmL1: "IS",
    acmL2: "Data management systems / Data quality",
    prediger: { x: -0.2, y: -0.75 },
    anchors: { TF: 0.84, CH: 0.62, EC: 0.5, SE: 0.82, SV: 0.45, AU: 0.5, LS: 0.7, GM: 0.68 },
  },
  {
    id: "hci",
    face: 17,
    name: "人机交互与多媒体",
    acmL1: "HCC",
    acmL2: "Human computer interaction (HCI)",
    prediger: { x: 0.85, y: 0.4 },
    anchors: { TF: 0.62, CH: 0.58, EC: 0.92, SE: 0.65, SV: 0.82, AU: 0.8, LS: 0.72, GM: 0.58 },
  },
  {
    id: "biomed",
    face: 18,
    name: "生物医学与健康智能",
    acmL1: "APP",
    acmL2: "Life and medical sciences",
    prediger: { x: 0.5, y: 0.25 },
    anchors: { TF: 0.72, CH: 0.75, EC: 0.62, SE: 0.55, SV: 0.95, AU: 0.62, LS: 0.52, GM: 0.42 },
  },
  {
    id: "remote",
    face: 19,
    name: "遥感与空间信息",
    acmL1: "APP",
    acmL2: "Earth & atmospheric / Geospatial computing",
    prediger: { x: -0.25, y: -0.35 },
    anchors: { TF: 0.75, CH: 0.68, EC: 0.55, SE: 0.65, SV: 0.75, AU: 0.58, LS: 0.55, GM: 0.42 },
  },
  {
    id: "optimize",
    face: 20,
    name: "优化与运筹决策",
    acmL1: "THEORY",
    acmL2: "Mathematical optimization / Decision theory",
    prediger: { x: -0.45, y: 0.75 },
    anchors: { TF: 0.8, CH: 0.88, EC: 0.45, SE: 0.52, SV: 0.52, AU: 0.72, LS: 0.62, GM: 0.58 },
  },
] as const;

export const DIRECTION_MODEL_BY_ID: ReadonlyMap<string, DirectionModelSpec> = new Map(
  DIRECTION_MODELS.map((spec) => [spec.id, spec]),
);

/**
 * ACM CCS 跨一级大类强关联邻接对（双向对称，相似度 = 0.30）。
 * 对应方案书 §3.2。
 */
export const ACM_CROSS_L1_PAIRS: ReadonlyArray<readonly [AcmTopCategory, AcmTopCategory]> = [
  ["CM", "APP"],
  ["CM", "IS"],
  ["CM", "THEORY"],
  ["CSO", "HW"],
  ["CSO", "NET"],
  ["SE", "IS"],
  ["SE", "HCC"],
  ["SE", "SEC"],
];

/** 方向级补充跨大类强关联对（双向对称，相似度 = 0.30） */
export const EXTRA_ADJACENT_DIRECTION_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["hci", "graphics"],
  ["hci", "multimodal"],
];

/** Saaty 随机一致性指标 RI 表（阶数 1–10） */
export const AHP_RI_TABLE: Readonly<Record<number, number>> = {
  1: 0,
  2: 0,
  3: 0.58,
  4: 0.9,
  5: 1.12,
  6: 1.24,
  7: 1.32,
  8: 1.41,
  9: 1.45,
  10: 1.49,
};

/** 顶层 4 准则 AHP 判断矩阵 [S1 兴趣, S2 8锚, S3 ACM领域, S4 招募可达性] */
export const AHP_TOP_MATRIX: readonly (readonly number[])[] = [
  [1, 1, 2, 5],
  [1, 1, 2, 5],
  [1 / 2, 1 / 2, 1, 3],
  [1 / 5, 1 / 5, 1 / 3, 1],
];

/** 冷探索 / 单方向锁面 3 准则 AHP 判断矩阵 [S1 兴趣, S2 8锚, S4 招募可达性] */
export const AHP_COLD_MATRIX: readonly (readonly number[])[] = [
  [1, 1, 5],
  [1, 1, 5],
  [1 / 5, 1 / 5, 1],
];

/**
 * 施恩 8 锚内部三梯队 AHP 判断矩阵 [TF, CH, EC, SE, SV, AU, LS, GM]
 * 第一梯队:第二梯队 = 2，第一梯队:第三梯队 = 4，第二梯队:第三梯队 = 2。
 */
export const AHP_ANCHOR_MATRIX: readonly (readonly number[])[] = (() => {
  const tierScale: Record<1 | 2 | 3, number> = { 1: 4, 2: 2, 3: 1 };
  return SCHEIN_ANCHOR_KEYS.map((rowKey) =>
    SCHEIN_ANCHOR_KEYS.map((colKey) => {
      const a = tierScale[SCHEIN_ANCHOR_META[rowKey].tier];
      const b = tierScale[SCHEIN_ANCHOR_META[colKey].tier];
      return a / b;
    }),
  );
})();

/**
 * 使用幂法精确求解 AHP 正互反判断矩阵的主特征向量权重，并计算 CI / CR 一致性检验指标。
 */
export function computeAhpWeights(
  matrix: readonly (readonly number[])[],
  riOverride?: number,
): AhpResult {
  const n = matrix.length;
  if (n === 0 || matrix.some((row) => row.length !== n)) {
    throw new Error("AHP 判断矩阵必须为非空方阵");
  }

  let weights = Array.from({ length: n }, () => 1 / n);
  for (let iter = 0; iter < 200; iter += 1) {
    const next = Array.from({ length: n }, () => 0);
    for (let i = 0; i < n; i += 1) {
      let acc = 0;
      for (let j = 0; j < n; j += 1) {
        acc += matrix[i][j] * weights[j];
      }
      next[i] = acc;
    }
    const sum = next.reduce((acc, value) => acc + value, 0);
    weights = next.map((value) => value / sum);
  }

  let lambdaSum = 0;
  for (let i = 0; i < n; i += 1) {
    let aw = 0;
    for (let j = 0; j < n; j += 1) {
      aw += matrix[i][j] * weights[j];
    }
    lambdaSum += aw / weights[i];
  }
  const lambdaMax = lambdaSum / n;
  const ci = n <= 1 ? 0 : Math.max(0, (lambdaMax - n) / (n - 1));
  const ri = riOverride ?? AHP_RI_TABLE[n] ?? 1.49;
  const cr = ri === 0 ? 0 : ci / ri;

  return {
    weights,
    lambdaMax,
    ci,
    ri,
    cr,
    consistent: cr < 0.1,
  };
}

/** 预计算的只读 AHP 权重实例（程序运行时使用双精度浮点） */
export const PRESET_AHP_TOP = computeAhpWeights(AHP_TOP_MATRIX);
export const PRESET_AHP_COLD = computeAhpWeights(AHP_COLD_MATRIX);
export const PRESET_AHP_ANCHOR = computeAhpWeights(AHP_ANCHOR_MATRIX);

export const MATCHING_CONSTANTS = {
  /** Prediger 2D 高斯径向衰减带宽 */
  PREDIGER_SIGMA: 1.15,
  /** 数值稳定性防除零常数 */
  EPSILON: 1e-8,
  /** 大三年级命中「欢迎大二/大三提前进组」的 S4 软增益 */
  JUNIOR_EARLY_WELCOME_BOOST: 0.08,
  /** D20 灵感暴击池契合度区间 */
  INSPIRATION_MIN_SCORE: 65,
  INSPIRATION_MAX_SCORE: 85,
  /** 合规免责文案（R1/R3/R4） */
  COMPLIANCE_DISCLAIMER:
    "契合度仅反映当前个人画像与公开研究方向的匹配程度，不代表导师评价或排名；名额与正式毕设课题以学院平台及导师回复为准。",
} as const;
