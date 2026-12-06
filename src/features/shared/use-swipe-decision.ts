"use client";

/**
 * 左右滑动判定：卡牌交互的公共逻辑（匹配页的十张判断 + 首页的身份选择）。
 *
 * 只负责「位移 → 出卡 → 回调」，不关心卡片长什么样：
 *  · 指针按下后按水平位移跟手，松手超过阈值即判定；
 *  · 判定时卡片先飞出（`flyOutMs`），动画结束再回调，避免页面上瞬间换内容；
 *  · ← / → 键等价于滑动；`disabled` 时全部忽略。
 *
 * 卡片自身用 `dx` 做 transform，用 `leaving` 做禁用与出卡状态。
 */
import { useCallback, useEffect, useRef, useState } from "react";

export type SwipeDirection = "left" | "right";

export interface SwipeDecisionOptions {
  disabled?: boolean;
  /** 判定阈值（px），默认 84。 */
  threshold?: number;
  /** 飞出动画时长（ms），默认 190。 */
  flyOutMs?: number;
  onDecide: (direction: SwipeDirection) => void;
}

export interface SwipeDecision {
  dx: number;
  dragging: boolean;
  leaving: SwipeDirection | null;
  commit: (direction: SwipeDirection) => void;
  handlers: {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => void;
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => void;
    onPointerCancel: (event: React.PointerEvent<HTMLElement>) => void;
  };
}

export function useSwipeDecision({
  disabled = false,
  threshold = 84,
  flyOutMs = 190,
  onDecide,
}: SwipeDecisionOptions): SwipeDecision {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [leaving, setLeaving] = useState<SwipeDirection | null>(null);
  const startRef = useRef<{ x: number; id: number } | null>(null);
  const timerRef = useRef<number | null>(null);
  const decideRef = useRef(onDecide);

  useEffect(() => {
    decideRef.current = onDecide;
  }, [onDecide]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const commit = useCallback(
    (direction: SwipeDirection) => {
      if (disabled || timerRef.current !== null) return;
      setLeaving(direction);
      setDragging(false);
      setDx(direction === "right" ? 560 : -560);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setDx(0);
        setLeaving(null);
        decideRef.current(direction);
      }, flyOutMs);
    },
    [disabled, flyOutMs],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        commit("left");
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        commit("right");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commit]);

  function onPointerDown(event: React.PointerEvent<HTMLElement>) {
    if (disabled || leaving) return;
    startRef.current = { x: event.clientX, id: event.pointerId };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<HTMLElement>) {
    const start = startRef.current;
    if (!start || start.id !== event.pointerId) return;
    setDx(Math.max(-320, Math.min(320, event.clientX - start.x)));
  }

  function onPointerUp(event: React.PointerEvent<HTMLElement>) {
    const start = startRef.current;
    if (!start || start.id !== event.pointerId) return;
    startRef.current = null;
    setDragging(false);
    if (Math.abs(dx) >= threshold) commit(dx > 0 ? "right" : "left");
    else setDx(0);
  }

  return {
    dx,
    dragging,
    leaving,
    commit,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}
