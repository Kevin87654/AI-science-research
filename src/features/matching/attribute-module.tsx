"use client";

import { useEffect, useRef, useState } from "react";
import {
  ATTRIBUTES,
  FREE_POINT_LIMIT,
  INTEREST_QUESTS,
  QUEST_LIMIT,
  adjustInterestPoint,
  canEnterQuest,
  playQuestMove,
  questRewardPoints,
  remainingInterestPoints,
  type InterestBuild,
} from "./interest-build";

function AttributeIcon({ name }: { name: (typeof ATTRIBUTES)[number]["key"] }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (name) {
    case "logic":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M12 4v6M12 14v6M6 7h12M6 17h12" />
          <circle cx="12" cy="4" r="1.6" />
          <circle cx="12" cy="20" r="1.6" />
          <circle cx="6" cy="7" r="1.6" />
          <circle cx="18" cy="7" r="1.6" />
          <circle cx="6" cy="17" r="1.6" />
          <circle cx="18" cy="17" r="1.6" />
        </svg>
      );
    case "insight":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M3.5 12s3.2-5.5 8.5-5.5S20.5 12 20.5 12s-3.2 5.5-8.5 5.5S3.5 12 3.5 12z" />
          <circle cx="12" cy="12" r="2.6" />
        </svg>
      );
    case "imagine":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z" />
          <path d="M18.5 16.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
        </svg>
      );
    case "language":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M4.5 5.5h15v10h-9l-4 3.5v-3.5h-2z" />
          <path d="M8.5 9h7M8.5 12h4.5" />
        </svg>
      );
    case "build":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />
        </svg>
      );
    case "guard":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M12 3.5l7 2.6v5.4c0 4-2.8 7-7 9-4.2-2-7-5-7-9V6.1z" />
          <path d="M9 12l2.1 2.2L15.2 10" />
        </svg>
      );
  }
}

interface AttributeModuleProps {
  build: InterestBuild;
  onChange: (build: InterestBuild) => void;
  disabled: boolean;
}

export function AttributeModule({ build, onChange, disabled }: AttributeModuleProps) {
  const [activeQuest, setActiveQuest] = useState<(typeof INTEREST_QUESTS)[number]["id"] | null>(null);
  const [feedback, setFeedback] = useState("");
  const board = useRef<HTMLElement>(null);
  const moveFocus = useRef(false);
  const rewards = questRewardPoints(build);
  const remaining = remainingInterestPoints(build);
  const rewardTotal = Object.values(rewards).reduce((sum, value) => sum + value, 0);
  const quest = INTEREST_QUESTS.find((item) => item.id === activeQuest);
  const run = quest ? build.runs[quest.id] : null;
  const step = quest && run ? quest.steps[run.completed] : undefined;

  useEffect(() => {
    if (!moveFocus.current || !board.current) return;
    moveFocus.current = false;
    (board.current.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? board.current).focus();
  }, [quest, run]);

  function selectOption(option: string) {
    if (disabled || !quest || !run || !step) return;
    const move = playQuestMove(build, quest, option);
    if (move.outcome === "ignored") return;
    onChange(move.build);
    if (move.outcome === "retry") {
      setFeedback("这一步还没接上，换一张试试。");
    } else if (move.outcome === "cleared") {
      moveFocus.current = true;
      const rewardName = ATTRIBUTES.find((attribute) => attribute.key === step.reward)?.name;
      setFeedback(`${run.completed === 0 ? "主线通关" : "支线完成"} · ${rewardName} +1`);
    } else {
      moveFocus.current = true;
      setFeedback("");
    }
  }

  return (
    <div className="interest-setup">
      <section aria-labelledby="interest-points-heading">
        <header className="interest-heading">
          <h2 id="interest-points-heading">分配兴趣点</h2>
          <p role="status">剩余 {remaining} / {FREE_POINT_LIMIT} 点 · 试炼 +{rewardTotal}</p>
        </header>
        <ul className="attr-grid">
          {ATTRIBUTES.map(({ key, name, description }) => (
            <li className="attr-card" key={key}>
              <AttributeIcon name={key} />
              <div className="attr-card-body">
                <h3 className="attr-card-title">{name}</h3>
                <p className="attr-card-text">{description}</p>
                <div className="attr-bar" aria-hidden="true">
                  <span style={{ width: `${((build.free[key] + rewards[key]) / (FREE_POINT_LIMIT + 1)) * 100}%` }} />
                </div>
                <p className="attr-card-meta">自由 {build.free[key]} · 试炼 +{rewards[key]}</p>
              </div>
              <div className="attr-controls">
                <button
                  type="button"
                  aria-label={`${name}减一点`}
                  disabled={disabled || build.free[key] === 0}
                  onClick={() => onChange(adjustInterestPoint(build, key, -1))}
                >−</button>
                <button
                  type="button"
                  aria-label={`${name}加一点`}
                  disabled={disabled || remaining === 0}
                  onClick={() => onChange(adjustInterestPoint(build, key, 1))}
                >+</button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="interest-quests" aria-labelledby="interest-quests-heading">
        <header className="interest-heading">
          <h2 id="interest-quests-heading">兴趣试炼</h2>
          <p>可选 · 最多完成 {QUEST_LIMIT} 关</p>
        </header>
        <div className="interest-actions" aria-label="试炼列表">
          {INTEREST_QUESTS.map((item) => {
            const completed = build.runs[item.id].completed;
            return (
              <button
                key={item.id}
                type="button"
                className="button-secondary"
                aria-pressed={item.id === activeQuest}
                disabled={disabled || !canEnterQuest(build, item.id)}
                onClick={() => {
                  moveFocus.current = item.id !== activeQuest;
                  setActiveQuest(item.id === activeQuest ? null : item.id);
                  setFeedback("");
                }}
              >{item.name}{completed > 0 ? ` · +${completed}` : ""}</button>
            );
          })}
        </div>
        <p className="interest-feedback" role="status">{feedback}</p>
        {quest && run ? (
          <section className="interest-quest-board" aria-label={quest.name} tabIndex={-1} ref={board}>
            <h3>{step ? (run.completed === 0 ? "主线" : "可选支线") : "试炼完成"}</h3>
            {step ? (
              <>
                <p>{step.instruction}</p>
                <div className={quest.id === "data" && run.completed === 0 ? "interest-readings" : "interest-actions"}>
                  {step.options.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className="button-secondary"
                      disabled={disabled || run.placed.includes(item)}
                      onClick={() => selectOption(item)}
                    >
                      {quest.id === "data" && run.completed === 0 ? (
                        <span className="interest-reading-bar" aria-hidden="true">
                          <span style={{ height: `${Number(item)}%` }} />
                        </span>
                      ) : null}
                      {item}
                    </button>
                  ))}
                </div>
                {step.solution.length > 1 ? (
                  <ol className="interest-quest-slots" aria-label={step.unordered ? "已移除字段" : "操作顺序"}>
                    {step.solution.map((slot, index) => (
                      <li key={slot}>{run.placed[index] ?? "待操作"}</li>
                    ))}
                  </ol>
                ) : null}
              </>
            ) : null}
          </section>
        ) : null}
        <p className="section-note">
          {remaining === FREE_POINT_LIMIT && rewardTotal === 0
            ? "先分配至少 1 点，即可开启试炼或直接投掷。"
            : <a href="#interest-dice-roll">{rewardTotal === 0 ? "跳过试炼，去投掷" : "带着当前点数去投掷"}</a>}
        </p>
      </section>
    </div>
  );
}
