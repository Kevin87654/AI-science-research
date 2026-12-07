import type {
  DirectionPreference,
  PredigerCoord,
  PredigerQuadrantId,
  ScheinAnchorKey,
  ScheinAnchorVector,
} from "../../../contracts/matching-model.ts";

/** 学术与产品设计背书条目（用于前端「设计依据」透明展示） */
export interface AcademicReferenceItem {
  id: string;
  citation: string;
  topic: string;
  coreFinding: string;
  designApplication: string;
}

/** 单个「计院微实验室」代表性方向工位的静态蓝图元数据 */
export interface MicroLabStationMeta {
  id: string;
  /** 展示编号：L1 ~ L8 */
  code: string;
  /** 严格对应 `DIRECTION_MODELS` 的 20 方向标准 ID */
  directionId: string;
  quadrantId: PredigerQuadrantId;
  /** Phase 1 首批上线 / Phase 2 扩展补齐 */
  phase: 1 | 2;
  /** 当前工程状态：Phase 1A 阶段交互沙盒为蓝图待开发，评分与白盒引擎已上线 */
  sandboxStatus: "planned";
  title: string;
  tagline: string;
  /** 真实工作形态标签，例如「Canvas 像素计算」「真实 Code Review」 */
  workArtifactTag: string;
  durationLabel: string;
  /** 真实计软科研/工程背景描述 */
  scenario: string;
  /** 计划实现的 3 步真工作交互预览 */
  blueprintSteps: readonly string[];
  /** 零受挫参考思路示例 */
  referenceHint: string;
  /** 本工位借鉴的文献/标杆简注 */
  academicBasis: string;
}

/** 由多个工位 1~10 分白盒推断出的整体画像结果 */
export interface MicroLabInferenceResult {
  ratedCount: number;
  prediger: PredigerCoord;
  /** 相对 0.5 基准的 8 锚偏移量（直接喂给 ProfileSourceContribution.anchorDeltas） */
  anchorDeltas: Record<ScheinAnchorKey, number>;
  /** 还原后的 [0.08, 0.92] 8 锚画像 */
  anchors: ScheinAnchorVector;
  preferredDirections: DirectionPreference[];
}

/** 单工位白盒结算拆解（直接驱动结算卡展示） */
export interface MicroLabStationImpact {
  stationId: string;
  directionId: string;
  score: number;
  unfamiliarButCurious: boolean;
  /** 原始中心化偏好 [-1, 1] */
  rawAffinity: number;
  /** 经 UCI 2024 不熟保护 + 非对称推离后的有效系数 [-0.45, 1] */
  effectiveWeight: number;
  /** 是否触发了 UCI 2024「不熟但想学」防误扣分保护 */
  curiousProtected: boolean;
  /** 该工位对微实验室画像的边际坐标贡献 */
  marginalPrediger: PredigerCoord;
  /** 边际变动幅度最大的前 3 个职业锚 */
  topAnchorDeltas: Array<{ key: ScheinAnchorKey; delta: number }>;
  /** 该方向是否被写入意向方向列表 */
  addedToPreferred: boolean;
}

/** 王权抉择卡与计院微实验室的双源交叉验证洞察 */
export interface CrossModalInsight {
  kind: "aligned" | "contrast";
  headline: string;
  detail: string;
}
