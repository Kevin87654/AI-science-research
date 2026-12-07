"use client";

/**
 * 教师资料目录（C 负责）—— 检索、筛选、详情、来源展示。
 *
 * 布局：左侧筛选栏（搜索框 + 按大类折叠的方向复选框 + 本科生开关 + 画像联动），
 *       右侧结果列表（教师卡片）。参照 CSRankings 的「左筛选 / 右结果」范式。
 *
 * ## 三条产品红线在这页上的落点
 *
 * 1. **名额不猜。** 任何一位教师都不显示"还有几个名额"，只显示官网原话的概括
 *    与"须向本人确认"的提示。`recruitment.currentAvailability` 在数据层就恒为 `unknown`。
 * 2. **来源可追溯。** 详情里必须能看到来源标题、链接、**我们核对页面的日期**，
 *    并且明确区分"我们什么时候看的"和"页面什么时候更新的"（后者未知就是未知）。
 * 3. **标签匹配不是评价。** 命中理由必须写明"兴趣 X 与官方方向标签对应"，
 *    并附上免责说明；不做优劣排序、不给出录取概率。
 *
 * ## 与 B 的联动（本轮已接）
 *
 * 页头读 B 的本地画像（`useLocalFlow`），把他的兴趣标签作为检索输入 ——
 * 走的就是契约里约定的那条路：`Profile.interests[].label` → `SearchOptions.interests`。
 * 用户可以关掉这个联动，回到纯手动的检索。
 *
 * ## 本轮重构说明
 *
 * - 左侧方向改为**多选复选框**，但 `SearchOptions.direction` 契约仍是单选。
 *   因此多选过滤在展示层做二次筛选（OR 语义），**不改动契约与 catalog.ts**。
 * - 方向按展示层规则归入大类，仅用于折叠组织；`teacher.directions` 原始数据不变。
 *   若数据里出现新的方向词，会落到「其他方向」，据此调整 GROUP_RULES 即可。
 * - Google Scholar / GitHub 图标为内联 SVG，按 `source.url` 的 hostname 识别，
 *   不引入图标库依赖。
 */
import { useMemo, useState } from "react";
import Link from "next/link";

import type { Catalog, Match } from "@/contracts";
import { useIsClient, useLocalFlow } from "@/features/shared/use-local-flow";
import { allDirections, searchTeachers, sourceFreshness } from "./catalog";

/* -------------------------------------------------------------------------- */
/* 外链图标：按来源链接的域名识别 Scholar / GitHub                              */
/* -------------------------------------------------------------------------- */

type LinkKind = "scholar" | "github";

const GITHUB_PATH =
  "M12 .5C5.73.5.5 5.73.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.34-1.28-1.7-1.28-1.7-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.12 3.05.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.67.8.56A10.99 10.99 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5z";
const SCHOLAR_PATH =
  "M12 3 1 9l11 6 9-4.91V17h2V9L12 3zM5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82z";

function linkKinds(url: string): LinkKind[] {
  const kinds: LinkKind[] = [];
  let hostname = "";
  try {
    hostname = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return kinds;
  }
  if (hostname === "scholar.google.com" || /^scholar\.google\.[a-z.]+$/.test(hostname)) {
    kinds.push("scholar");
  }
  if (hostname === "github.com" || hostname.endsWith(".github.io")) {
    kinds.push("github");
  }
  return kinds;
}

function SourceLinkIcon({ url, kind }: { url: string; kind: LinkKind }) {
  const label = kind === "scholar" ? "Google Scholar" : "GitHub";
  const path = kind === "scholar" ? SCHOLAR_PATH : GITHUB_PATH;

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={`打开来源：${label}`}
      title={`来源：${label}`}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
    >
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
        <path d={path} />
      </svg>
    </a>
  );
}

/* -------------------------------------------------------------------------- */
/* 方向分组：把扁平的官方方向标签折成 CSRankings 式的大类                         */
/* -------------------------------------------------------------------------- */

type DirectionGroup = { label: string; items: string[] };

const GROUP_RULES: { label: string; keywords: string[] }[] = [
  {
    label: "人工智能与数据",
    keywords: [
      "人工智能", "机器学习", "深度学习", "神经网络", "强化学习", "自然语言处理",
      "计算机视觉", "知识图谱", "推荐系统", "数据挖掘", "智能体", "多智能体",
      "大模型", "语音", "机器人", "可信智能", "联邦学习", "博弈", "模式识别",
    ],
  },
  {
    label: "系统与软件",
    keywords: [
      "操作系统", "分布式", "云计算", "软件工程", "体系结构", "并行", "虚拟化",
      "容器", "微服务", "区块链", "数据库", "大数据", "编译", "系统",
    ],
  },
  {
    label: "网络与信息安全",
    keywords: [
      "网络安全", "信息安全", "密码学", "隐私", "通信", "物联网", "移动计算",
      "边缘计算", "无线网络", "网络",
    ],
  },
  {
    label: "理论与基础",
    keywords: ["算法", "理论", "复杂性", "图论", "形式化", "量子", "计算几何", "数理逻辑"],
  },
  {
    label: "图形、视觉与交互",
    keywords: [
      "计算机图形学", "图形", "可视化", "虚拟现实", "增强现实", "人机交互",
      "图像", "视频", "多媒体", "动画",
    ],
  },
  {
    label: "交叉与行业",
    keywords: [
      "生物信息", "医学", "健康", "金融", "教育", "法律", "社会计算", "智慧城市",
      "遥感", "农业", "交叉",
    ],
  },
];

function groupDirections(directions: string[]): DirectionGroup[] {
  const groups = GROUP_RULES.map((rule) => ({ label: rule.label, items: [] as string[] }));
  const other: DirectionGroup = { label: "其他方向", items: [] };
  const seen = new Set<string>();

  for (const direction of directions) {
    if (seen.has(direction)) continue;
    seen.add(direction);
    const lower = direction.toLowerCase();
    const index = GROUP_RULES.findIndex((rule) =>
      rule.keywords.some((keyword) => lower.includes(keyword.toLowerCase())),
    );
    if (index >= 0) groups[index].items.push(direction);
    else other.items.push(direction);
  }

  return [...groups, other].filter((group) => group.items.length > 0);
}

/* -------------------------------------------------------------------------- */
/* 复用小图标                                                                  */
/* -------------------------------------------------------------------------- */

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-open:rotate-90"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function ExternalIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-3 w-3"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4M14 4h6m0 0v6m0-6L10 14" />
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/* 教师卡片                                                                    */
/* -------------------------------------------------------------------------- */

function TeacherCard({
  match,
  open,
  onToggle,
}: {
  match: Match;
  open: boolean;
  onToggle: () => void;
}) {
  const { teacher, matchedTags, reasons, disclaimer } = match;
  const source = teacher.source;
  const badges = linkKinds(source.url);

  return (
    <li className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">
            <span>{teacher.name}</span>
            {badges.map((kind) => (
              <SourceLinkIcon key={kind} url={source.url} kind={kind} />
            ))}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {teacher.college}
            {teacher.title ? ` · ${teacher.title}` : ""}
          </p>
        </div>
        <button
          type="button"
          className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`teacher-detail-${teacher.id}`}
        >
          {open ? "收起" : "查看详情"}
        </button>
      </div>

      <p className="mt-2 text-sm leading-relaxed text-slate-600">{teacher.summary}</p>

      {teacher.directions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {teacher.directions.map((tag) => (
            <span
              key={tag}
              className={
                matchedTags.includes(tag)
                  ? "rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-indigo-300"
                  : "rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600"
              }
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {matchedTags.length > 0 && (
        <p className="mt-2 text-xs leading-relaxed text-slate-700">
          {reasons.join(" ")}
          <span className="ml-1 text-slate-500">{disclaimer}</span>
        </p>
      )}

      <p className="mt-2 text-xs text-slate-500">本科生参与：{teacher.recruitment.note}</p>

      {open && (
        <div id={`teacher-detail-${teacher.id}`} className="mt-4 border-t border-slate-200 pt-4">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <dt className="text-xs font-medium text-slate-500">所属单位</dt>
              <dd className="mt-0.5 text-sm text-slate-800">{teacher.researchUnit}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">公开邮箱</dt>
              <dd className="mt-0.5 break-all text-sm text-slate-800">
                {teacher.publicEmail ?? "官网未公开"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">官网招募说明</dt>
              <dd className="mt-0.5 text-sm text-slate-800">{teacher.recruitment.status}</dd>
            </div>
          </dl>

          {teacher.representativeWorks.length > 0 && (
            <div className="mt-4">
              <h4 className="text-xs font-semibold text-slate-700">代表性成果</h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-slate-700">
                {teacher.representativeWorks.map((work) => (
                  <li key={`${work.title}-${work.year}`}>
                    {work.title}（{work.venue}，{work.year}）
                  </li>
                ))}
              </ul>
            </div>
          )}

          {teacher.editorial.suggestedMajors.length > 0 && (
            <div className="mt-4">
              <h4 className="text-xs font-semibold text-slate-700">
                建议专业（产品编辑建议，非招生条件）
              </h4>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {teacher.editorial.suggestedMajors.map((major) => (
                  <span
                    key={major}
                    className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-600"
                  >
                    {major}
                  </span>
                ))}
              </div>
            </div>
          )}

          {teacher.pendingConfirmation.length > 0 && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs font-semibold text-amber-900">联系前建议自行核实</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-amber-900">
                {teacher.pendingConfirmation.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <h4 className="text-xs font-semibold text-slate-700">来源</h4>
            <p className="mt-1.5 text-sm">
              <a
                href={source.url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
              >
                {source.title}
                <ExternalIcon />
              </a>
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {source.publisher} · 我们核对页面的日期：{source.checkedAt}
              {source.pageUpdatedAt
                ? ` · 页面自身更新日期：${source.pageUpdatedAt}`
                : " · 页面自身更新日期：官网未标明"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">{source.evidenceSummary}</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">{sourceFreshness(source)}</p>
          </div>
        </div>
      )}
    </li>
  );
}

/* -------------------------------------------------------------------------- */
/* 主组件                                                                      */
/* -------------------------------------------------------------------------- */

export function TeacherDirectory({ catalog }: { catalog: Catalog }) {
  const isClient = useIsClient();
  const flow = useLocalFlow();

  const [query, setQuery] = useState("");
  const [selectedDirections, setSelectedDirections] = useState<string[]>([]);
  const [undergraduateOnly, setUndergraduateOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [linkProfile, setLinkProfile] = useState(true);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const directions = useMemo(() => allDirections(catalog.teachers), [catalog.teachers]);
  const directionGroups = useMemo(() => groupDirections(directions), [directions]);

  /** B 的画像兴趣 → C 的检索输入。这是契约里约定的唯一联动入口。 */
  const profileInterests = useMemo(
    () => (flow?.profile.interests ?? []).map((tag) => tag.label),
    [flow],
  );
  /**
   * 关掉联动时要把兴趣置空，但**不能每次渲染都新建一个 `[]`** ——
   * 那会让下面的 `useMemo` 依赖每帧都变，筛选结果反复重算（ESLint 也会报）。
   */
  const interests = useMemo(
    () => (linkProfile ? profileInterests : []),
    [linkProfile, profileInterests],
  );

  const baseMatches = useMemo(
    () =>
      searchTeachers(catalog.teachers, {
        query,
        direction: "",
        undergraduateOnly,
        interests,
      }),
    [catalog.teachers, query, undergraduateOnly, interests],
  );

  /**
   * 多选方向的 OR 过滤放在展示层：契约的 `SearchOptions.direction` 是单选，
   * 不为了一个 UI 形态去改数据层接口。命中的画像高亮仍由 searchTeachers 给出。
   */
  const matches = useMemo(() => {
    if (selectedDirections.length === 0) return baseMatches;
    const picked = new Set(selectedDirections);
    return baseMatches.filter((match) =>
      match.teacher.directions.some((tag) => picked.has(tag)),
    );
  }, [baseMatches, selectedDirections]);

  const personalised = interests.length > 0 && matches.some((match) => match.matchedTags.length > 0);
  const hasFilter = query !== "" || selectedDirections.length > 0 || undergraduateOnly;

  function toggleDirection(item: string) {
    setSelectedDirections((prev) =>
      prev.includes(item) ? prev.filter((dir) => dir !== item) : [...prev, item],
    );
  }

  function clearFilters() {
    setQuery("");
    setSelectedDirections([]);
    setUndergraduateOnly(false);
  }

  function isGroupOpen(group: DirectionGroup, index: number) {
    if (group.label in openGroups) return openGroups[group.label];
    return  group.items.some((item) => selectedDirections.includes(item));
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">教师公开资料</h1>
          <p className="mt-1 text-sm text-slate-600">{catalog.scope}</p>
        </div>
        {flow?.isDemo && (
          <span className="shrink-0 rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
            演示数据
          </span>
        )}
      </header>

      <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
        {catalog.notice}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* ---------------- 左侧：筛选栏 ---------------- */}
        {/* ---------------- 左侧：筛选栏 ---------------- */}
        <aside className="h-[calc(100vh-2rem)] overflow-y-auto pr-2 pb-10">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">筛选</h2>
              {hasFilter && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  清空全部
                </button>
              )}
            </div>

            <label className="mt-4 block">
              <span className="sr-only">按姓名或研究方向搜索</span>
              <span className="relative block">
                <SearchIcon />
                <input
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                  type="search"
                  value={query}
                  placeholder="按姓名或研究方向搜索，例如「知识图谱」「姚俊梅」"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </span>
            </label>

            <div className="mt-5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  研究方向
                </h3>
                <span className="text-xs text-slate-400">{selectedDirections.length} 已选</span>
              </div>

              <div className="mt-2 space-y-2">
                {directionGroups.map((group, index) => {
                  const pickedCount = group.items.filter((item) =>
                    selectedDirections.includes(item),
                  ).length;
                  return (
                    <details
                      key={group.label}
                      open={isGroupOpen(group, index)}
                      onToggle={(event) => {
                        const el = event.currentTarget;
                        if (!el) return;
                        setOpenGroups((prev) => ({
                          ...prev,
                          [group.label]: el.open,
                        }));
                      }}
                      className="group rounded-lg border border-slate-200"
                    >
                      {/* 🌟 核心改动 1：在这里加上 sticky 相关类名，让大分类吸顶 */}
                      <summary className="sticky top-0 z-10 flex cursor-pointer list-none items-center justify-between gap-2 border-b border-transparent bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                        <span className="flex items-center gap-2">
                          <ChevronIcon />
                          {group.label}
                        </span>
                        <span className="text-xs text-slate-400">
                          {pickedCount > 0 ? `${pickedCount}/${group.items.length}` : group.items.length}
                        </span>
                      </summary>
                      <div className="border-t border-slate-100 px-3 py-2">
                        <div className="space-y-1">
                          {group.items.map((item) => (
                            <label
                              key={item}
                              className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-sm text-slate-700 hover:bg-slate-50"
                            >
                              <input
                                type="checkbox"
                                checked={selectedDirections.includes(item)}
                                onChange={() => toggleDirection(item)}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                              />
                              <span className="break-all">{item}</span>
                            </label>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedDirections((prev) => {
                              const rest = prev.filter((dir) => !group.items.includes(dir));
                              return pickedCount === group.items.length
                                ? rest
                                : [...rest, ...group.items];
                            })
                          }
                          className="mt-2 text-xs text-slate-500 hover:text-indigo-600 hover:underline"
                        >
                          {pickedCount === group.items.length ? "清空本组" : "全选本组"}
                        </button>
                      </div>
                    </details>
                  );
                })}
              </div>
            </div>

            <label className="mt-5 flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={undergraduateOnly}
                onChange={(event) => setUndergraduateOnly(event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>只看官网明确提到欢迎本科生的</span>
            </label>

            {isClient && profileInterests.length > 0 && (
              <div className="mt-5 rounded-lg border border-indigo-100 bg-indigo-50 p-3">
                <p className="text-xs leading-relaxed text-indigo-900">
                  已从你的科研画像读到 {profileInterests.length} 个兴趣方向
                  {personalised ? "，命中的方向已在右侧高亮。" : "。"}
                </p>
                <button
                  type="button"
                  onClick={() => setLinkProfile((on) => !on)}
                  className="mt-2 text-xs font-medium text-indigo-700 hover:underline"
                >
                  {linkProfile ? "不看画像，纯手动筛选" : "按我的画像筛选"}
                </button>
              </div>
            )}

            {isClient && profileInterests.length === 0 && (
              <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs leading-relaxed text-slate-600">
                  还没做测评？做完之后这里会按你的兴趣方向<strong>高亮</strong>命中的条目。
                  现在也可以直接按方向或姓名筛。
                </p>
                <Link
                  href="/assessment"
                  className="mt-2 inline-flex text-xs font-medium text-indigo-600 hover:underline"
                >
                  花两分钟做个测评 →
                </Link>
              </div>
            )}
          </div>
        </aside>
        {/* ---------------- 右侧：结果列表 ---------------- */}
        <section className="min-w-0">
          <p className="mb-3 text-sm text-slate-600" role="status">
            共 <strong className="font-semibold text-slate-900">{matches.length}</strong> 位
            {matches.length === 0 && " · 换个关键词，或清空筛选条件"}
          </p>

          {matches.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
              <p className="text-base font-semibold text-slate-900">没有找到匹配的教师</p>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">
                这里只收录首批样本。检索不到不等于全校没有 —— 可以换成更宽的方向词，或清空筛选条件。
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {matches.map((match) => (
                <TeacherCard
                  key={match.teacher.id}
                  match={match}
                  open={openId === match.teacher.id}
                  onToggle={() => setOpenId(openId === match.teacher.id ? null : match.teacher.id)}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
