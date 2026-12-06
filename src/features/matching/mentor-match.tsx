"use client";

/**
 * 「匹配我的导师」主链路（v3：13 张王权卡 → 冷探索 → 终局 PK → D20 揭晓）。
 *
 * 流程：
 *  1. C0 定年级，C1–C10 做画面与两难判断，逐步塑形 Prediger 坐标与 8 锚；
 *  2. 滑完 C10 后本地 0ms 跑一次冷探索，取 Top 方向生成 C11（主方向 PK）；
 *  3. C11 选中后写入 0.65 权重，再生成 C12（同源 / 跨界）；C12 写入 0.35；
 *  4. 13 张滑完 → D20 骰子揭晓 C11 选中的主方向 → 该方向下按契合度排的导师清单。
 *
 * 卡组、输入与轨迹全部由 `resolveReignsSession` 纯函数给出；本组件只管阶段状态与展示。
 */
import { useEffect, useMemo, useRef, useState } from "react";

import type { MentorMatchResult, StudentMatchInput, Teacher } from "@/contracts";
import { AnchorRadar } from "./anchor-radar";
import { CardFlow } from "./card-flow";
import { applyCritique, PREFERENCE_CRITIQUES, type CritiqueKey } from "./critique";
import { DiceRoll } from "./dice-roll";
import { DirectionIcon } from "./direction-icons";
import { pickInspirationDirection } from "./inspiration-pick";
import { MATCH_DIRECTIONS, pickFace } from "./interest-directions";
import { ALL_MENTOR_PROFILES } from "./mentor-profiles";
import { runMatchEngine } from "./matching-engine";
import { MATCHING_CONSTANTS, PREDIGER_QUADRANT_META, SCHEIN_ANCHOR_META } from "./model-config";
import { MentorDrawer } from "./mentor-drawer";
import { PredigerStarMap } from "./profile-charts";
import { TOTAL_CARDS } from "./reigns-cards";
import type { SwipeRecord } from "./reigns-deck";
import { resolveReignsSession } from "./reigns-session";
import type { SwipeDirection } from "@/features/shared/use-swipe-decision";

/** 一个方向最多展示多少位导师。 */
const MAX_MENTORS = 8;

type Stage = "cards" | "dice" | "result" | "blindbox";
type ChosenOrigin = "candidate" | "inspiration" | null;

/** 盲盒模式使用的中性基准输入（仅用于展示方向内导师，绝不写入用户画像 Store）。 */
const BLINDBOX_NEUTRAL_INPUT: StudentMatchInput = {
  prediger: { x: 0, y: 0 },
  anchors: { TF: 0.5, CH: 0.5, EC: 0.5, SE: 0.5, SV: 0.5, AU: 0.5, LS: 0.5, GM: 0.5 },
};

const ALL_DIRECTION_IDS: readonly string[] = MATCH_DIRECTIONS.map((entry) => entry.id);
/** 与「我的兴趣画像」工作台默认口径完全一致的全院正式有效导师集合（141 位）。 */
const ELIGIBLE_MENTOR_PROFILES = ALL_MENTOR_PROFILES.filter(
  (profile) => profile.eligibility === "eligible",
);

export interface MentorMatchProps {
  /** 公开教师目录：引擎返回的是脱敏画像，联系方式要按 mentorId 回查这里。 */
  teachers: readonly Teacher[];
  /** 已完成的滑动记录（用于切换侧栏后保留进度）。 */
  records?: readonly SwipeRecord[];
  onRecordsChange: (records: SwipeRecord[]) => void;
  onOpenDirectory: () => void;
  /** 可选：跳转至「我的兴趣画像」工作台继续精调。 */
  onOpenProfileWorkbench?: () => void;
}

/** 导师卡片：契合度 + 客观标签 + 公开联系方式（回查公开目录）。 */
function MatchMentorCard({
  match,
  teacher,
  onExplain,
}: {
  match: MentorMatchResult;
  teacher: Teacher | undefined;
  onExplain: () => void;
}) {
  const recruitment = teacher?.recruitment.note || teacher?.recruitment.status || "官网未提及招生说明";

  return (
    <li className="match-teacher">
      <div className="match-teacher-head">
        <h3 className="match-teacher-name">
          {match.name}
          {match.title ? <span>{match.title}</span> : null}
        </h3>
        <span className="match-teacher-fit">契合度 {match.fitScore.toFixed(1)}</span>
      </div>

      <ul className="tag-list match-teacher-tags">
        {match.topAlignedAnchors.map((key) => (
          <li key={key} className="tag tag-hit">
            {SCHEIN_ANCHOR_META[key].shortLabel}
          </li>
        ))}
        {match.matchedDirectionIds.map((id) => {
          const name = MATCH_DIRECTIONS.find((direction) => direction.id === id)?.name ?? id;
          return (
            <li key={id} className="tag">
              {name}
            </li>
          );
        })}
        {match.objectiveSignals.earlyUndergradWelcome ? <li className="tag">欢迎大三提前进组</li> : null}
        {match.objectiveSignals.competitionFriendly ? <li className="tag">支持本科生竞赛</li> : null}
        {match.objectiveSignals.highIntensityWarning ? <li className="tag">官网明示高强度投入</li> : null}
      </ul>

      <ul className="match-reasons">
        {match.ruleBasedReasons.slice(0, 2).map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>

      {match.eligibilityNote ? <p className="match-teacher-visit">{match.eligibilityNote}</p> : null}
      <p className="match-teacher-recruit">招生说明：{recruitment}</p>

      <div className="match-teacher-foot">
        {teacher?.publicEmail ? (
          <a className="match-teacher-link" href={`mailto:${teacher.publicEmail}`}>
            邮箱 · {teacher.publicEmail}
          </a>
        ) : (
          <span className="match-teacher-link is-muted">官网未公开邮箱</span>
        )}
        {teacher?.source?.url ? (
          <a className="match-teacher-link is-muted" href={teacher.source.url} target="_blank" rel="noreferrer noopener">
            个人主页 ↗
          </a>
        ) : (
          <span className="match-teacher-link is-muted">主页未收录</span>
        )}
        <button type="button" className="match-teacher-link mentor-explain-link" onClick={onExplain}>
          看匹配解读 →
        </button>
      </div>
    </li>
  );
}

export function MentorMatch({
  teachers,
  records = [],
  onRecordsChange,
  onOpenDirectory,
  onOpenProfileWorkbench,
}: MentorMatchProps) {
  const session = useMemo(() => resolveReignsSession(records), [records]);
  const complete = records.length >= TOTAL_CARDS;
  const finalInput = complete ? session.reduction.input : null;
  const finalResult = useMemo(
    () =>
      finalInput
        ? runMatchEngine(
            { ...finalInput, options: { limit: ALL_MENTOR_PROFILES.length } },
            ALL_MENTOR_PROFILES,
          )
        : null,
    [finalInput],
  );

  const [chosenDirectionId, setChosenDirectionId] = useState<string | null>(null);
  const [chosenOrigin, setChosenOrigin] = useState<ChosenOrigin>(null);
  const [critiqueKey, setCritiqueKey] = useState<CritiqueKey | null>(null);
  const [critiqueInput, setCritiqueInput] = useState<StudentMatchInput | null>(null);
  const [explainMatch, setExplainMatch] = useState<MentorMatchResult | null>(null);
  const [mapScope, setMapScope] = useState<"all" | "direction">("all");
  const [showTrajectory, setShowTrajectory] = useState(true);
  const [selectedMapMentorId, setSelectedMapMentorId] = useState<string | null>(null);
  const [face, setFace] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const [sandboxFace, setSandboxFace] = useState<number | null>(null);
  const [sandboxRolling, setSandboxRolling] = useState(false);
  const [blindboxDirectionId, setBlindboxDirectionId] = useState<string | null>(null);
  const [blindboxFace, setBlindboxFace] = useState<number | null>(null);
  const [blindboxRolling, setBlindboxRolling] = useState(false);
  const [stage, setStage] = useState<Stage>(complete ? "result" : "cards");
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const sandboxDiceBtnRef = useRef<HTMLButtonElement>(null);
  const pendingInspirationIdRef = useRef<string | null>(null);
  const pendingBlindboxIdRef = useRef<string | null>(null);

  const card = session.cards[records.length] ?? null;
  const effectiveInput = critiqueInput ?? finalInput;
  const effectiveResult = useMemo(
    () =>
      effectiveInput
        ? runMatchEngine(
            { ...effectiveInput, options: { limit: ALL_MENTOR_PROFILES.length } },
            ALL_MENTOR_PROFILES,
          )
        : null,
    [effectiveInput],
  );
  const mainDirectionId = session.mainDirectionId ?? finalResult?.directionRankings[0]?.directionId ?? null;
  const mainDirection = mainDirectionId
    ? MATCH_DIRECTIONS.find((entry) => entry.id === mainDirectionId) ?? null
    : null;
  const chipDirectionId = critiqueInput ? effectiveResult?.directionRankings[0]?.directionId ?? null : null;
  const activeDirectionId = chosenDirectionId ??
    chipDirectionId ??
    mainDirectionId ??
    effectiveResult?.directionRankings[0]?.directionId ??
    null;
  const direction = activeDirectionId
    ? MATCH_DIRECTIONS.find((entry) => entry.id === activeDirectionId) ?? null
    : null;

  /** 顶部高契合候选方向（始终把王权原主方向排在首位，最多展示 3 个）。 */
  const topCandidates = useMemo(() => {
    const ids: string[] = [];
    if (mainDirectionId) ids.push(mainDirectionId);
    for (const item of finalResult?.directionRankings ?? []) {
      if (!ids.includes(item.directionId)) ids.push(item.directionId);
      if (ids.length >= 3) break;
    }
    return ids
      .map((id) => MATCH_DIRECTIONS.find((entry) => entry.id === id))
      .filter((entry): entry is (typeof MATCH_DIRECTIONS)[number] => Boolean(entry));
  }, [finalResult, mainDirectionId]);

  const activeCritiqueSpec = critiqueKey
    ? PREFERENCE_CRITIQUES.find((item) => item.key === critiqueKey) ?? null
    : null;
  const isModified =
    critiqueKey !== null ||
    (chosenDirectionId !== null && chosenDirectionId !== mainDirectionId);
  const previewBadgeLabel = critiqueKey !== null
    ? "微调预览"
    : chosenOrigin === "inspiration"
      ? "灵感暴击预览"
      : isModified
        ? "候选方向预览"
        : null;
  const previewDetailLabel = activeCritiqueSpec
    ? `微调「${activeCritiqueSpec.label}」→ ${direction?.name ?? ""}`
    : chosenOrigin === "inspiration" && direction
      ? `灵感暴击 → ${direction.name}`
      : isModified && direction
        ? `候选方向 → ${direction.name}`
        : null;

  const blindboxDirection = blindboxDirectionId
    ? MATCH_DIRECTIONS.find((entry) => entry.id === blindboxDirectionId) ?? null
    : null;
  const blindboxResult = useMemo(() => {
    if (!blindboxDirection) return null;
    return runMatchEngine(
      { ...BLINDBOX_NEUTRAL_INPUT, options: { restrictToDirectionId: blindboxDirection.id, limit: MAX_MENTORS } },
      ALL_MENTOR_PROFILES,
    );
  }, [blindboxDirection]);

  const restricted = useMemo(() => {
    if (!effectiveInput || !direction) return null;
    return runMatchEngine(
      { ...effectiveInput, options: { restrictToDirectionId: direction.id, limit: MAX_MENTORS } },
      ALL_MENTOR_PROFILES,
    );
  }, [effectiveInput, direction]);

  /** 星图展示的 Top 匹配池：默认全院综合（与「我的兴趣画像」工作台 100% 同步），可一键切当前方向。 */
  const starMapMatches = useMemo(() => {
    if (mapScope === "direction") return restricted?.mentorMatches ?? [];
    return effectiveResult?.mentorMatches ?? [];
  }, [mapScope, restricted, effectiveResult]);

  const activeMapMentor = useMemo(() => {
    const pool = effectiveResult?.mentorMatches ?? [];
    const preferredPool = starMapMatches.length > 0 ? starMapMatches : pool;
    if (selectedMapMentorId) {
      return (
        preferredPool.find((item) => item.mentorId === selectedMapMentorId) ??
        pool.find((item) => item.mentorId === selectedMapMentorId) ??
        preferredPool[0] ??
        null
      );
    }
    return preferredPool[0] ?? null;
  }, [selectedMapMentorId, starMapMatches, effectiveResult]);

  const teacherById = useMemo(() => new Map(teachers.map((teacher) => [teacher.id, teacher])), [teachers]);
  const inspirationPool = session.inspirationDirectionIds;
  const quadrant = effectiveResult ? PREDIGER_QUADRANT_META[effectiveResult.studentSummary.quadrantId] : null;
  const anchors = effectiveResult?.studentSummary.topAnchors ?? [];
  const anchorRanking = effectiveInput
    ? (Object.entries(effectiveInput.anchors) as Array<[keyof StudentMatchInput["anchors"], number]>)
      .sort((left, right) => right[1] - left[1])
    : [];
  const preferred = finalInput?.preferredDirections ?? [];
  const topAnchorLabels = anchorRanking
    .slice(0, 2)
    .map(([key]) => SCHEIN_ANCHOR_META[key].shortLabel)
    .join("、");
  const weakestAnchorLabel = anchorRanking.length > 0
    ? SCHEIN_ANCHOR_META[anchorRanking[anchorRanking.length - 1][0]].shortLabel
    : "";

  useEffect(() => {
    if (stage === "result") resultHeading.current?.focus();
  }, [stage]);

  function resetExploration() {
    pendingInspirationIdRef.current = null;
    setChosenDirectionId(null);
    setChosenOrigin(null);
    setCritiqueKey(null);
    setCritiqueInput(null);
    setSandboxFace(null);
    setSandboxRolling(false);
  }

  function swipe(side: SwipeDirection) {
    if (!card) return;
    const option = side === "left" ? card.left : card.right;
    const next: SwipeRecord[] = [
      ...records,
      { cardId: card.id, side, resolvedDirectionId: option.effect.addDirection?.directionId },
    ];
    onRecordsChange(next);
    if (next.length >= TOTAL_CARDS) {
      resetExploration();
      setFace(null);
      setRolling(false);
      setStage("dice");
    }
  }

  function undo() {
    if (records.length === 0) return;
    onRecordsChange(records.slice(0, -1));
    resetExploration();
    setExplainMatch(null);
    setFace(null);
    setRolling(false);
    setStage("cards");
  }

  function restart() {
    onRecordsChange([]);
    resetExploration();
    setExplainMatch(null);
    setFace(null);
    setRolling(false);
    setStage("cards");
  }

  function roll() {
    if (!direction) return 0;
    const next = pickFace({ lockedFace: direction.face });
    setFace(next);
    setRolling(true);
    return next;
  }

  /** 画像下方常驻 3D D20：原地翻滚灵感暴击，落地瞬间刷新方向与导师，不切屏。 */
  function rollInspirationInPlace() {
    const pickedId = pickInspirationDirection(inspirationPool, activeDirectionId);
    if (!pickedId) return 0;
    const pickedDir = MATCH_DIRECTIONS.find((entry) => entry.id === pickedId);
    if (!pickedDir) return 0;
    pendingInspirationIdRef.current = pickedId;
    const next = pickFace({ lockedFace: pickedDir.face });
    setSandboxFace(next);
    setSandboxRolling(true);
    return next;
  }

  function handleInspirationSettled() {
    setSandboxRolling(false);
    const pickedId = pendingInspirationIdRef.current;
    pendingInspirationIdRef.current = null;
    if (!pickedId) return;
    setCritiqueKey(null);
    setCritiqueInput(null);
    setChosenDirectionId(pickedId);
    setChosenOrigin("inspiration");
  }

  function selectCandidateDirection(targetId: string) {
    if (sandboxRolling) return;
    if (targetId === mainDirectionId && critiqueKey === null) {
      resetExploration();
      return;
    }
    setCritiqueKey(null);
    setCritiqueInput(null);
    setSandboxFace(null);
    setChosenDirectionId(targetId);
    setChosenOrigin(targetId === mainDirectionId ? null : "candidate");
  }

  function pickCritique(key: CritiqueKey) {
    if (!finalInput || sandboxRolling) return;
    if (critiqueKey === key) {
      resetExploration();
      return;
    }
    setChosenDirectionId(null);
    setChosenOrigin(null);
    setSandboxFace(null);
    setCritiqueKey(key);
    setCritiqueInput(applyCritique(finalInput, key));
  }

  function rollBlindbox() {
    const pickedId = pickInspirationDirection(ALL_DIRECTION_IDS, blindboxDirectionId);
    if (!pickedId) return 0;
    const pickedDir = MATCH_DIRECTIONS.find((entry) => entry.id === pickedId);
    if (!pickedDir) return 0;
    pendingBlindboxIdRef.current = pickedId;
    const next = pickFace({ lockedFace: pickedDir.face });
    setBlindboxFace(next);
    setBlindboxRolling(true);
    return next;
  }

  function handleBlindboxSettled() {
    setBlindboxRolling(false);
    const pickedId = pendingBlindboxIdRef.current;
    pendingBlindboxIdRef.current = null;
    if (pickedId) setBlindboxDirectionId(pickedId);
  }

  if (stage === "blindbox") {
    return (
      <div className="match">
        <section className="blindbox-section" aria-labelledby="blindbox-heading">
          <div className="blindbox-bar">
            <button
              type="button"
              className="blindbox-back"
              onClick={() => setStage(complete ? "result" : "cards")}
            >
              {complete
                ? "← 回到我的测算结果"
                : records.length > 0
                  ? `← 回到王权抉择卡（继续第 ${records.length + 1} / ${TOTAL_CARDS} 张）`
                  : "← 回到王权抉择卡"}
            </button>
            <span className="blindbox-badge">全 20 方向随机盲盒 · 不影响个人画像</span>
          </div>

          <header className="reveal-head">
            <div>
              <p className="eyebrow">D20 · 随机盲盒探索</p>
              <h2 className="reveal-title" id="blindbox-heading">
                随手摇一颗 D20，逛逛计院的研究方向
              </h2>
            </div>
            <p className="reveal-note" role="status">
              {blindboxRolling
                ? "骰子在滚……"
                : blindboxDirection
                  ? `已落面：${blindboxDirection.name}`
                  : "20 个方向等概率抽取"}
            </p>
          </header>

          <div className="reveal-dice">
            <DiceRoll
              id="blindbox-dice-roll"
              face={blindboxFace}
              previewFace={null}
              disabled={blindboxRolling}
              rolling={blindboxRolling}
              idleHint="点击投掷全 20 面盲盒"
              landedHint={(name) => `${name} 朝上 · 点击再摇一次`}
              onRequestRoll={rollBlindbox}
              onSettled={handleBlindboxSettled}
            />
          </div>

          {blindboxDirection && !blindboxRolling ? (
            <>
              <section className="match-result" aria-labelledby="blindbox-result-name">
                <div className="match-result-face" aria-hidden="true">
                  <span className="match-result-face-label">D20 · 随机盲盒</span>
                  <DirectionIcon id={blindboxDirection.id} className="match-result-glyph" />
                  <span className="match-result-face-of">第 {blindboxDirection.face} 面</span>
                </div>
                <div className="match-result-body">
                  <div className="match-result-eyebrow-row">
                    <p className="eyebrow">随机盲盒预览 · 未结合个人画像</p>
                  </div>
                  <h2 className="match-result-name" id="blindbox-result-name">
                    {blindboxDirection.name}
                  </h2>
                  <p className="match-result-tagline">{blindboxDirection.tagline}</p>
                  <p className="match-result-desc">{blindboxDirection.description}</p>
                  <ul className="tag-list match-result-tags">
                    {blindboxDirection.tags.slice(0, 10).map((tag) => (
                      <li key={tag} className="tag">
                        {tag}
                      </li>
                    ))}
                    {blindboxDirection.tags.length > 10 ? (
                      <li className="tag">等 {blindboxDirection.tags.length} 个方向词</li>
                    ) : null}
                  </ul>
                  <div className="match-result-actions">
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => setStage(complete ? "result" : "cards")}
                    >
                      {complete ? "回到我的测算结果" : "去玩 1 分钟王权抉择卡精准匹配 →"}
                    </button>
                    <button type="button" className="button-ghost" onClick={onOpenDirectory}>
                      去导师资料库按方向筛 →
                    </button>
                  </div>
                </div>
              </section>

              <section className="match-teachers" aria-labelledby="blindbox-teachers-heading">
                <header className="match-section-head">
                  <div>
                    <h2 className="section-title" id="blindbox-teachers-heading">
                      {blindboxDirection.name}方向的导师
                    </h2>
                    <p className="section-note">
                      盲盒模式未结合你的个人画像，当前按公开本科生招募可达性预览 {blindboxResult?.mentorMatches.length ?? 0} 位导师。
                    </p>
                  </div>
                  <span className="match-count">{blindboxResult?.mentorMatches.length ?? 0} 位</span>
                </header>

                {blindboxResult && blindboxResult.mentorMatches.length > 0 ? (
                  <ul className="match-teacher-list">
                    {blindboxResult.mentorMatches.map((match) => (
                      <MatchMentorCard
                        key={match.mentorId}
                        match={match}
                        teacher={teacherById.get(match.mentorId)}
                        onExplain={() => setExplainMatch(match)}
                      />
                    ))}
                  </ul>
                ) : (
                  <div className="card card-quiet">
                    <p className="card-title">这个方向暂时没有收录到导师</p>
                    <p className="small muted">可以再摇一次，或去导师资料库按关键词继续查找。</p>
                  </div>
                )}

                <p className="match-disclaimer">{MATCHING_CONSTANTS.COMPLIANCE_DISCLAIMER}</p>
              </section>

              <section className="match-topics" aria-labelledby="blindbox-topics-heading">
                <header className="match-topics-head">
                  <h2 className="match-topics-title" id="blindbox-topics-heading">
                    这个方向的课题灵感
                  </h2>
                  <p className="match-topics-note">灵感示例，不是学院或导师正式发布的课题</p>
                </header>
                <ol className="match-topic-list">
                  {blindboxDirection.topics.map((topic, index) => (
                    <li className="match-topic" key={topic}>
                      <span className="match-topic-no">{String(index + 1).padStart(2, "0")}</span>
                      <p className="match-topic-text">{topic}</p>
                    </li>
                  ))}
                </ol>
                <p className="match-topics-foot">
                  正式课题以学院论文平台「学生选题 → 课题报名」页里的信息为准；联系导师前请自行核实名额与要求。
                </p>
              </section>

              <div className="blindbox-cta">
                <p>想结合自己的兴趣坐标与职业锚做个体级精准排序？</p>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => setStage(complete ? "result" : "cards")}
                >
                  {complete ? "回到我的王权测算结果" : "回到 1 分钟王权抉择卡 →"}
                </button>
              </div>

              {explainMatch ? (
                <MentorDrawer
                  mentorId={explainMatch.mentorId}
                  teacher={teacherById.get(explainMatch.mentorId)}
                  match={explainMatch}
                  input={BLINDBOX_NEUTRAL_INPUT}
                  onClose={() => setExplainMatch(null)}
                />
              ) : null}
            </>
          ) : null}
        </section>
      </div>
    );
  }

  if (stage === "cards" && card) {
    return (
      <div className="match">
        <CardFlow
          records={records}
          card={card}
          total={TOTAL_CARDS}
          meters={session.reduction.meters}
          currentInput={session.reduction.input}
          onSwipe={swipe}
          onUndo={undo}
          onRestart={restart}
          onOpenBlindbox={() => setStage("blindbox")}
        />
      </div>
    );
  }

  if (stage === "dice" && direction) {
    return (
      <div className="match">
        <section className="reveal-section" aria-labelledby="dice-heading">
          <header className="reveal-head">
            <div>
              <p className="eyebrow">判断完成 · {TOTAL_CARDS} / {TOTAL_CARDS}</p>
              <h2 className="reveal-title" id="dice-heading">
                摇一次 D20，看看它指向哪里
              </h2>
            </div>
            <p className="reveal-note" role="status">
              {rolling ? "骰子在滚……" : `已锁定方向：${direction.name}`}
            </p>
          </header>

          <div className="reveal-dice">
            <DiceRoll
              key={direction.id}
              face={face}
              previewFace={direction.face}
              disabled={rolling}
              rolling={rolling}
              onRequestRoll={roll}
              onSettled={() => {
                setRolling(false);
                setStage("result");
              }}
            />
          </div>

          <p className="reveal-hint">点击骰子投掷；朝上的面就是这一轮的主方向。</p>
        </section>
      </div>
    );
  }

  if (!direction) {
    return (
      <div className="match">
        <CardFlow
          records={records}
          card={card}
          total={TOTAL_CARDS}
          meters={session.reduction.meters}
          currentInput={session.reduction.input}
          onSwipe={swipe}
          onUndo={undo}
          onRestart={restart}
          onOpenBlindbox={() => setStage("blindbox")}
        />
      </div>
    );
  }

  return (
    <div className="match">
      <section className="match-result" aria-labelledby="match-result-name">
        <div className="match-result-face" aria-hidden="true">
          <span className="match-result-face-label">D20 · 兴趣检定</span>
          <DirectionIcon id={direction.id} className="match-result-glyph" />
          <span className="match-result-face-of">朝上的面</span>
        </div>
        <div className="match-result-body">
          <div className="match-result-eyebrow-row">
            <p className="eyebrow">兴趣检定结果</p>
            {isModified && previewBadgeLabel ? (
              <div className="match-preview-status">
                <span className="match-preview-tag">{previewBadgeLabel}</span>
                <button
                  type="button"
                  className="match-restore-inline"
                  onClick={resetExploration}
                >
                  ↩ 回到原测算结果{mainDirection ? `（${mainDirection.name}）` : ""}
                </button>
              </div>
            ) : null}
          </div>
          <h2 className="match-result-name" id="match-result-name" ref={resultHeading} tabIndex={-1}>
            {direction.name}
          </h2>
          <p className="match-result-tagline">{direction.tagline}</p>
          <p className="match-result-desc">{direction.description}</p>

          {quadrant ? (
            <p className="match-result-why">
              你的判断落在「{quadrant.name}」（{quadrant.axisSummary}），最在意的是
              {anchors.map((entry) => SCHEIN_ANCHOR_META[entry.key].shortLabel).join("、")}。
            </p>
          ) : null}

          {preferred.length > 0 ? (
            <p className="match-result-why">
              终局意向：{preferred.map((entry) => {
                const name = MATCH_DIRECTIONS.find((item) => item.id === entry.directionId)?.name ?? entry.directionId;
                return `${name} ${Math.round(entry.weight * 100)}%`;
              }).join(" · ")}
            </p>
          ) : null}

          <ul className="tag-list match-result-tags">
            {direction.tags.slice(0, 10).map((tag) => (
              <li key={tag} className="tag">
                {tag}
              </li>
            ))}
            {direction.tags.length > 10 ? <li className="tag">等 {direction.tags.length} 个方向词</li> : null}
          </ul>

          <div className="match-result-actions">
            <button type="button" className="button-secondary" onClick={restart}>
              重新判断
            </button>
            <button type="button" className="button-ghost" onClick={onOpenDirectory}>
              去导师资料库按方向筛 →
            </button>
          </div>
        </div>
      </section>

      <section className="portrait-section" aria-labelledby="portrait-heading">
        <header className="portrait-head">
          <div>
            <p className="eyebrow">毕设自画像 · 全院科研星图</p>
            <h2 className="section-title" id="portrait-heading">
              你更像个什么方向的选手
            </h2>
          </div>
          <div className="portrait-head-right">
            <p className="section-note">
              与「我的兴趣画像」共用同一套全院 141 位导师星图与坐标算法，支持拖拽平移、缩放与点击导师查看解读。
            </p>
            {onOpenProfileWorkbench ? (
              <button
                type="button"
                className="portrait-workbench-link"
                onClick={onOpenProfileWorkbench}
              >
                去「我的兴趣画像」精调坐标与 8 锚 →
              </button>
            ) : null}
          </div>
        </header>

        {effectiveInput ? (
          <>
            <article className="portrait-panel portrait-star-panel">
              <header className="portrait-panel-head">
                <h3>全院科研星图与探索轨迹</h3>
                <span>
                  {ELIGIBLE_MENTOR_PROFILES.length} 位导师 · 坐标（{effectiveInput.prediger.x.toFixed(2)}，
                  {effectiveInput.prediger.y.toFixed(2)}）
                </span>
              </header>

              <PredigerStarMap
                studentCoord={effectiveInput.prediger}
                computedCoord={finalInput?.prediger ?? effectiveInput.prediger}
                isOverridden={Boolean(critiqueInput)}
                mentors={ELIGIBLE_MENTOR_PROFILES}
                topMatches={starMapMatches}
                selectedMentorId={activeMapMentor?.mentorId ?? null}
                onSelectMentor={(mentorId) => setSelectedMapMentorId(mentorId)}
                trajectory={showTrajectory ? session.reduction.trajectory : undefined}
                legendHint="浏览模式：按住左键拖拽平移、Ctrl+滚轮缩放，点击任意导师星点切换焦点"
                toolbarLeft={
                  <div className="star-scope-bar" role="group" aria-label="星图高亮口径">
                    <button
                      type="button"
                      className={mapScope === "all" ? "star-scope-btn is-active" : "star-scope-btn"}
                      aria-pressed={mapScope === "all"}
                      onClick={() => setMapScope("all")}
                    >
                      全院综合 Top 5（同步工作台）
                    </button>
                    <button
                      type="button"
                      className={mapScope === "direction" ? "star-scope-btn is-active" : "star-scope-btn"}
                      aria-pressed={mapScope === "direction"}
                      onClick={() => setMapScope("direction")}
                    >
                      当前方向 Top 5（{direction.name}）
                    </button>
                    <label className="star-trajectory-toggle">
                      <input
                        type="checkbox"
                        checked={showTrajectory}
                        onChange={(event) => setShowTrajectory(event.target.checked)}
                      />
                      <span>显示 {TOTAL_CARDS} 步轨迹</span>
                    </label>
                  </div>
                }
              />

              {activeMapMentor ? (
                <div className="star-focus-strip">
                  <div className="star-focus-info">
                    <span className="star-focus-label">星图焦点导师</span>
                    <strong className="star-focus-name">
                      {activeMapMentor.name}
                      {activeMapMentor.title ? <span>{activeMapMentor.title}</span> : null}
                    </strong>
                    <span className="star-focus-score">
                      双向契合度 {activeMapMentor.fitScore.toFixed(1)}%
                    </span>
                    <span className="star-focus-reason">
                      {activeMapMentor.ruleBasedReasons[0] ?? ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="button-secondary star-focus-btn"
                    onClick={() => setExplainMatch(activeMapMentor)}
                  >
                    查看匹配解读与邮件草稿 →
                  </button>
                </div>
              ) : null}
            </article>

            <div className="portrait-grid">
              <article className="portrait-panel">
                <header className="portrait-panel-head">
                  <h3>施恩 8 锚自画像</h3>
                  <span>0.05–0.95</span>
                </header>
                <AnchorRadar anchors={effectiveInput.anchors} />
                <p className="portrait-note">
                  主导：{topAnchorLabels} · 最弱：{weakestAnchorLabel}
                </p>
              </article>

              <article className="portrait-panel portrait-summary-panel">
                <header className="portrait-panel-head">
                  <h3>象限定位与 8 锚偏好拆解</h3>
                  <span>{quadrant?.axisSummary ?? "Prediger 2D"}</span>
                </header>

                {quadrant ? (
                  <div className="portrait-quadrant-box">
                    <strong>{quadrant.name}</strong>
                    <p>{quadrant.description}</p>
                  </div>
                ) : null}

                <ul className="portrait-anchor-bars">
                  {anchorRanking.map(([key, score], idx) => {
                    const meta = SCHEIN_ANCHOR_META[key];
                    const isTop = idx < 2;
                    const isLow = idx === anchorRanking.length - 1;
                    return (
                      <li
                        key={key}
                        className={
                          isTop
                            ? "portrait-anchor-row is-top"
                            : isLow
                              ? "portrait-anchor-row is-low"
                              : "portrait-anchor-row"
                        }
                      >
                        <span className="portrait-anchor-name">
                          {meta.shortLabel}
                          {isTop ? <em>主导</em> : isLow ? <em>最弱</em> : null}
                        </span>
                        <span className="portrait-anchor-track" aria-hidden="true">
                          <span style={{ width: `${Math.round(score * 100)}%` }} />
                        </span>
                        <span className="portrait-anchor-val">{score.toFixed(2)}</span>
                      </li>
                    );
                  })}
                </ul>
              </article>
            </div>
          </>
        ) : null}
      </section>

      {effectiveInput ? (
        <section className="explore-sandbox" aria-labelledby="explore-sandbox-heading">
          <header className="explore-sandbox-head">
            <div>
              <p className="eyebrow">方向探索 · D20 灵感与画像微调</p>
              <h2 className="explore-sandbox-title" id="explore-sandbox-heading">
                微调偏好，或摇一颗跨界灵感暴击
              </h2>
              <p className="explore-sandbox-status" role="status">
                {sandboxRolling
                  ? "D20 灵感暴击滚动中……"
                  : isModified && previewDetailLabel
                    ? `正在预览：${previewDetailLabel}`
                    : `当前为王权 ${TOTAL_CARDS} 步原测算结果：${mainDirection?.name ?? direction.name}`}
              </p>
            </div>
            {isModified ? (
              <button
                type="button"
                className="explore-restore-btn"
                onClick={resetExploration}
                disabled={sandboxRolling}
              >
                ↩ 撤销微调，回到原测算结果
              </button>
            ) : null}
          </header>

          <div className="explore-sandbox-grid">
            <div className="explore-dice-col">
              <DiceRoll
                id="sandbox-dice-roll"
                compact
                buttonRef={sandboxDiceBtnRef}
                face={sandboxFace}
                previewFace={direction.face}
                disabled={sandboxRolling || inspirationPool.length === 0}
                rolling={sandboxRolling}
                idleHint={inspirationPool.length > 0 ? `${direction.name} · 点击摇灵感暴击` : `${direction.name} 朝上`}
                landedHint={(name) => `灵感暴击：${name} · 点击再摇`}
                onRequestRoll={rollInspirationInPlace}
                onSettled={handleInspirationSettled}
              />
              <button
                type="button"
                className="button-secondary explore-roll-btn"
                onClick={() => sandboxDiceBtnRef.current?.click()}
                disabled={sandboxRolling || inspirationPool.length === 0}
              >
                {sandboxRolling ? "灵感暴击滚动中……" : "摇一次灵感暴击"}
              </button>
              <p className="explore-dice-note">
                从 65–85 分高潜跨界池随机抽取，原地刷新下方导师清单
              </p>
            </div>

            <div className="explore-controls-col">
              <div className="explore-group">
                <p className="explore-group-label">不满意？点一下偏好微调（再次点击可取消）</p>
                <div className="critique-row" role="group" aria-label="快速微调">
                  {PREFERENCE_CRITIQUES.map((critique) => {
                    const active = critiqueKey === critique.key;
                    return (
                      <button
                        key={critique.key}
                        type="button"
                        className={active ? "critique-chip is-active" : "critique-chip"}
                        aria-pressed={active}
                        disabled={sandboxRolling}
                        title={critique.hint}
                        onClick={() => pickCritique(critique.key)}
                      >
                        {critique.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {topCandidates.length > 1 ? (
                <div className="explore-group">
                  <p className="explore-group-label">本次高契合候选方向速切（点击可看对应导师，左侧 D20 同步转面）</p>
                  <div className="critique-row" role="group" aria-label="候选方向速切">
                    {topCandidates.map((item) => {
                      const isMain = item.id === mainDirectionId;
                      const isActive =
                        direction.id === item.id &&
                        critiqueKey === null &&
                        chosenOrigin !== "inspiration";
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={
                            isActive
                              ? "critique-chip explore-candidate-chip is-active"
                              : "critique-chip explore-candidate-chip"
                          }
                          aria-pressed={isActive}
                          disabled={sandboxRolling}
                          onClick={() => selectCandidateDirection(item.id)}
                        >
                          <DirectionIcon id={item.id} className="explore-candidate-icon" />
                          <span>{item.name}</span>
                          {isMain ? <em className="explore-main-pill">原结果</em> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <p className="explore-foot-note">
                这里的微调、候选切换与灵感暴击均为临时预览，不会覆盖「我的兴趣画像」工作台里的王权原始测算数据。
              </p>
            </div>
          </div>
        </section>
      ) : null}
      <section className="match-teachers" aria-labelledby="match-teachers-heading">
        <header className="match-section-head">
          <div>
            <h2 className="section-title" id="match-teachers-heading">
              {direction.name}方向的导师
            </h2>
            <p className="section-note">
              按「兴趣坐标 + 职业锚 + 公开招募信息」算出的双向契合度排序，共 {restricted?.mentorMatches.length ?? 0} 位；
              这不是导师排名，也不代表录取概率。
            </p>
          </div>
          <span className="match-count">{restricted?.mentorMatches.length ?? 0} 位</span>
        </header>

        {restricted && restricted.mentorMatches.length > 0 ? (
          <ul className="match-teacher-list">
            {restricted.mentorMatches.map((match) => (
              <MatchMentorCard
                key={match.mentorId}
                match={match}
                teacher={teacherById.get(match.mentorId)}
                onExplain={() => setExplainMatch(match)}
              />
            ))}
          </ul>
        ) : (
          <div className="card card-quiet">
            <p className="card-title">这个方向暂时没有收录到导师</p>
            <p className="small muted">可以去导师资料库按关键词继续查找。</p>
          </div>
        )}

        <p className="match-disclaimer">{MATCHING_CONSTANTS.COMPLIANCE_DISCLAIMER}</p>
      </section>

      <section className="match-topics" aria-labelledby="match-topics-heading">
        <header className="match-topics-head">
          <h2 className="match-topics-title" id="match-topics-heading">
            这个方向的课题灵感
          </h2>
          <p className="match-topics-note">灵感示例，不是学院或导师正式发布的课题</p>
        </header>
        <ol className="match-topic-list">
          {direction.topics.map((topic, index) => (
            <li className="match-topic" key={topic}>
              <span className="match-topic-no">{String(index + 1).padStart(2, "0")}</span>
              <p className="match-topic-text">{topic}</p>
            </li>
          ))}
        </ol>
        <p className="match-topics-foot">
          正式课题以学院论文平台「学生选题 → 课题报名」页里的信息为准；联系导师前请自行核实名额与要求。
        </p>
      </section>

      {explainMatch && effectiveInput ? (
        <MentorDrawer
          mentorId={explainMatch.mentorId}
          teacher={teacherById.get(explainMatch.mentorId)}
          match={explainMatch}
          input={effectiveInput}
          onClose={() => setExplainMatch(null)}
        />
      ) : null}
    </div>
  );
}
