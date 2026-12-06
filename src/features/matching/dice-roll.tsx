"use client";

/**
 * 兴趣检定的骰子舞台（D20）。
 *
 * ## 动画
 *
 * 1. **起跳**：外面一层 `.d20-hop` 播一遍弹跳关键帧（CSS），骰子离地、落下、再小弹；
 * 2. **翻滚**：`requestAnimationFrame` 里算四元数 —— 从当前姿态 slerp 到目标姿态，
 *    再叠一个绕固定斜轴转两整圈的旋转。`easeOutQuart` 让开头快、最后慢下来；
 * 3. **定面**：目标姿态由 `rotationForFace()` 算好，保证结果面**法线朝上、数字朝前**，
 *    不是随便停下。
 *
 * 为什么不用 CSS `transition` 直接插值 `matrix3d`：CSS 对矩阵是逐元素线性插值，
 * 中间会“压扁”；四元数 slerp 才是刚体旋转。20 个面每帧只改骰子容器一个
 * `transform`，DOM 写入走 ref，不进 React state，避免 60fps 重渲染 20 个 SVG 面。
 *
 * ## 结果面为什么朝上
 *
 * 舞台整体后仰 58°，骰子平放在桌面上，结果面朝上、数字朝前 —— 既符合
 * 「朝上的面就是结果」，又能看清数字。`rotationForFace()` 的测试把这个姿态钉死了。
 *
 * 无障碍：整个舞台是一个 `<button>`，键盘可投；骰子 `aria-hidden`，结果由旁边
 * `role="status"` 播报。`prefers-reduced-motion` 下不播动画，直接摆出结果。
 */
import { useEffect, useRef, useState, type CSSProperties, type Ref } from "react";

import {
  D20_FACES,
  FACE_SIZE_PX,
  IDLE_QUATERNION,
  ROLL_AXIS,
  faceByNumber,
  quatAxisAngle,
  quatFromMat3,
  quatMultiply,
  quatSlerp,
  quatToCssMatrix,
  rotationForFace,
  type Quat,
} from "./d20";
import { DirectionGlyph } from "./direction-icons";
import { directionByFace } from "./interest-directions";

const ROLL_MS = 2800;
const ROLL_TURNS = 2;
const PREVIEW_MS = 260;
const IDLE_STYLE: CSSProperties = {
  transform: quatToCssMatrix(IDLE_QUATERNION),
  "--face-size": `${FACE_SIZE_PX}px`,
} as CSSProperties;

export interface DiceRollProps {
  /** 已经确定的骰面；`null` = 还没投过。 */
  face: number | null;
  previewFace: number | null;
  disabled: boolean;
  rolling: boolean;
  /** 可选按钮 ID（默认 `interest-dice-roll`）。 */
  id?: string;
  /** 紧凑模式：用于结算页「微调与灵感探索」常驻小舞台。 */
  compact?: boolean;
  /** 供外部 CTA 按钮（如「摇一次灵感暴击」）触发同一次物理翻滚。 */
  buttonRef?: Ref<HTMLButtonElement>;
  /** 自定义待投掷提示文案。 */
  idleHint?: string;
  /** 自定义已落面提示文案。 */
  landedHint?: (directionName: string) => string;
  /**
   * 点击骰子时调用。父组件在这里决定这一轮的结果，并把骰面**返回**给骰子：
   * 骰子用它算终点姿态。父组件内部照常更新自己的结果状态。
   */
  onRequestRoll: () => number;
  /** 动画结束回调；由父组件把 `rolling` 关掉。 */
  onSettled: () => void;
}

export function DiceRoll({
  face,
  previewFace,
  disabled,
  rolling,
  id = "interest-dice-roll",
  compact = false,
  buttonRef,
  idleHint,
  landedHint,
  onRequestRoll,
  onSettled,
}: DiceRollProps) {
  const [reduceMotion, setReduceMotion] = useState(false);
  const dieRef = useRef<HTMLSpanElement | null>(null);
  const quatRef = useRef<Quat>(IDLE_QUATERNION);
  const rafRef = useRef<number | null>(null);
  const previewRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const settledRef = useRef(onSettled);

  useEffect(() => {
    settledRef.current = onSettled;
  }, [onSettled]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduceMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  function applyQuat(quaternion: Quat) {
    quatRef.current = quaternion;
    if (dieRef.current) dieRef.current.style.transform = quatToCssMatrix(quaternion);
  }

  useEffect(() => {
    if (rolling || face !== null) return;

    const target = previewFace === null
      ? IDLE_QUATERNION
      : quatFromMat3(rotationForFace(faceByNumber(previewFace)));
    if (reduceMotion) {
      applyQuat(target);
      return;
    }

    const start = quatRef.current;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / PREVIEW_MS);
      applyQuat(quatSlerp(start, target, 1 - (1 - progress) ** 3));
      previewRef.current = progress < 1 ? requestAnimationFrame(tick) : null;
    };
    previewRef.current = requestAnimationFrame(tick);
    return () => {
      if (previewRef.current !== null) cancelAnimationFrame(previewRef.current);
      previewRef.current = null;
    };
  }, [face, previewFace, reduceMotion, rolling]);

  function handleClick() {
    if (disabled || rolling) return;
    if (previewRef.current !== null) {
      cancelAnimationFrame(previewRef.current);
      previewRef.current = null;
    }

    /* 先拿到结果，再启动动画：终点姿态和父组件的状态来自同一个骰面。 */
    const nextFace = onRequestRoll();
    if (!Number.isInteger(nextFace) || nextFace < 1 || nextFace > 20) return;
    const target = quatFromMat3(rotationForFace(faceByNumber(nextFace)));

    if (reduceMotion) {
      applyQuat(target);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => settledRef.current(), 80);
      return;
    }

    const start = quatRef.current;
    const startedAt = performance.now();
    const settle = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      applyQuat(target);
      settledRef.current();
    };

    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / ROLL_MS);
      /* 先快后慢：最后 0.5 秒能看清面在转，落点不突兀。 */
      const eased = 1 - Math.pow(1 - progress, 4);
      const spin = quatAxisAngle(ROLL_AXIS, Math.PI * 2 * ROLL_TURNS * eased);
      applyQuat(quatMultiply(spin, quatSlerp(start, target, eased)));

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        settle();
      }
    };

    rafRef.current = requestAnimationFrame(tick);

    /*
     * 兜底：后台标签页/无头浏览器里 rAF 可能被节流甚至不跑。
     * 到点直接摆出结果，页面不会永远停在“骰子在滚”。
     */
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(settle, ROLL_MS + 260);
  }

  const state = rolling ? "rolling" : face !== null ? "landed" : previewFace !== null ? "preview" : "idle";
  const landedName = face === null ? null : directionByFace(face)?.name ?? null;

  return (
    <button
      ref={buttonRef}
      type="button"
      id={id}
      className={compact ? "dice-stage dice-stage-compact" : "dice-stage"}
      data-state={state}
      onClick={handleClick}
      aria-disabled={rolling || disabled}
      aria-label={
        rolling
          ? "骰子滚动中"
          : landedName
            ? `再投一次 D20 兴趣骰，当前朝上的面是「${landedName}」`
            : idleHint ?? "投掷并揭晓"
      }
    >
      <span className="dice-aura" aria-hidden="true">
        <span className="dice-ring dice-ring-a" />
        <span className="dice-ring dice-ring-b" />
        <span className="dice-burst" />
      </span>

      <span className="d20-viewport" aria-hidden="true">
        <span className="dice-hop">
          <span className="d20-table">
            <span className="d20-die" ref={dieRef} style={IDLE_STYLE}>
              {D20_FACES.map((item) => (
                <span
                  key={item.face}
                  className={
                    !rolling && (face ?? previewFace) === item.face
                      ? `d20-face d20-face-${item.face} is-landed`
                      : `d20-face d20-face-${item.face}`
                  }
                  style={{ transform: item.matrix3d }}
                >
                  <svg
                    viewBox="0 0 200 200"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={4.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polygon points="200,100 50,13.4 50,186.6" />
                    <g transform="translate(55 55) scale(0.9)">
                      <DirectionGlyph id={directionByFace(item.face)?.id ?? ""} />
                    </g>
                  </svg>
                </span>
              ))}
            </span>
          </span>
        </span>
      </span>

      <span className="dice-floor" aria-hidden="true" />
      <span className="dice-streaks" aria-hidden="true">
        {Array.from({ length: 7 }, (_, index) => (
          <span key={index} className="dice-streak" style={{ "--i": index } as CSSProperties} />
        ))}
      </span>

      <span className="dice-hint" aria-hidden="true">
        {rolling
          ? "骰子在滚……"
          : landedName
            ? landedHint
              ? landedHint(landedName)
              : `${landedName} 朝上 · 点击再投`
            : disabled
              ? "暂不可投掷"
              : idleHint ?? "投掷并揭晓"}
      </span>
    </button>
  );
}
