"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  directionByFace,
  mentorsForDirection,
  pickFace,
  type DirectionMentor,
} from "./interest-directions";
import type { MentorProfile } from "./mentor-types";
import { DirectionIcon } from "./direction-icons";
import { DiceRoll } from "./dice-roll";
import { AttributeModule } from "./attribute-module";
import { INTEREST_QUESTS, rankInterestDirections, type InterestBuild } from "./interest-build";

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
  build: InterestBuild;
  onBuildChange: (build: InterestBuild) => void;
  onOpenDirectory: () => void;
}

export function MentorMatch({ mentors, build, onBuildChange, onOpenDirectory }: MentorMatchProps) {
  const [selectedFace, setSelectedFace] = useState<number | null>(null);
  const [face, setFace] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const candidates = useMemo(() => rankInterestDirections(build), [build]);
  const candidate = candidates.find(({ direction }) => direction.face === selectedFace) ?? candidates[0];
  const lockedFace = candidate?.direction.face ?? null;
  const direction = face === null ? null : directionByFace(face);
  const entries = useMemo(
    () => (direction ? mentorsForDirection(mentors, direction) : []),
    [mentors, direction],
  );
  const shown = entries.slice(0, MAX_MENTORS);
  const why = candidate?.strengths.map(({ name, points }) => `${name} ${points} 点`).join(" · ");

  useEffect(() => {
    if (!rolling && face !== null) resultHeading.current?.focus();
  }, [face, rolling]);

  function updateBuild(next: InterestBuild) {
    if (rolling || next === build) return;
    const scoresChanged = next.free !== build.free || INTEREST_QUESTS.some(
      ({ id }) => next.runs[id].completed !== build.runs[id].completed,
    );
    if (scoresChanged) {
      setFace(null);
      setSelectedFace(null);
    }
    onBuildChange(next);
  }

  function roll() {
    // 没有候选方向时，骰子禁用。投掷与结果区读取同一个已锁定的骰面。
    const next = pickFace({ lockedFace });
    setFace(next);
    setRolling(true);
    return next;
  }

  return (
    <div className="match">
      <div className="interest-layout">
        <AttributeModule build={build} onChange={updateBuild} disabled={rolling} />
        <section className="interest-preview" aria-labelledby="dice-heading">
          <header className="interest-heading">
            <h2 id="dice-heading">D20 兴趣检定</h2>
            <p role="status">
              {rolling ? "骰子在滚……" : candidate
                ? `${face === null ? "预览" : "揭晓"} · ${candidate.direction.name}`
                : "分配兴趣点后预览方向"}
            </p>
          </header>
          <DiceRoll
            face={face}
            previewFace={lockedFace}
            disabled={lockedFace === null}
            rolling={rolling}
            onRequestRoll={roll}
            onSettled={() => setRolling(false)}
          />
          {candidates.length > 0 ? (
            <>
              <div className="interest-actions" aria-label="候选方向">
                {candidates.map(({ direction: option }) => (
                  <button
                    key={option.id}
                    type="button"
                    className="button-secondary"
                    aria-pressed={option.face === lockedFace}
                    disabled={rolling}
                    onClick={() => {
                      if (option.face === lockedFace) return;
                      setSelectedFace(option.face);
                      setFace(null);
                    }}
                  ><DirectionIcon id={option.id} />{option.name}</button>
                ))}
              </div>
              <p className="section-note">推荐依据 · {why}</p>
            </>
          ) : null}
        </section>
      </div>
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
              <h2 className="match-result-name" id="match-result-name" ref={resultHeading} tabIndex={-1}>
                {direction.name}
              </h2>
              <p className="match-result-tagline">{direction.tagline}</p>
              <p className="match-result-desc">{direction.description}</p>
              <p className="match-result-why">推荐依据 · {why}</p>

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
                <a className="button-secondary" href="#interest-points-heading">调整兴趣点</a>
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
                  可以去导师资料库按关键词继续查找。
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
