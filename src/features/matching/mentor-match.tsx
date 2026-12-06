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
import { applyCritique, CRITIQUES, type CritiqueKey } from "./critique";
import { DiceRoll } from "./dice-roll";
import { DirectionIcon } from "./direction-icons";
import { pickInspirationDirection } from "./inspiration-pick";
import { MATCH_DIRECTIONS, pickFace } from "./interest-directions";
import { ALL_MENTOR_PROFILES } from "./mentor-profiles";
import { runMatchEngine } from "./matching-engine";
import { MATCHING_CONSTANTS, PREDIGER_QUADRANT_META, SCHEIN_ANCHOR_META } from "./model-config";
import { MentorDrawer } from "./mentor-drawer";
import { ResearchMap } from "./research-map";
import { TOTAL_CARDS } from "./reigns-cards";
import type { SwipeRecord } from "./reigns-deck";
import { resolveReignsSession } from "./reigns-session";
import type { SwipeDirection } from "@/features/shared/use-swipe-decision";

/** 一个方向最多展示多少位导师。 */
const MAX_MENTORS = 8;

type Stage = "cards" | "dice" | "result";

export interface MentorMatchProps {
  /** 公开教师目录：引擎返回的是脱敏画像，联系方式要按 mentorId 回查这里。 */
  teachers: readonly Teacher[];
  /** 已完成的滑动记录（用于切换侧栏后保留进度）。 */
  records?: readonly SwipeRecord[];
  onRecordsChange: (records: SwipeRecord[]) => void;
  onOpenDirectory: () => void;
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

export function MentorMatch({ teachers, records = [], onRecordsChange, onOpenDirectory }: MentorMatchProps) {
  const session = useMemo(() => resolveReignsSession(records), [records]);
  const complete = records.length >= TOTAL_CARDS;
  const finalInput = complete ? session.reduction.input : null;
  const finalResult = useMemo(
    () => (finalInput ? runMatchEngine(finalInput, ALL_MENTOR_PROFILES) : null),
    [finalInput],
  );

  const [chosenDirectionId, setChosenDirectionId] = useState<string | null>(null);
  const [critiqueKey, setCritiqueKey] = useState<CritiqueKey | null>(null);
  const [critiqueInput, setCritiqueInput] = useState<StudentMatchInput | null>(null);
  const [explainMatch, setExplainMatch] = useState<MentorMatchResult | null>(null);
  const [face, setFace] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const [stage, setStage] = useState<Stage>(complete ? "result" : "cards");
  const resultHeading = useRef<HTMLHeadingElement>(null);

  const card = session.cards[records.length] ?? null;
  const effectiveInput = critiqueInput ?? finalInput;
  const effectiveResult = useMemo(
    () => (effectiveInput ? runMatchEngine(effectiveInput, ALL_MENTOR_PROFILES) : null),
    [effectiveInput],
  );
  const mainDirectionId = session.mainDirectionId ?? finalResult?.directionRankings[0]?.directionId ?? null;
  const chipDirectionId = critiqueInput ? effectiveResult?.directionRankings[0]?.directionId ?? null : null;
  const activeDirectionId = chosenDirectionId ??
    chipDirectionId ??
    mainDirectionId ??
    effectiveResult?.directionRankings[0]?.directionId ??
    null;
  const direction = activeDirectionId
    ? MATCH_DIRECTIONS.find((entry) => entry.id === activeDirectionId) ?? null
    : null;

  const restricted = useMemo(() => {
    if (!effectiveInput || !direction) return null;
    return runMatchEngine(
      { ...effectiveInput, options: { restrictToDirectionId: direction.id, limit: MAX_MENTORS } },
      ALL_MENTOR_PROFILES,
    );
  }, [effectiveInput, direction]);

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
  }, [stage, activeDirectionId]);

  function swipe(side: SwipeDirection) {
    if (!card) return;
    const option = side === "left" ? card.left : card.right;
    const next: SwipeRecord[] = [
      ...records,
      { cardId: card.id, side, resolvedDirectionId: option.effect.addDirection?.directionId },
    ];
    onRecordsChange(next);
    if (next.length >= TOTAL_CARDS) {
      setFace(null);
      setRolling(false);
      setStage("dice");
    }
  }

  function undo() {
    if (records.length === 0) return;
    onRecordsChange(records.slice(0, -1));
    setChosenDirectionId(null);
    setCritiqueKey(null);
    setCritiqueInput(null);
    setExplainMatch(null);
    setFace(null);
    setRolling(false);
    setStage("cards");
  }

  function restart() {
    onRecordsChange([]);
    setChosenDirectionId(null);
    setCritiqueKey(null);
    setCritiqueInput(null);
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

  function drawInspiration() {
    const pick = pickInspirationDirection(inspirationPool);
    if (!pick) return;
    setChosenDirectionId(pick);
    setCritiqueKey(null);
    setCritiqueInput(null);
    setFace(null);
    setRolling(false);
    setStage("dice");
  }

  function pickCritique(key: CritiqueKey) {
    if (!finalInput) return;
    if (key === "inspiration") {
      const pick = pickInspirationDirection(inspirationPool);
      if (!pick) return;
      setChosenDirectionId(pick);
      setCritiqueKey(null);
      setCritiqueInput(null);
      return;
    }
    if (critiqueKey === key) {
      setCritiqueKey(null);
      setCritiqueInput(null);
      return;
    }
    setChosenDirectionId(null);
    setCritiqueKey(key);
    setCritiqueInput(applyCritique(finalInput, key));
  }

  if (stage === "cards" && card) {
    return (
      <div className="match">
        <CardFlow
          records={records}
          card={card}
          total={TOTAL_CARDS}
          meters={session.reduction.meters}
          onSwipe={swipe}
          onUndo={undo}
          onRestart={restart}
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
          onSwipe={swipe}
          onUndo={undo}
          onRestart={restart}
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
          <p className="eyebrow">兴趣检定结果</p>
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
            <button
              type="button"
              className="button-ghost"
              onClick={drawInspiration}
              disabled={inspirationPool.length === 0}
            >
              摇个灵感暴击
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
            <p className="eyebrow">毕设自画像 · 探索轨迹</p>
            <h2 className="section-title" id="portrait-heading">
              你更像个什么方向的选手
            </h2>
          </div>
          <p className="section-note">
            8 锚与坐标都来自刚才的 13 步判断；星图上的折线就是这次探索的轨迹。
          </p>
        </header>

        {effectiveInput ? (
          <>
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

              <article className="portrait-panel">
                <header className="portrait-panel-head">
                  <h3>科研星图与探索轨迹</h3>
                  <span>{TOTAL_CARDS} 步</span>
                </header>
                <ResearchMap
                  trajectory={session.reduction.trajectory}
                  finalCoord={effectiveInput.prediger}
                  activeDirectionId={direction.id}
                  mentors={(restricted?.mentorMatches ?? []).slice(0, 5)}
                />
                <p className="portrait-note">
                  坐标（{effectiveInput.prediger.x.toFixed(2)}，{effectiveInput.prediger.y.toFixed(2)}）；连线是主方向下 Top 5 导师，仅示意相对位置。
                </p>
              </article>
            </div>

            <div className="critique-row" role="group" aria-label="快速微调">
              <span className="critique-label">不满意？点一下微调：</span>
              {CRITIQUES.map((critique) => {
                const active = critiqueKey === critique.key;
                const disabled = critique.key === "inspiration" && inspirationPool.length === 0;
                return (
                  <button
                    key={critique.key}
                    type="button"
                    className={active ? "critique-chip is-active" : "critique-chip"}
                    aria-pressed={active}
                    disabled={disabled}
                    title={critique.hint}
                    onClick={() => pickCritique(critique.key)}
                  >
                    {critique.label}
                  </button>
                );
              })}
            </div>
          </>
        ) : null}
      </section>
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
