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
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";

import type { StudentMatchInput } from "@/contracts";
import { useSwipeDecision, type SwipeDirection } from "@/features/shared/use-swipe-decision";

import { ACT_LABEL } from "./reigns-cards";
import {
  METER_META,
  previewMeterDelta,
  type DeckCard,
  type MeterKey,
  type SwipeRecord,
} from "./reigns-deck";

export interface CardFlowProps {
  records: readonly SwipeRecord[];
  card: DeckCard | null;
  total: number;
  meters: Record<MeterKey, number>;
  /** 当前归约得到的实时坐标与 8 锚，用于精确预览左/右滑后的四项状态条增减值。 */
  currentInput?: Pick<StudentMatchInput, "prediger" | "anchors">;
  onSwipe: (side: SwipeDirection) => void;
  onUndo: () => void;
  onRestart: () => void;
  /** 可选：克制版 D20 随机盲盒直达入口（不清空当前答题记录）。 */
  onOpenBlindbox?: () => void;
}

const SWIPE_THRESHOLD = 84;

function formatSignedDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : `${delta}`;
}

/** 数值变动时平滑滚动数字，让选择后的加减点反馈直观可见。 */
function AnimatedMeterValue({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    const from = currentRef.current;
    if (from === value) return;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      const id = window.requestAnimationFrame(() => {
        currentRef.current = value;
        setDisplay(value);
      });
      return () => window.cancelAnimationFrame(id);
    }

    const duration = 440;
    let startTime: number | null = null;
    let frameId = 0;

    const tick = (now: number) => {
      if (startTime === null) startTime = now;
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - (1 - t) ** 3;
      const nextVal = Math.round(from + (value - from) * eased);
      currentRef.current = nextVal;
      setDisplay(nextVal);
      if (t < 1) {
        frameId = window.requestAnimationFrame(tick);
      } else {
        currentRef.current = value;
      }
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [value]);

  return <>{display}</>;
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

interface MeterChangeWave {
  seq: number;
  deltas: Record<MeterKey, number>;
  from: Record<MeterKey, number>;
}

export function CardFlow({
  records,
  card,
  total,
  meters,
  currentInput,
  onSwipe,
  onUndo,
  onRestart,
  onOpenBlindbox,
}: CardFlowProps) {
  const index = records.length;
  const [hoveredSide, setHoveredSide] = useState<SwipeDirection | null>(null);
  const [changeWave, setChangeWave] = useState<MeterChangeWave | null>(null);
  const waveSeqRef = useRef(0);

  const previews = useMemo(() => {
    if (!card || !currentInput) return null;
    return {
      left: previewMeterDelta(currentInput, card.left.effect),
      right: previewMeterDelta(currentInput, card.right.effect),
    };
  }, [card, currentInput]);

  const { dx, dragging, leaving, commit, handlers } = useSwipeDecision({
    disabled: !card,
    threshold: SWIPE_THRESHOLD,
    onDecide: (side) => {
      if (previews) {
        const picked = side === "left" ? previews.left : previews.right;
        const hasAnyDelta = (Object.values(picked.delta) as number[]).some((d) => d !== 0);
        if (hasAnyDelta) {
          waveSeqRef.current += 1;
          setChangeWave({
            seq: waveSeqRef.current,
            deltas: picked.delta,
            from: { ...meters },
          });
        } else {
          setChangeWave(null);
        }
      }
      setHoveredSide(null);
      onSwipe(side);
    },
  });

  if (!card) return null;

  const stampLeft = Math.min(1, Math.max(0, (-dx - 8) / 56));
  const stampRight = Math.min(1, Math.max(0, (dx - 8) / 56));
  const dragSide: SwipeDirection | null = leaving ?? (dx < -16 ? "left" : dx > 16 ? "right" : null);
  const readySide: SwipeDirection | null =
    leaving ?? (dx <= -SWIPE_THRESHOLD ? "left" : dx >= SWIPE_THRESHOLD ? "right" : null);
  const previewSide: SwipeDirection | null = dragSide ?? hoveredSide;
  const activePreview = previewSide && previews ? previews[previewSide] : null;

  function handleUndo() {
    setChangeWave(null);
    setHoveredSide(null);
    onUndo();
  }

  function handleRestart() {
    setChangeWave(null);
    setHoveredSide(null);
    onRestart();
  }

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
            onClick={handleUndo}
            disabled={index === 0 || Boolean(leaving)}
          >
            撤回
          </button>
          <button type="button" className="button-ghost deck-restart" onClick={handleRestart}>
            重新开始
          </button>
        </div>
      </div>

      <div className="deck-meters" aria-label="当前状态">
        {(Object.keys(METER_META) as MeterKey[]).map((key) => {
          const meta = METER_META[key];
          const value = meters[key];
          const previewDelta = activePreview ? activePreview.delta[key] : 0;
          const previewNext = activePreview ? activePreview.next[key] : value;
          const committedDelta = !activePreview && changeWave ? changeWave.deltas[key] : 0;
          const committedFrom = !activePreview && changeWave ? changeWave.from[key] : value;

          const previewState =
            previewDelta > 0 ? "up" : previewDelta < 0 ? "down" : undefined;
          const burstState =
            committedDelta > 0 ? "up" : committedDelta < 0 ? "down" : undefined;

          return (
            <div
              className="deck-meter"
              key={key}
              data-preview={previewState}
              data-burst={burstState}
              role="img"
              aria-label={
                previewDelta !== 0
                  ? `${meta.label} ${value}%，预计${formatSignedDelta(previewDelta)}`
                  : `${meta.label} ${value}%`
              }
            >
              {/* 选择确认后的一次性上浮黄色加减提示与背景脉冲 */}
              {committedDelta !== 0 && changeWave ? (
                <span
                  key={`${key}-burst-${changeWave.seq}`}
                  className={
                    committedDelta > 0
                      ? "deck-meter-burst is-up"
                      : "deck-meter-burst is-down"
                  }
                  aria-hidden="true"
                >
                  {formatSignedDelta(committedDelta)}
                </span>
              ) : null}

              <div className="deck-meter-head">
                <span className="deck-meter-icon">
                  <MeterIcon icon={meta.icon} />
                </span>
                <span className="deck-meter-nums">
                  <span
                    key={committedDelta !== 0 && changeWave ? `${key}-val-${changeWave.seq}` : `${key}-val`}
                    className={
                      committedDelta !== 0
                        ? "deck-meter-value is-changed"
                        : "deck-meter-value"
                    }
                  >
                    <AnimatedMeterValue value={value} />
                  </span>
                  {previewDelta !== 0 ? (
                    <span
                      className={
                        previewDelta > 0
                          ? "deck-meter-preview is-up"
                          : "deck-meter-preview is-down"
                      }
                      aria-hidden="true"
                    >
                      {formatSignedDelta(previewDelta)}
                    </span>
                  ) : null}
                </span>
              </div>

              <span className="deck-meter-track" aria-hidden="true">
                <span className="deck-meter-fill" style={{ width: `${value}%` }} />
                {/* 滑动未松手时，在进度条上预览即将增加/减少的黄色区段 */}
                {previewDelta > 0 ? (
                  <span
                    className="deck-meter-ghost is-up"
                    style={{ left: `${value}%`, width: `${previewNext - value}%` }}
                  />
                ) : null}
                {previewDelta < 0 ? (
                  <span
                    className="deck-meter-ghost is-down"
                    style={{ left: `${previewNext}%`, width: `${value - previewNext}%` }}
                  />
                ) : null}
                {/* 确认选择后，在变化区段闪过一道黄色动效尾迹 */}
                {committedDelta !== 0 && changeWave ? (
                  <span
                    key={`${key}-trail-${changeWave.seq}`}
                    className={
                      committedDelta > 0
                        ? "deck-meter-trail is-up"
                        : "deck-meter-trail is-down"
                    }
                    style={{
                      left: `${Math.min(committedFrom, value)}%`,
                      width: `${Math.abs(value - committedFrom)}%`,
                    }}
                  />
                ) : null}
              </span>
              <span className="deck-meter-label" aria-hidden="true">
                {meta.label}
              </span>
            </div>
          );
        })}
      </div>

      <div className="deck-stage deck-stage-illustrated">
        <div className="deck-stack deck-stack-illustrated">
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
              <span className="deck-tag">{card.title}</span>
            </div>

            <div className="deck-art" aria-hidden="true">
              <Image
                src={`/matching/reigns/${card.illustrationKey ?? card.id}.webp`}
                alt=""
                fill
                unoptimized
                loading="eager"
                draggable={false}
              />
            </div>

            <div className="deck-card-body">
              <h2 className="deck-statement" id="deck-heading">
                {card.prompt}
              </h2>
            </div>

            <p className="deck-card-foot">
              <span>← {card.left.label}</span>
              <span>{card.right.label} →</span>
            </p>

            {/* 模仿首页的黑框黑文字选择印章：往左/往右滑未松手即清晰浮现 */}
            <span
              className={
                readySide === "right"
                  ? "deck-stamp deck-stamp-yes is-ready"
                  : "deck-stamp deck-stamp-yes"
              }
              style={{
                opacity: stampRight,
                transform: `rotate(-10deg) scale(${0.92 + stampRight * 0.1})`,
              }}
              aria-hidden="true"
            >
              {card.right.label}
            </span>
            <span
              className={
                readySide === "left"
                  ? "deck-stamp deck-stamp-no is-ready"
                  : "deck-stamp deck-stamp-no"
              }
              style={{
                opacity: stampLeft,
                transform: `rotate(10deg) scale(${0.92 + stampLeft * 0.1})`,
              }}
              aria-hidden="true"
            >
              {card.left.label}
            </span>
          </div>
        </div>
      </div>

      <div className="deck-choices">
        <button
          type="button"
          className={
            dragSide === "left" ? "deck-choice deck-choice-no is-active" : "deck-choice deck-choice-no"
          }
          onClick={() => commit("left")}
          onPointerEnter={() => setHoveredSide("left")}
          onPointerLeave={() => setHoveredSide((prev) => (prev === "left" ? null : prev))}
          onFocus={() => setHoveredSide("left")}
          onBlur={() => setHoveredSide((prev) => (prev === "left" ? null : prev))}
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
          className={
            dragSide === "right" ? "deck-choice deck-choice-yes is-active" : "deck-choice deck-choice-yes"
          }
          onClick={() => commit("right")}
          onPointerEnter={() => setHoveredSide("right")}
          onPointerLeave={() => setHoveredSide((prev) => (prev === "right" ? null : prev))}
          onFocus={() => setHoveredSide("right")}
          onBlur={() => setHoveredSide((prev) => (prev === "right" ? null : prev))}
          disabled={Boolean(leaving)}
        >
          <span className="deck-choice-text">
            <span className="deck-choice-main">{card.right.label}</span>
            <span className="deck-choice-sub">{card.right.detail}</span>
          </span>
          <span className="deck-choice-key">→</span>
        </button>
      </div>
      <p className="deck-hint">可以先看几秒。左右滑、点按钮或按方向键选择，也可以撤回上一张。</p>
      {onOpenBlindbox ? (
        <p className="deck-blindbox-row">
          <button type="button" className="deck-blindbox-link" onClick={onOpenBlindbox}>
            不想先答题？试试 D20 全方向随机盲盒 →
          </button>
        </p>
      ) : null}
    </section>
  );
}
