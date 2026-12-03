"use client";

/**
 * 「匹配我的导师」主链路：兴趣检定 → 方向 → 导师与课题。
 *
 * 这一版的三步：
 *   01 生成兴趣属性加点 —— **未实现**，只留入口和占位（见 `AttributeModule`）；
 *   02 兴趣检定 —— 这里。D20 掷骰，结果暂时随机；
 *   03 导师与课题 —— 按骰面方向从导师数据里筛，给出方向词、邮箱、主页、接访信息。
 *
 * 导师数据：本地有 `data/szu-mentors.local.json`（152 位，gitignore）时用总表，
 * 没有时退回 10 人公开样本；两种数据都只用到 `MentorProfile` 里真实存在的字段。
 *
 * 未来接「生成兴趣属性加点」时不用改结构：把结果通过 `lockedFace` 传进来，
 * `pickFace()` 就不再随机，骰子只负责把那一面演出来。
 *
 * 红线：名额不猜；推荐理由是“方向词命中”，不是评分；`topics` 是灵感示例，
 * 不是学院或导师正式发布的课题。
 */
import { useCallback, useMemo, useState } from "react";

import {
  ATTRIBUTE_HINT_PLACEHOLDER,
  DICE_FACES,
  MATCH_DIRECTIONS,
  directionByFace,
  mentorsForDirection,
  pickFace,
  type DirectionMentor,
} from "./interest-directions";
import type { MentorProfile } from "./mentor-types";
import { DirectionIcon } from "./direction-icons";
import { DiceRoll } from "./dice-roll";

/** 一个方向最多展示多少位导师：总表里“机器学习”能有 30+ 位，全铺出来没人看得完。 */
const MAX_MENTORS = 10;

function MatchMentorCard({ entry }: { entry: DirectionMentor }) {
  const { mentor, matchedTags } = entry;

  return (
    <li className="match-teacher">
      <div className="match-teacher-head">
        <h3 className="match-teacher-name">
          {mentor.name}
          {mentor.title ? <span>{mentor.title}</span> : null}
        </h3>
        <span className="match-teacher-fit">命中 {matchedTags.length} 个方向词</span>
      </div>

      <ul className="tag-list match-teacher-tags">
        {matchedTags.map((tag) => (
          <li key={tag} className="tag tag-hit">
            {tag}
          </li>
        ))}
      </ul>

      {mentor.summary ? <p className="match-teacher-summary">{mentor.summary}</p> : null}
      <p className="match-teacher-recruit">招生说明：{mentor.recruitment}</p>
      {mentor.visit ? <p className="match-teacher-visit">接访：{mentor.visit}</p> : null}

      <div className="match-teacher-foot">
        {mentor.email ? (
          <a className="match-teacher-link" href={`mailto:${mentor.email}`}>
            邮箱 · {mentor.email}
          </a>
        ) : (
          <span className="match-teacher-link is-muted">官网未公开邮箱</span>
        )}
        {mentor.homepage ? (
          <a
            className="match-teacher-link is-muted"
            href={mentor.homepage}
            target="_blank"
            rel="noreferrer noopener"
          >
            个人主页 ↗
          </a>
        ) : (
          <span className="match-teacher-link is-muted">主页未收录</span>
        )}
      </div>
    </li>
  );
}

export interface MentorMatchProps {
  mentors: readonly MentorProfile[];
  studentName?: string;
  /**
   * 加点模块锁定好的骰面（1–20）。传了就不随机。
   * 现在不传；接入时由「生成兴趣属性加点」的结果页跳转时传进来。
   */
  lockedFace?: number | null;
  onOpenAttributes: () => void;
  onOpenDirectory: () => void;
}

export function MentorMatch({
  mentors,
  studentName,
  lockedFace,
  onOpenAttributes,
  onOpenDirectory,
}: MentorMatchProps) {
  const [face, setFace] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);

  const direction = face === null ? null : directionByFace(face);
  const entries = useMemo(
    () => (direction ? mentorsForDirection(mentors, direction) : []),
    [mentors, direction],
  );
  const shown = entries.slice(0, MAX_MENTORS);

  const locked = lockedFace !== null && lockedFace !== undefined;

  /** 决定这一轮落在哪一面，并把结果**返回**给骰子算终点姿态。 */
  const roll = useCallback((): number => {
    if (rolling) return face ?? 1;
    const next = pickFace({ lockedFace });
    setFace(next);
    setRolling(true);
    return next;
  }, [rolling, face, lockedFace]);

  const settle = useCallback(() => setRolling(false), []);

  const why = locked
    ? "结果已由「生成兴趣属性加点」锁定，不再是随机。"
    : ATTRIBUTE_HINT_PLACEHOLDER;

  const status = rolling
    ? "骰子在滚……"
    : direction && face !== null
      ? `朝上的面 · ${direction.name}`
      : "还没投。点一下骰子开始。";

  return (
    <div className="match">
      <section className="match-steps" aria-label="匹配流程">
        <ol className="match-step-list">
          <li className="match-step">
            <span className="match-step-no">01</span>
            生成兴趣属性加点
            <em className="match-step-tag">待开发</em>
          </li>
          <li className="match-step match-step-current">
            <span className="match-step-no">02</span>
            兴趣检定
          </li>
          <li className="match-step">
            <span className="match-step-no">03</span>
            匹配导师与课题
          </li>
        </ol>
        <button type="button" className="button-ghost" onClick={onOpenAttributes}>
          先看属性加点占位 →
        </button>
      </section>

      <section className="dice-panel" aria-labelledby="dice-heading">
        <header className="dice-panel-head">
          <div>
            <p className="eyebrow">兴趣检定 · D{DICE_FACES}</p>
            <h2 className="section-title" id="dice-heading">
              {studentName ? `${studentName}，` : ""}投一次骰子，先定方向
            </h2>
            <p className="section-note">
              {DICE_FACES} 个骰面 = {DICE_FACES} 个毕设方向，方向是从总表里 {mentors.length}
              位导师的研究方向词归并出来的。骰子停下后<strong>朝上的那一面</strong>就是检定结果。
            </p>
          </div>
          <span className="dice-mode">{locked ? "加点锁定" : "随机模式"}</span>
        </header>

        <div className="dice-layout">
          <DiceRoll face={face} rolling={rolling} onRequestRoll={roll} onSettled={settle} />

          <aside className="dice-side" aria-label="骰面与方向对照">
            <p className="dice-side-title">骰面 / 方向</p>
            <ol className="dice-legend dice-legend-20">
              {MATCH_DIRECTIONS.map((item) => (
                <li
                  key={item.id}
                  className={
                    !rolling && item.face === face ? "dice-legend-item dice-legend-active" : "dice-legend-item"
                  }
                >
                  <span className="dice-legend-icon">
                    <DirectionIcon id={item.id} />
                  </span>
                  <span className="dice-legend-name">{item.name}</span>
                </li>
              ))}
            </ol>
            <p className="dice-status" role="status" aria-live="polite">
              {status}
            </p>
            <p className="dice-side-note">
              {locked
                ? "结果由「生成兴趣属性加点」算好后锁定；骰子只负责把它演出来，重投不会改变方向。"
                : "现在还没有接入「生成兴趣属性加点」，所以每次结果由骰子随机决定；接入后，骰子只是把加点算出的方向演出来。"}
            </p>
          </aside>
        </div>
      </section>

      {direction && face !== null && !rolling ? (
        <>
          <section className="match-result" aria-labelledby="match-result-name">
            <div className="match-result-face" aria-hidden="true">
              <span className="match-result-face-label">D20 · 兴趣检定</span>
              <DirectionIcon id={direction.id} className="match-result-glyph" />
              <span className="match-result-face-of">朝上的面</span>
            </div>
            <div className="match-result-body">
              <p className="eyebrow">兴趣检定结果</p>
              <h2 className="match-result-name" id="match-result-name">
                {direction.name}
              </h2>
              <p className="match-result-tagline">{direction.tagline}</p>
              <p className="match-result-desc">{direction.description}</p>
              <p className="match-result-why">{why}</p>

              <ul className="tag-list match-result-tags">
                {direction.tags.slice(0, 10).map((tag) => (
                  <li key={tag} className="tag">
                    {tag}
                  </li>
                ))}
                {direction.tags.length > 10 ? (
                  <li className="tag">等 {direction.tags.length} 个方向词</li>
                ) : null}
              </ul>

              <div className="match-result-actions">
                <button type="button" className="button-secondary" onClick={roll}>
                  ↻ 再投一次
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
                  按官网公开的研究方向词命中，共 {entries.length} 位；命中越多排越前。这不是评分，也不代表录取概率。
                </p>
              </div>
              <span className="match-count">{entries.length} 位</span>
            </header>

            {entries.length > 0 ? (
              <>
                <ul className="match-teacher-list">
                  {shown.map((entry) => (
                    <MatchMentorCard key={entry.mentor.id} entry={entry} />
                  ))}
                </ul>
                {entries.length > shown.length ? (
                  <p className="match-more">
                    只展示命中方向词最多的 {shown.length} 位；完整名单（{entries.length} 位）在总表里，联系前请核对主页与名额。
                  </p>
                ) : null}
              </>
            ) : (
              <div className="card card-quiet">
                <p className="card-title">这个方向暂时没有收录到导师</p>
                <p className="small muted">
                  首批样本只覆盖 {mentors.length} 位导师，检索不到不等于学院没有做这个方向的老师 —— 可以先去导师资料库按关键词找。
                </p>
              </div>
            )}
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
        </>
      ) : null}
    </div>
  );
}
