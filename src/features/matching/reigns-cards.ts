/**
 * C0–C10 的固定卡组内容（按《王权抉择卡玩法设计方案（初版）》§3）。
 *
 * 数值来自方案里的初版结构表：第一幕「右滑心动」给 ±0.20~0.22、「左滑无感」只轻退
 * ±0.05~0.06；第二幕用「一升一降」制造 8 锚的波峰波谷。文案按卡片情景做了可读化
 * 收敛，后续还可由产品逐张精修，但效果值已与方案表对齐。
 *
 * C11/C12 是终局动态卡，不在这里：它们依赖前 11 张的实时匹配结果，在 reigns-session.ts 里生成。
 */
import type { DeckCard } from "./reigns-deck.ts";

export const ACT_LABEL: Record<DeckCard["act"], string> = {
  intro: "序幕",
  scene: "第一幕",
  dilemma: "第二幕",
  final_pk: "终幕",
};

export const OPENING_CARDS: readonly DeckCard[] = [
  {
    id: "c0",
    act: "intro",
    title: "你现在在哪一程",
    prompt: "学院毕设时间轴亮起——这一届毕设，你现在处于什么阶段？",
    left: {
      label: "大三探路",
      detail: "早点了解方向、攒竞赛/进组",
      effect: { setGrade: "junior" },
      previewMeters: [],
    },
    right: {
      label: "大四冲刺",
      detail: "马上选导师、定开题",
      effect: { setGrade: "senior" },
      previewMeters: [],
    },
  },
  {
    id: "c1",
    act: "scene",
    title: "工位日常 · 性能",
    prompt: "盯着性能分析图，把一套高并发/网络服务的卡顿延迟压低 10 倍。",
    left: {
      label: "不太感冒",
      detail: "更想做人相关的事",
      effect: { predigerDelta: { x: 0.06, y: 0.05 } },
      previewMeters: ["craft", "explore"],
    },
    right: {
      label: "想试试",
      detail: "就喜欢把延迟按下去",
      effect: { predigerDelta: { x: -0.22, y: -0.2 }, anchorDelta: { TF: 0.1, SE: 0.08 } },
      previewMeters: ["hardcore", "steady"],
    },
  },
  {
    id: "c2",
    act: "scene",
    title: "工位日常 · 算法",
    prompt: "在白板上推导算法逻辑，看仿真机器人或模型按你改的策略跑起来。",
    left: {
      label: "不太感冒",
      detail: "对推公式没耐心",
      effect: { predigerDelta: { x: 0.06, y: -0.06 } },
      previewMeters: ["craft", "steady"],
    },
    right: {
      label: "想试试",
      detail: "喜欢调策略看它跑",
      effect: { predigerDelta: { x: -0.22, y: 0.22 }, anchorDelta: { CH: 0.1, TF: 0.08 } },
      previewMeters: ["explore", "hardcore"],
    },
  },
  {
    id: "c3",
    act: "scene",
    title: "工位日常 · 造物",
    prompt: "结合大模型或 3D 视觉，从 0 做出一个大家抢着上手玩的交互 Demo。",
    left: {
      label: "不太感冒",
      detail: "不想折腾界面和动画",
      effect: { predigerDelta: { x: -0.06, y: -0.06 } },
      previewMeters: ["hardcore", "steady"],
    },
    right: {
      label: "想试试",
      detail: "想做出能演示的东西",
      effect: { predigerDelta: { x: 0.22, y: 0.22 }, anchorDelta: { EC: 0.12, AU: 0.08 } },
      previewMeters: ["craft", "explore"],
    },
  },
  {
    id: "c4",
    act: "scene",
    title: "工位日常 · 落地",
    prompt: "搭一套在医院、校园或企业里真能跑起来的系统，帮具体的人省时间。",
    left: {
      label: "不太感冒",
      detail: "不想处理真实业务",
      effect: { predigerDelta: { x: -0.06, y: 0.05 } },
      previewMeters: ["hardcore", "explore"],
    },
    right: {
      label: "想试试",
      detail: "想让系统真的被人用起来",
      effect: { predigerDelta: { x: 0.22, y: -0.2 }, anchorDelta: { SV: 0.12, SE: 0.08, GM: 0.06 } },
      previewMeters: ["craft", "steady"],
    },
  },
  {
    id: "c5",
    act: "dilemma",
    title: "开题前夜 · 稳妥 vs 前沿",
    prompt: "开题前夜，桌上摆着两个完全不同风格的方向。",
    left: {
      label: "成熟稳健",
      detail: "开源基线齐、资料多，稳过开题",
      effect: { anchorDelta: { SE: 0.24, LS: 0.08, CH: -0.18 }, predigerDelta: { y: -0.22 } },
      previewMeters: ["steady"],
    },
    right: {
      label: "前沿攻坚",
      detail: "没人做过的新问题，成了能发论文",
      effect: { anchorDelta: { CH: 0.24, TF: 0.08, SE: -0.18 }, predigerDelta: { y: 0.22 } },
      previewMeters: ["explore"],
    },
  },
  {
    id: "c6",
    act: "dilemma",
    title: "最后两周 · 技术 vs 造物",
    prompt: "离答辩还剩两周，最后一点精力你决定砸在哪？",
    left: {
      label: "死磕底层",
      detail: "再提 2 个点精度、压 10% 耗时",
      effect: { anchorDelta: { TF: 0.24, CH: 0.08, EC: -0.16 }, predigerDelta: { x: -0.2 } },
      previewMeters: ["hardcore"],
    },
    right: {
      label: "打磨作品",
      detail: "做好界面与交互演示，让评委一眼看懂",
      effect: { anchorDelta: { EC: 0.24, SV: 0.08, TF: -0.14 }, predigerDelta: { x: 0.2 } },
      previewMeters: ["craft"],
    },
  },
  {
    id: "c7",
    act: "dilemma",
    title: "秋招撞科研 · 节奏 vs 投入",
    prompt: "秋招面试、考研冲刺撞上了课题组每周硬核推进。",
    left: {
      label: "节奏可控",
      detail: "普通电脑可跑、进度能拆分的轻量路线",
      effect: { anchorDelta: { LS: 0.28, SE: 0.1, CH: -0.16 }, predigerDelta: { y: -0.12 } },
      previewMeters: ["steady"],
    },
    right: {
      label: "全力投入",
      detail: "泡实验室抢算力，毕设干票大的",
      effect: { anchorDelta: { CH: 0.22, TF: 0.14, LS: -0.26 }, predigerDelta: { y: 0.16 } },
      previewMeters: ["explore", "hardcore"],
    },
  },
  {
    id: "c8",
    act: "dilemma",
    title: "任务书 · 蓝图 vs 自由",
    prompt: "拿到任务书后，你更享受哪种推进方式？",
    left: {
      label: "清晰蓝图",
      detail: "需求明确、模块分工清楚，步步为营",
      effect: { anchorDelta: { SE: 0.16, GM: 0.2, AU: -0.18 }, predigerDelta: { y: -0.14 } },
      previewMeters: ["steady"],
    },
    right: {
      label: "自由探索",
      detail: "给个大方向，自己挖子问题、自由试错",
      effect: { anchorDelta: { AU: 0.26, EC: 0.1, SE: -0.12, GM: -0.1 }, predigerDelta: { y: 0.14 } },
      previewMeters: ["explore", "craft"],
    },
  },
  {
    id: "c9",
    act: "dilemma",
    title: "凌晨两点 · 极客 vs 温度",
    prompt: "深夜两点终于跑通代码，哪种瞬间最让你有成就感？",
    left: {
      label: "硬核突破",
      detail: "攻克复杂协议、芯片调度或安全攻防",
      effect: { anchorDelta: { TF: 0.2, AU: 0.1, SV: -0.16 }, predigerDelta: { x: -0.2 } },
      previewMeters: ["hardcore"],
    },
    right: {
      label: "帮到真人",
      detail: "医疗诊断、隐私保护或无障碍体验",
      effect: { anchorDelta: { SV: 0.26, EC: 0.1, TF: -0.1 }, predigerDelta: { x: 0.2 } },
      previewMeters: ["craft"],
    },
  },
  {
    id: "c10",
    act: "dilemma",
    title: "复杂系统 · 专家 vs 统筹",
    prompt: "如果要做一套复杂工程系统，你最先认领哪个角色？",
    left: {
      label: "单核专家",
      detail: "专注最硬核的算法/引擎，不管外围业务",
      effect: { anchorDelta: { TF: 0.18, AU: 0.12, GM: -0.2 }, predigerDelta: { x: -0.14 } },
      previewMeters: ["hardcore"],
    },
    right: {
      label: "全局统筹",
      detail: "梳理业务流、接口协议与多模块协同",
      effect: { anchorDelta: { GM: 0.26, SE: 0.1, TF: -0.1 }, predigerDelta: { x: 0.14, y: -0.14 } },
      previewMeters: ["steady"],
    },
  },
];

/** 固定卡组之后的终局动态卡数量。 */
export const FINAL_PK_COUNT = 2;
export const TOTAL_CARDS = OPENING_CARDS.length + FINAL_PK_COUNT;
