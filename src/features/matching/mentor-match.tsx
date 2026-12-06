"use client";

/**
 * 「匹配我的导师」主链路（v2：卡牌判断 → D20 揭晓 → 导师清单）。
 *
 * 流程参考《Reigns 王权》的连续二选一：十张卡片逐张判断，答完折叠成
 * `StudentMatchInput`，交给确定性匹配引擎算出 20 个方向的契合度；
 * 再用现有的 D20 骰子演出「朝上的面」，最后展开该方向下按契合度排序的导师。
 *
 * 卡片内容与数值在 `card-deck.ts`（占位，待产品替换）；本组件只管流程与展示。
 */
import { useEffect, useMemo, useRef, useState } from "react";

import type { Teacher } from "@/contracts";
import { buildStudentInput, DECK_SIZE } from "./card-deck";
import { CardFlow } from "./card-flow";
import { DiceRoll } from "./dice-roll";
import { DirectionIcon } from "./direction-icons";
import { MATCH_DIRECTIONS, pickFace } from "./interest-directions";import { ALL_MENTOR_PROFILES } from "./mentor-profiles";
import { runMatchEngine } from "./matching-engine";
import { MATCHING_CONSTANTS, PREDIGER_QUADRANT_META, SCHEIN_ANCHOR_META } from "./model-config";

/** 一个方向最多展示多少位导师：同方向下可能有 30+ 人，全铺出来没人看得完。 */
const MAX_MENTORS = 8;

type Stage = "cards" | "dice" | "result";

export interface MentorMatchProps {
  /** 公开教师目录：引擎返回的是脱敏画像，联系方式要按 mentorId 回查这里。 */
  teachers: readonly Teacher[];
  /** 已完成的判断（用于切换侧栏后保留进度）。 */
  answers?: readonly boolean[];
  onAnswersChange: (answers: boolean[]) => void;
  onOpenDirectory: () => void;
}

/** 导师卡片：契合度 + 客观标签 + 公开联系方式（回查公开目录）。 */
function MatchMentorCard({
  match,
  teacher,
}: {
  match: ReturnType<typeof runMatchEngine>["mentorMatches"][number];
  teacher: Teacher | undefined;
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
      </div>
    </li>
  );
}

export function MentorMatch({ teachers, answers = [], onAnswersChange, onOpenDirectory }: MentorMatchProps) {
  const complete = answers.length >= DECK_SIZE;
  const input = useMemo(() => (complete ? buildStudentInput(answers) : null), [answers, complete]);
  const result = useMemo(() => (input ? runMatchEngine(input, ALL_MENTOR_PROFILES) : null), [input]);

  const [chosenDirectionId, setChosenDirectionId] = useState<string | null>(null);
  const [face, setFace] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const [stage, setStage] = useState<Stage>(complete ? "result" : "cards");
  const resultHeading = useRef<HTMLHeadingElement>(null);

  const topDirectionId = result?.directionRankings[0]?.directionId ?? null;
  const activeDirectionId = chosenDirectionId ?? topDirectionId;
  const direction = activeDirectionId
    ? MATCH_DIRECTIONS.find((entry) => entry.id === activeDirectionId) ?? null
    : null;

  const restricted = useMemo(() => {
    if (!input || !activeDirectionId || !direction) return null;
    return runMatchEngine(
      { ...input, options: { restrictToDirectionId: activeDirectionId, limit: MAX_MENTORS } },
      ALL_MENTOR_PROFILES,
    );
  }, [input, activeDirectionId, direction]);

  const teacherById = useMemo(() => new Map(teachers.map((teacher) => [teacher.id, teacher])), [teachers]);
  const inspirationPool = useMemo(
    () => result?.directionRankings.filter((entry) => entry.isInspirationCandidate) ?? [],
    [result],
  );
  const quadrant = result ? PREDIGER_QUADRANT_META[result.studentSummary.quadrantId] : null;
  const anchors = result?.studentSummary.topAnchors ?? [];

  useEffect(() => {
    if (stage === "result") resultHeading.current?.focus();
  }, [stage, activeDirectionId]);

  // 答完最后一张后进入骰子环节；回来时若已完成则直接看结果。
  function answer(value: boolean) {
    const next = [...answers, value];
    onAnswersChange(next);
    if (next.length >= DECK_SIZE) {
      setFace(null);
      setRolling(false);
      setStage("dice");
    }
  }

  function restart() {
    setChosenDirectionId(null);
    setFace(null);
    setRolling(false);
    setStage("cards");
    onAnswersChange([]);
  }

  function roll() {
    if (!direction) return 0;
    const next = pickFace({ lockedFace: direction.face });
    setFace(next);
    setRolling(true);
    return next;
  }

  function drawInspiration() {
    if (inspirationPool.length === 0) return;
    const pick = inspirationPool[Math.floor(Math.random() * inspirationPool.length)];
    setChosenDirectionId(pick.directionId);
    setFace(null);
    setRolling(false);
    setStage("dice");
  }

  if (stage === "cards") {
    return (
      <div className="match">
        <CardFlow answers={answers} onAnswer={answer} onRestart={restart} />
      </div>
    );
  }

  if (stage === "dice" && direction) {
    return (
      <div className="match">
        <section className="reveal-section" aria-labelledby="dice-heading">
          <header className="reveal-head">
            <div>
              <p className="eyebrow">判断完成 · {DECK_SIZE} / {DECK_SIZE}</p>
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

          <p className="reveal-hint">点击骰子投掷；朝上的面就是这一轮的方向。</p>
        </section>
      </div>
    );
  }

  if (!direction || !result) {
    return (
      <div className="match">
        <CardFlow answers={answers} onAnswer={answer} onRestart={restart} />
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
              <MatchMentorCard key={match.mentorId} match={match} teacher={teacherById.get(match.mentorId)} />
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
    </div>
  );
}
