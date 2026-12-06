"use client";

/**
 * 《王权》式毕设卡牌：一张卡左/右两个选项，滑完 13 张出匹配结果。
 *
 * 组件只负责「展示当前卡 + 收集一次滑动」：
 *  · 拖拽卡片（超过阈值判定）、点下方两个选项按钮、或按 ← / →；
 *  · 顶部 4 条状态条由父组件用 `projectMeters` 算好传进来，卡片自身不碰模型；
 *  · 支持逐张撤回（右侧「撤回」），也支持整局重来；
 *  · 卡片与选项文案全部来自 `DeckCard`（固定卡 + 终局动态 PK 卡）。
 */
import type { CSSProperties } from "react";

import { useSwipeDecision, type SwipeDirection } from "@/features/shared/use-swipe-decision";

import { ACT_LABEL } from "./reigns-cards";
import { METER_META, type DeckCard, type MeterKey, type SwipeRecord } from "./reigns-deck";

export interface CardFlowProps {
  records: readonly SwipeRecord[];
  card: DeckCard | null;
  total: number;
  meters: Record<MeterKey, number>;
  onSwipe: (side: SwipeDirection) => void;
  onUndo: () => void;
  onRestart: () => void;
}

function MeterIcon({ icon }: { icon: "chip" | "spark" | "wand" | "shield" }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (icon === "chip") {
    return (
      <svg {...common}>
        <rect x="7" y="7" width="10" height="10" />
        <path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" />
      </svg>
    );
  }
  if (icon === "spark") {
    return (
      <svg {...common}>
        <path d="M12 3l2.2 6.3L20.5 12l-6.3 2.2L12 20.5l-2.2-6.3L3.5 12l6.3-2.7z" />
      </svg>
    );
  }
  if (icon === "wand") {
    return (
      <svg {...common}>
        <path d="M4 20L16 8" />
        <path d="M14 4l1.2 2.8L18 8l-2.8 1.2L14 12l-1.2-2.8L10 8l2.8-1.2z" />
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
      <span className="deck-art-no">{String(index).padStart(2, "0")}</span>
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
      <span className="deck-art-note">插画占位</span>
    </div>
  );
}

export function CardFlow({ records, card, total, meters, onSwipe, onUndo, onRestart }: CardFlowProps) {
  const index = records.length;
  const { dx, dragging, leaving, commit, handlers } = useSwipeDecision({
    disabled: !card,
    onDecide: (side) => onSwipe(side),
  });

  if (!card) return null;

  const stampLeft = Math.min(1, Math.max(0, -dx / 110));
  const stampRight = Math.min(1, Math.max(0, dx / 110));

  return (
    <section className="deck-section" aria-labelledby="deck-heading">
      <div className="deck-status">
        <span role="status" aria-live="polite">
          第 {String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")} 张
        </span>
        <ol className="deck-dots" aria-hidden="true">
          {Array.from({ length: total }, (_, dotIndex) => (
            <li
              key={dotIndex}
              className={
                dotIndex < index ? "deck-dot is-done" : dotIndex === index ? "deck-dot is-current" : "deck-dot"
              }
            />
          ))}
        </ol>
        <div className="deck-status-actions">
          <button
            type="button"
            className="button-ghost deck-undo"
            onClick={onUndo}
            disabled={index === 0 || Boolean(leaving)}
          >
            撤回
          </button>
          <button type="button" className="button-ghost deck-restart" onClick={onRestart}>
            重新开始
          </button>
        </div>
      </div>

      <div className="deck-meters" aria-label="当前状态">
        {(Object.keys(METER_META) as MeterKey[]).map((key) => {
          const meta = METER_META[key];
          const value = meters[key];
          return (
            <div className="deck-meter" key={key} role="img" aria-label={`${meta.label} ${value}%`}>
              <div className="deck-meter-head">
                <span className="deck-meter-icon">
                  <MeterIcon icon={meta.icon} />
                </span>
                <span className="deck-meter-value">{value}</span>
              </div>
              <span className="deck-meter-track" aria-hidden="true">
                <span className="deck-meter-fill" style={{ width: `${value}%` }} />
              </span>
              <span className="deck-meter-label" aria-hidden="true">
                {meta.label}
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
              <span className="deck-scene">{ACT_LABEL[card.act]}</span>
              <span className="deck-tag">插画占位</span>
            </div>

            <CardArt index={index + 1} />

            <div className="deck-card-body">
              <h2 className="deck-statement" id="deck-heading">
                {card.prompt}
              </h2>
            </div>

            <p className="deck-card-foot">
              <span>← {card.left.label}</span>
              <span>{card.right.label} →</span>
            </p>

            <span className="deck-stamp deck-stamp-yes" style={{ opacity: stampRight }} aria-hidden="true">
              {card.right.label}
            </span>
            <span className="deck-stamp deck-stamp-no" style={{ opacity: stampLeft }} aria-hidden="true">
              {card.left.label}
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
          <span className="deck-choice-key">←</span>
          <span className="deck-choice-text">
            <span className="deck-choice-main">{card.left.label}</span>
            <span className="deck-choice-sub">{card.left.detail}</span>
          </span>
        </button>
        <button
          type="button"
          className="deck-choice deck-choice-yes"
          onClick={() => commit("right")}
          disabled={Boolean(leaving)}
        >
          <span className="deck-choice-text">
            <span className="deck-choice-main">{card.right.label}</span>
            <span className="deck-choice-sub">{card.right.detail}</span>
          </span>
          <span className="deck-choice-key">→</span>
        </button>
      </div>
      <p className="deck-hint">拖拽卡片，或按键盘 ← / →，也可以直接点按钮；选错了可以撤回上一张。</p>
    </section>
  );
}
