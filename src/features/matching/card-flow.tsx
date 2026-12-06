"use client";

/**
 * 「是 / 否」卡牌交互（参考《Reigns 王权》的连续抉择，但视觉沿用本项目的纸感 + 墨线风格）。
 *
 * 只负责一张一张地收集答案：
 *  · 拖拽卡片左右移动，松手超过阈值即判定；
 *  · 也可以点下方的「否 / 是」按钮，或按 ← / → 键；
 *  · 卡片下方有一次性的「是/否」印章反馈，判定后飞出、下一张补位。
 * 全部答完后由父组件接管（算方向 → 摇骰子 → 出结果）。
 */
import type { CSSProperties } from "react";

import { useSwipeDecision } from "@/features/shared/use-swipe-decision";

import { DECK_CARDS } from "./card-deck";

export interface CardFlowProps {
  answers: readonly boolean[];
  onAnswer: (value: boolean) => void;
  onRestart: () => void;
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

  return (
    <section className="deck-section" aria-labelledby="deck-heading">
      <header className="deck-head">
        <div>
          <p className="eyebrow">毕业设计 · 兴趣判断</p>
          <h2 className="deck-title" id="deck-heading">
            这十道判断，没有标准答案
          </h2>
        </div>
        <button type="button" className="button-ghost deck-restart" onClick={onRestart}>
          重新开始
        </button>
      </header>

      <div className="deck-status" role="status" aria-live="polite">
        <span>
          第 {String(index + 1).padStart(2, "0")} / {String(DECK_CARDS.length).padStart(2, "0")} 张
        </span>
        <ol className="deck-dots" aria-hidden="true">
          {DECK_CARDS.map((item, dotIndex) => (
            <li
              key={item.id}
              className={
                dotIndex < index ? "deck-dot is-done" : dotIndex === index ? "deck-dot is-current" : "deck-dot"
              }
            />
          ))}
        </ol>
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
              <h3 className="deck-statement">{card.statement}</h3>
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
