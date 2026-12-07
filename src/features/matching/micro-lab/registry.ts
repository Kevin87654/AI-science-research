/**
 * 「计院微实验室」8 个代表性锚点工位注册表与学术设计背书常量。
 *
 * 严格遵循《计院微实验室（方向微体验）与多源权重融合设计方案书》v1.1 §二、§三、§六：
 * - 4 个 Prediger 象限 × 每象限 2 个锚点方向 = 8 个工位；
 * - 全部 `directionId` 100% 锚定 `model-config.ts` 的官方 `DIRECTION_MODELS`，零额外魔法坐标；
 * - 全部采用「真工作切片」理念，拒绝虚假积木隐喻与考试扣分制。
 */
import type { AcademicReferenceItem, MicroLabStationMeta } from "./types.ts";

export const MICRO_LAB_SOURCE_ID = "direction-lab";

export const ACADEMIC_REFERENCES: readonly AcademicReferenceItem[] = [
  {
    id: "hewner-2011",
    citation: "Hewner (ICER 2011)",
    topic: "计算机本科生选方向认知研究",
    coreFinding: "访谈发现学生极易拿单门基础课的枯燥体验误判整个研究方向，缺乏可比较的具体任务感知。",
    designApplication: "放弃抽象方向词罗列，按 4 象限精选 8 个锚点方向，提供 30–60 秒真实工作微切片。",
  },
  {
    id: "uci-2024",
    citation: "UCI 2024 (CCSC SW2024)",
    topic: "学生—计算机毕设项目匹配",
    coreFinding: "必须将学生的「技术兴趣（想不想做）」与「当前熟练度（做过多少）」拆开采集，避免低经验被误判为低兴趣。",
    designApplication: "在 1–10 分喜好评分旁设立「目前还不熟，但很想学」保护开关，勾选后自动屏蔽负向推离。",
  },
  {
    id: "hidi-renninger-2006",
    citation: "Hidi & Renninger (2006)",
    topic: "兴趣发展四阶段模型",
    coreFinding: "稳定个体兴趣始于低门槛互动触发的「情境兴趣」，经亲身动手后再转化为持续探索意愿。",
    designApplication: "以轻量浏览器原生微工作台先激发情境兴趣，再由学生自我反思打分并汇入多源画像。",
  },
  {
    id: "okeefe-dweck-2018",
    citation: "O’Keefe, Dweck & Walton (2018)",
    topic: "兴趣可培养性研究 (Psych. Science)",
    coreFinding: "首次尝试即遭遇挫折与评判会迅速熄灭探索兴趣，强化“天生不适合”的固定观念。",
    designApplication: "全程零考试、零对错扣分、随时可看参考思路，只采集用户主观喜好分作为唯一模型输入。",
  },
  {
    id: "authentic-work-benchmarks",
    citation: "Forage · Teachable Machine · Turing Complete · Datawhale",
    topic: "真实学科动作微体验标杆",
    coreFinding: "让交互规则本身就是真实学科动作（代码评审、像素滤波、日志审计、调度排程），而非套皮小游戏。",
    designApplication: "8 个工位均规划为浏览器原生微型工程/科研控制台，兼顾零门槛与计算机专业真实感。",
  },
];

export const MICRO_LAB_STATIONS: readonly MicroLabStationMeta[] = [
  // ---- Q1：创意交互与前沿应用区（People × Ideas） ----
  {
    id: "lab-nlp-rag",
    code: "L1",
    directionId: "nlp",
    quadrantId: "Q1_creative_app",
    phase: 1,
    sandboxStatus: "planned",
    title: "Prompt 与 RAG 幻觉排雷台",
    tagline: "给正在胡编学院截止日期的问答模型加上引用约束与拒答边界",
    workArtifactTag: "RAG 溯源与指令调校",
    durationLabel: "约 45 秒",
    scenario:
      "学院毕设问答助手正在把不存在的查重阈值与开题日期编进回答里。你需要像 NLP/知识工程研究者一样，对照真实检索原文调校约束策略，让模型输出可核验、不瞎编。",
    blueprintSteps: [
      "对照左侧 3 段学院真实规章检索片段，找出右侧回答中无中生有的幻觉句子",
      "勾选组合 3 项真实 Prompt 约束（仅依上下文作答 / 强制标注出处 / 缺失时诚实拒答）",
      "点击「验证生成」实时对比改前瞎编与改后带引用的精准输出",
    ],
    referenceHint: "先对比原文是否提过查重阈值，优先打开「资料缺失时明确拒答」与「出处引用约束」。",
    academicBasis: "参考圣安德鲁斯大学导师匹配研究与 RAG 可信引用溯源任务",
  },
  {
    id: "lab-hci-audit",
    code: "L2",
    directionId: "hci",
    quadrantId: "Q1_creative_app",
    phase: 2,
    sandboxStatus: "planned",
    title: "反人类界面可用性诊断",
    tagline: "拆解一份糟心的校园表单，像 HCI 研究员一样重构顺滑体验",
    workArtifactTag: "可用性启发式评估",
    durationLabel: "约 45 秒",
    scenario:
      "校园报修与选课表单经常因为缺少状态反馈、按钮层级混淆和容错缺失让人血压飙升。体验人机交互方向如何定位可用性坏味道并用数据验证改版收益。",
    blueprintSteps: [
      "浏览一份藏有 4 处经典可用性缺陷的校园表单原型",
      "点击标出最影响完成任务的坏味道（如无必填提示、报错不指位置、主次按钮颠倒）",
      "实时切换查看重构后的清晰界面，对比操作步数与误触风险下降幅度",
    ],
    referenceHint: "聚焦尼尔森十大可用性原则：系统状态可见性、防错设计、清晰错误恢复。",
    academicBasis: "参考 Brinda 计算机兴趣具体活动拆分与 HCI 启发式评估流程",
  },

  // ---- Q2：硬核算法与前沿攻坚区（Things × Ideas） ----
  {
    id: "lab-vision-filter",
    code: "L3",
    directionId: "vision",
    quadrantId: "Q2_hardcore_algo",
    phase: 1,
    sandboxStatus: "planned",
    title: "Canvas 实时图像滤波实验室",
    tagline: "亲手跑 2D 像素卷积核与阈值分割，把雪花噪点图抠出清晰轮廓",
    workArtifactTag: "Canvas 真像素卷积",
    durationLabel: "约 45 秒",
    scenario:
      "面对一张布满椒盐与高斯噪点的工业/医学灰度图像，计算机视觉的第一步往往是图像预处理与边缘特征提取。直接在浏览器像素矩阵上感受调参的直观变化。",
    blueprintSteps: [
      "观察原始含噪图像与右侧实时输出画布及灰度直方图",
      "切换 3×3 / 5×5 去噪滤波核、Sobel 边缘检测算子与二值化分割模式",
      "拖动阈值滑块并切换不同测试图像，感受算法鲁棒性与泛化权衡",
    ],
    referenceHint: "先用 3×3 平滑核压住背景噪点，再开 Sobel 边缘或调节二值化阈值观察主体轮廓。",
    academicBasis: "借鉴 Google Teachable Machine 零门槛可视化即时反馈思路",
  },
  {
    id: "lab-optimize-astar",
    code: "L4",
    directionId: "optimize",
    quadrantId: "Q2_hardcore_algo",
    phase: 2,
    sandboxStatus: "planned",
    title: "A* 与 Dijkstra 路径规划沙盒",
    tagline: "在 10×10 栅格地图上摆障碍、调启发权重，直观对比搜索效率与最优解",
    workArtifactTag: "真实路径搜索可视化",
    durationLabel: "约 50 秒",
    scenario:
      "运筹优化与具身规划的核心是在“搜索速度”与“全局最优”之间做数学权衡。通过真实图搜索动画感受启发函数如何剪枝提速。",
    blueprintSteps: [
      "在 10×10 栅格地图上随手放置障碍墙与高代价拥堵区",
      "在 BFS、Dijkstra 与 A*（可调启发系数）之间切换运行搜索动画",
      "横向对比已探索节点数与最终路径总代价，体会算法剪枝威力",
    ],
    referenceHint: "尝试增大 A* 启发权重，观察搜索节点大幅减少但路径可能不再严格最短的现象。",
    academicBasis: "借鉴 Turing Complete「规则即学科动作」可视化交互理念",
  },

  // ---- Q3：底层架构与系统工程区（Things × Data） ----
  {
    id: "lab-security-sql",
    code: "L5",
    directionId: "security",
    quadrantId: "Q3_system_infra",
    phase: 1,
    sandboxStatus: "planned",
    title: "HTTP 日志与 SQL 注入审计台",
    tagline: "从 5 条服务器请求日志里揪出攻击载荷，用参数化查询堵死漏洞",
    workArtifactTag: "真实日志与漏洞审计",
    durationLabel: "约 45 秒",
    scenario:
      "教务测试接口凌晨触发异常查询告警。像安全研究员一样阅读真实 HTTP 请求日志、识别 SQL 注入与越权遍历报文，并验证修复方案能否挡住攻击回放。",
    blueprintSteps: [
      "在等宽日志终端中排查 5 条带 IP 与 Query 参数的真实请求记录",
      "定位藏有 `' OR '1'='1` 永真注入或越权遍历学号的异常报文",
      "对比字符串黑名单与参数化预编译查询修复方案，点击回放查看拦截结果",
    ],
    referenceHint: "重点看参数里出现单引号与 SQL 关键字的请求，生产防护应选参数化预编译而非简单过滤。",
    academicBasis: "参考深大计软网络安全方向实际攻防审计工作切片",
  },
  {
    id: "lab-hpc-parallel",
    code: "L6",
    directionId: "hpc",
    quadrantId: "Q3_system_infra",
    phase: 2,
    sandboxStatus: "planned",
    title: "多核并行泳道与加速比调度",
    tagline: "把 6 个带依赖的耗时计算任务排进 4 核泳道，亲手抠出最高加速比",
    workArtifactTag: "并行调度与阿姆达尔定律",
    durationLabel: "约 50 秒",
    scenario:
      "高性能计算与并行分布式系统每天都在与负载均衡和串行瓶颈搏斗。体验如何拆分任务流水线、压低总耗时并实时计算真实 Speedup。",
    blueprintSteps: [
      "查看 6 个带计算耗时与前置依赖关系的任务在单核下的串行总时长",
      "将可并行任务分配至 4 核泳道，避开依赖阻塞与单核长尾木桶效应",
      "实时查看多核总耗时、核心利用率与相对单核的真实加速比",
    ],
    referenceHint: "先把耗时最长的关键路径任务提前排进独立核心，再用短任务填满空闲空隙。",
    academicBasis: "参考深大计软体系结构方向「串并行性能对比」典型课题活动",
  },

  // ---- Q4：业务工程与数据产品区（People × Data） ----
  {
    id: "lab-se-review",
    code: "L7",
    directionId: "se",
    quadrantId: "Q4_product_data",
    phase: 1,
    sandboxStatus: "planned",
    title: "线上 Bug Code Review 排障",
    tagline: "评审 14 行真实选课报名代码，修掉并发超卖隐患让 3 条单测全绿",
    workArtifactTag: "真实 Code Review & 单测",
    durationLabel: "约 45 秒",
    scenario:
      "毕设选题系统上线前 QA 报出缺陷：剩余名额仅 1 人或学生连点两次时出现超卖与重复报名。像软件工程师一样做代码评审并跑通测试套件。",
    blueprintSteps: [
      "阅读 14 行带行号的 TypeScript 业务逻辑与右侧 2 条红色失败单元测试",
      "点击指出边界条件写错与缺少防重校验的两处缺陷代码行并选用修复补丁",
      "点击「运行测试」，实时看到 3 条单元测试全部转为 PASS 绿灯",
    ],
    referenceHint: "先对比失败用例的期望名额与实际返回值，检查 `>= 0` 边界与已报名名单去重。",
    academicBasis: "直接借鉴 Forage Datacom 软件开发真实缺陷排查微任务模式",
  },
  {
    id: "lab-recsys-rank",
    code: "L8",
    directionId: "recsys",
    quadrantId: "Q4_product_data",
    phase: 2,
    sandboxStatus: "planned",
    title: "首页信息流精排公式调校器",
    tagline: "拉动相关性、热度惩罚与多样性系数，亲眼打破校园推荐的信息茧房",
    workArtifactTag: "真实精排打分公式",
    durationLabel: "约 45 秒",
    scenario:
      "推荐系统不只是玄学调参，而是要在点击率、新颖度与内容多样性之间做可量化的公式权衡。亲手调校排序系数，观察信息流实时重排。",
    blueprintSteps: [
      "查看 6 条校园讲座与课程样本（含标题党爆款、冷门高匹配好课、同质内容）",
      "拖动相关性权重、热度衰减与同类多样性打散三个真实精排系数滑块",
      "实时观察推荐列表排序与右侧覆盖率/满意度指标同步变化",
    ],
    referenceHint: "试着把热度权重拉满看看信息茧房，再适度提高多样性打散观察冷门好课浮出水面。",
    academicBasis: "借鉴 Datawhale 数据建模评估与推荐系统可解释排序实践",
  },
];

export const MICRO_LAB_STATION_BY_ID: ReadonlyMap<string, MicroLabStationMeta> = new Map(
  MICRO_LAB_STATIONS.map((station) => [station.id, station]),
);
