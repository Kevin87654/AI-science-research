import { MATCH_DIRECTIONS } from "./interest-directions.ts";

export const ATTRIBUTES = [
  { key: "logic", name: "逻辑", description: "拆问题、比较方案" },
  { key: "insight", name: "洞察", description: "从数据里找规律" },
  { key: "imagine", name: "想象", description: "用图像和空间表达" },
  { key: "language", name: "语言", description: "组织文本和知识" },
  { key: "build", name: "构建", description: "搭建系统和设备" },
  { key: "guard", name: "守护", description: "保护隐私和数据" },
] as const;

type Attribute = (typeof ATTRIBUTES)[number]["key"];
type Points = Record<Attribute, number>;
type QuestId = "data" | "story" | "privacy";

interface QuestStep {
  reward: Attribute;
  instruction: string;
  options: readonly string[];
  solution: readonly string[];
  unordered?: boolean;
}

interface Quest {
  id: QuestId;
  name: string;
  steps: readonly [QuestStep, QuestStep];
}

export const INTEREST_QUESTS: readonly Quest[] = [
  {
    id: "data",
    name: "数据侦探",
    steps: [
      {
        instruction: "修复教室人数传感器。点掉读数序列中突然跳变的一项。",
        options: ["11", "12", "98", "13", "14"],
        solution: ["98"],
        reward: "insight",
      },
      {
        instruction: "门禁记录显示人数每分钟多 1 人。补全 8 → 9 → ？ → 11。",
        options: ["7", "10", "12"],
        solution: ["10"],
        reward: "logic",
      },
    ],
  },
  {
    id: "story",
    name: "分镜剪辑台",
    steps: [
      {
        instruction: "把素材依次接进分镜。先交代地点，再发现异样，最后展示结果。",
        options: ["灯光恢复", "走进实验楼", "模型突然停机"],
        solution: ["走进实验楼", "模型突然停机", "灯光恢复"],
        reward: "imagine",
      },
      {
        instruction: "按人物、行动、结果的顺序拼一条片尾字幕。",
        options: ["恢复运行", "排查电路", "实验小队"],
        solution: ["实验小队", "排查电路", "恢复运行"],
        reward: "language",
      },
    ],
  },
  {
    id: "privacy",
    name: "隐私修补站",
    steps: [
      {
        instruction: "地图只需展示教室和空座数。点掉公开表中能标识个人的字段。",
        options: ["学号", "教室编号", "姓名", "空座数"],
        solution: ["学号", "姓名"],
        unordered: true,
        reward: "guard",
      },
      {
        instruction: "从读取原始表开始，搭好一条只向公众发布汇总数据的流程。",
        options: ["发布教室汇总", "读取原始表", "移除身份字段"],
        solution: ["读取原始表", "移除身份字段", "发布教室汇总"],
        reward: "build",
      },
    ],
  },
];

export const FREE_POINT_LIMIT = 6;
export const QUEST_LIMIT = 2;
const ZERO_POINTS: Points = { logic: 0, insight: 0, imagine: 0, language: 0, build: 0, guard: 0 };

interface QuestRun {
  completed: number;
  placed: readonly string[];
}

export interface InterestBuild {
  free: Points;
  runs: Record<QuestId, QuestRun>;
}

export const INITIAL_INTEREST_BUILD: InterestBuild = {
  free: ZERO_POINTS,
  runs: {
    data: { completed: 0, placed: [] },
    story: { completed: 0, placed: [] },
    privacy: { completed: 0, placed: [] },
  },
};

function total(points: Points) {
  return Object.values(points).reduce((sum, count) => sum + count, 0);
}

export function remainingInterestPoints(build: InterestBuild) {
  return FREE_POINT_LIMIT - total(build.free);
}

export function adjustInterestPoint(build: InterestBuild, key: Attribute, delta: 1 | -1): InterestBuild {
  const value = build.free[key] + delta;
  if (value < 0 || (delta === 1 && remainingInterestPoints(build) === 0)) return build;
  return { ...build, free: { ...build.free, [key]: value } };
}

export function canEnterQuest(build: InterestBuild, id: QuestId) {
  const cleared = Object.values(build.runs).filter((run) => run.completed > 0).length;
  return build.runs[id].completed > 0 ||
    ((total(build.free) > 0 || cleared > 0) && cleared < QUEST_LIMIT);
}

export function playQuestMove(build: InterestBuild, quest: Quest, option: string) {
  const run = build.runs[quest.id];
  const step = quest.steps[run.completed];
  if (!step || !canEnterQuest(build, quest.id) || !step.options.includes(option) || run.placed.includes(option)) {
    return { build, outcome: "ignored" } as const;
  }

  const valid = step.unordered ? step.solution.includes(option) : step.solution[run.placed.length] === option;
  if (!valid) return { build, outcome: "retry" } as const;

  const placed = [...run.placed, option];
  const complete = placed.length === step.solution.length;
  return {
    build: {
      ...build,
      runs: {
        ...build.runs,
        [quest.id]: complete ? { completed: run.completed + 1, placed: [] } : { ...run, placed },
      },
    },
    outcome: complete ? "cleared" : "placed",
  } as const;
}

export function questRewardPoints(build: InterestBuild): Points {
  const rewards = { ...ZERO_POINTS };
  for (const quest of INTEREST_QUESTS) {
    for (const step of quest.steps.slice(0, build.runs[quest.id].completed)) {
      rewards[step.reward]++;
    }
  }
  return rewards;
}

// 与 D20 的骰面顺序对应。每行的六维权重相加为 6，便于比较不同方向。
export const DIRECTION_WEIGHTS = [
  [1, 0, 4, 0, 1, 0], // 计算机图形学与可视计算
  [1, 1, 4, 0, 0, 0], // 计算机视觉与图像处理
  [0, 0, 3, 3, 0, 0], // 多模态与大模型
  [0, 1, 0, 5, 0, 0], // 自然语言处理与知识工程
  [3, 3, 0, 0, 0, 0], // 机器学习与数据挖掘
  [1, 4, 0, 1, 0, 0], // 推荐系统
  [4, 1, 1, 0, 0, 0], // 人工智能与智能计算
  [0, 0, 3, 0, 3, 0], // 具身智能与机器人
  [2, 0, 0, 0, 4, 0], // 智能芯片与嵌入式系统
  [3, 0, 0, 0, 3, 0], // 高性能计算与并行分布式
  [0, 1, 0, 0, 4, 1], // 云计算与边缘计算
  [1, 0, 0, 0, 5, 0], // 计算机网络与通信
  [0, 0, 1, 0, 4, 1], // 无线网络与移动计算
  [0, 0, 0, 0, 1, 5], // 网络安全与隐私
  [1, 0, 0, 1, 4, 0], // 软件工程与服务计算
  [0, 3, 0, 0, 2, 1], // 数据库与数据管理
  [0, 0, 3, 2, 1, 0], // 人机交互与多媒体
  [0, 4, 1, 0, 0, 1], // 生物医学与健康智能
  [0, 3, 3, 0, 0, 0], // 遥感与空间信息
  [5, 1, 0, 0, 0, 0], // 优化与运筹决策
] as const;

export function rankInterestDirections(build: InterestBuild, limit = 3) {
  const rewards = questRewardPoints(build);
  return MATCH_DIRECTIONS
    .map((direction) => {
      const weights = DIRECTION_WEIGHTS[direction.face - 1];
      const contributions = ATTRIBUTES.map(({ key, name }, index) => {
        const points = build.free[key] + rewards[key];
        return { name, points, weight: points * weights[index] };
      });
      const score = contributions.reduce((sum, entry) => sum + entry.weight, 0);
      const strengths = contributions.filter((entry) => entry.weight > 0).sort((a, b) => b.weight - a.weight).slice(0, 2);
      return { direction, score, strengths };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.direction.face - b.direction.face)
    .slice(0, limit);
}
