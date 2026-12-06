"use client";

/**
 * 「是 / 否」卡牌交互（参考《Reigns 王权》的连续抉择，但视觉沿用本项目的纸感 + 墨线风格）。
 *
 * 只负责一张一张地收集答案：
 *  · 拖拽卡片左右移动，松手超过阈值即判定；
 *  · 也可以点下方的「否 / 是」按钮，或按 ← / → 键；
 *  · 卡片上方有四个实时指标（施恩第一梯队的 4 个职业锚），每答一张就跟着变化；
 *  · 卡片下方有一次性的「是/否」印章反馈，判定后飞出、下一张补位。
 * 全部答完后由父组件接管（算方向 → 摇骰子 → 出结果）。
 */
import type { CSSProperties } from "react";

import { useSwipeDecision } from "@/features/shared/use-swipe-decision";

import { accumulateProfile, DECK_CARDS, type MatchCard } from "./card-deck";

interface MeterSpec {
  key: "TF" | "CH" | "EC" | "SE";
  label: string;
}

/** 施恩 8 锚的第一梯队（约占 70% 权重），做成卡牌上方的四个实时指标。 */
const METERS: readonly MeterSpec[] = [
  { key: "TF", label: "硬核技术" },
  { key: "CH", label: "前沿攻坚" },
  { key: "EC", label: "创新造物" },
  { key: "SE", label: "稳健落地" },
];

function MeterIcon({ anchor }: { anchor: MeterSpec["key"] }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (anchor === "TF") {
    return (
      <svg {...common}>
        <rect x="7" y="7" width="10" height="10" />
        <path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" />
      </svg>
    );
  }
  if (anchor === "CH") {
    return (
      <svg {...common}>
        <path d="M4 19l6-9 3 4 3-6 4 11z" />
        <path d="M14 4v5l4-2" />
      </svg>
    );
  }
  if (anchor === "EC") {
    return (
      <svg {...common}>
        <path d="M12 3l2.2 6.3L20.5 12l-6.3 2.2L12 20.5l-2.2-6.3L3.5 12l6.3-2.7z" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M12 3.5l7 2.6v5.4c0 4-2.8 7-7 9-4.2-2-7-5-7-9V6.1z" />
      <path d="M9 12l2.1 2.2L15.2 10" />
    </svg>
  );
}

function CardArt({ index }: { index: number }) {
  const shape = index % 3;
  return (
    <div className="deck-art" aria-hidden="true">
      <span className="deck-art-no">{String(index + 1).padStart(2, "0")}</span>
      <svg viewBox="0 0 120 120" className="deck-art-glyph" fill="none" stroke="currentColor" strokeWidth={1.5}>
        {shape === 0 ? (
          <>
            <circle cx="60" cy="60" r="34" />
            <path d="M60 26v68M26 60h68" />
            <circle cx="60" cy="60" r="4" fill="currentColor" />
          </>
        ) : shape === 1 ? (
          <>
            <rect x="28" y="28" width="64" height="64" />
            <path d="M28 60h64M60 28v64" />
            <circle cx="60" cy="60" r="9" />
          </>
        ) : (
          <>
            <path d="M60 22l38 66H22z" />
            <path d="M60 50l17 30H43z" />
            <circle cx="60" cy="72" r="3.5" fill="currentColor" />
          </>
        )}
      </svg>
      <span className="deck-art-note">卡片插画占位</span>
    </div>
  );
}

export interface CardFlowProps {
  answers: readonly boolean[];
  onAnswer: (value: boolean) => void;
  onRestart: () => void;
}

export function CardFlow({ answers, onAnswer, onRestart }: CardFlowProps) {
  const index = answers.length;
  const card = DECK_CARDS[index] ?? null;
  const { dx, dragging, leaving, commit, handlers } = useSwipeDecision({
    disabled: !card,
    onDecide: (direction) => onAnswer(direction === "right"),
  });

  if (!card) return null;

  const stampYes = Math.min(1, Math.max(0, dx / 110));
  const stampNo = Math.min(1, Math.max(0, -dx / 110));
  const profile = accumulateProfile(answers);

  return (
    <section className="deck-section" aria-labelledby="deck-heading">
      <div className="deck-status">
        <span role="status" aria-live="polite">
          第 {String(index + 1).padStart(2, "0")} / {String(DECK_CARDS.length).padStart(2, "0")} 张
        </span>
        <ol className="deck-dots" aria-hidden="true">
          {DECK_CARDS.map((item: MatchCard, dotIndex: number) => (
            <li
              key={item.id}
              className={
                dotIndex < index ? "deck-dot is-done" : dotIndex === index ? "deck-dot is-current" : "deck-dot"
              }
            />
          ))}
        </ol>
        <button type="button" className="button-ghost deck-restart" onClick={onRestart}>
          重新开始
        </button>
      </div>

      <div className="deck-meters" aria-label="当前判断画像">
        {METERS.map(({ key, label }) => {
          const value = Math.round(profile.anchors[key] * 100);
          return (
            <div className="deck-meter" key={key} role="img" aria-label={`${label} ${value}%`}>
              <div className="deck-meter-head">
                <span className="deck-meter-icon">
                  <MeterIcon anchor={key} />
                </span>
                <span className="deck-meter-value">{value}</span>
              </div>
              <span className="deck-meter-track" aria-hidden="true">
                <span className="deck-meter-fill" style={{ width: `${value}%` }} />
              </span>
              <span className="deck-meter-label" aria-hidden="true">
                {label}
              </span>
            </div>
          );
        })}
      </div>

      <div className="deck-stage">
        <div className="deck-stack">
          <div className="deck-card deck-card-ghost deck-card-ghost-2" aria-hidden="true" />
          <div className="deck-card deck-card-ghost deck-card-ghost-1" aria-hidden="true" />
          <div
            key={card.id}
            className="deck-card deck-card-front"
            data-dragging={dragging || undefined}
            data-leaving={leaving ?? undefined}
            style={
              {
                transform: `translateX(${dx}px) rotate(${dx / 30}deg)`,
                transition: dragging ? "none" : "transform 190ms var(--ease, ease)",
              } as CSSProperties
            }
            {...handlers}
          >
            <div className="deck-card-head">
              <span className="deck-scene">{card.scene}</span>
              <span className="deck-tag">占位卡片</span>
            </div>

            <CardArt index={index} />

            <div className="deck-card-body">
              <h2 className="deck-statement" id="deck-heading">
                {card.statement}
              </h2>
              {card.note ? <p className="deck-note">{card.note}</p> : null}
            </div>

            <p className="deck-card-foot">
              <span>← 否</span>
              <span>是 →</span>
            </p>

            <span className="deck-stamp deck-stamp-yes" style={{ opacity: stampYes }} aria-hidden="true">
              是
            </span>
            <span className="deck-stamp deck-stamp-no" style={{ opacity: stampNo }} aria-hidden="true">
              否
            </span>
          </div>
        </div>
      </div>

      <div className="deck-choices">
        <button
          type="button"
          className="deck-choice deck-choice-no"
          onClick={() => commit("left")}
          disabled={Boolean(leaving)}
        >
          <span className="deck-choice-key">←</span> 否
        </button>
        <button
          type="button"
          className="deck-choice deck-choice-yes"
          onClick={() => commit("right")}
          disabled={Boolean(leaving)}
        >
          是 <span className="deck-choice-key">→</span>
        </button>
      </div>
      <p className="deck-hint">拖拽卡片，或按键盘 ← / →，也可以直接点按钮。</p>
    </section>
  );
}
