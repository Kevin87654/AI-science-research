"use client";

/**
 * 20 个兴趣方向的图标（线稿，100×100 坐标系）。
 *
 * 骰面上不再印点数，而是每个方向一个图标：图形学画线框立方体、视觉画眼睛、
 * 数据库画圆柱、网络安全画盾牌……一眼能认出方向。图例和结果页复用同一套，
 * 保证「骰子上的图标 = 图例里的方向」。
 *
 * 为什么是线稿：骰子面是象牙白三角面，线稿在 70px 和 18px 两个尺寸下都能看清；
 * 填充色一多，小尺寸会糊成一团。实心点只用于节点/瞳孔这类需要强调的地方。
 */
import type { CSSProperties } from "react";

export function DirectionGlyph({ id }: { id: string }) {
  switch (id) {
    case "graphics":
      /* 线框立方体：图形学/可视计算 */
      return (
        <>
          <path d="M30 40h32v32H30zM42 28h32v32H42z" />
          <path d="M30 40l12-12M62 40l12-12M62 72l12-12M30 72l12 12" />
        </>
      );
    case "vision":
      /* 眼睛 + 瞳孔 */
      return (
        <>
          <path d="M16 50c10-15 23-23 34-23s24 8 34 23c-10 15-23 23-34 23S26 65 16 50z" />
          <circle cx="50" cy="50" r="11" />
          <circle cx="50" cy="50" r="3.5" fill="currentColor" stroke="none" />
        </>
      );
    case "multimodal":
      /* 三个交叠的圆：文本 / 图像 / 语音 */
      return (
        <>
          <circle cx="50" cy="34" r="17" />
          <circle cx="35" cy="61" r="17" />
          <circle cx="65" cy="61" r="17" />
        </>
      );
    case "nlp":
      /* 知识图谱：节点 + 边 */
      return (
        <>
          <path d="M28 30l40-4M28 30l10 40M68 26l6 40M38 70l30-4" />
          <circle cx="28" cy="30" r="5.5" />
          <circle cx="68" cy="26" r="5.5" />
          <circle cx="38" cy="70" r="5.5" />
          <circle cx="74" cy="66" r="5.5" />
        </>
      );
    case "ml":
      /* 散点 + 趋势线 */
      return (
        <>
          <path d="M22 22v58h58" />
          <path d="M28 68l12-12 10 6 18-24" />
          <circle cx="32" cy="64" r="3.5" fill="currentColor" stroke="none" />
          <circle cx="44" cy="56" r="3.5" fill="currentColor" stroke="none" />
          <circle cx="56" cy="62" r="3.5" fill="currentColor" stroke="none" />
          <circle cx="66" cy="44" r="3.5" fill="currentColor" stroke="none" />
        </>
      );
    case "recsys":
      /* 卡片 + 星标：推荐 */
      return (
        <>
          <path d="M36 28h34v38H36z" />
          <path d="M30 36v38h34" />
          <path d="M53 38l3.6 7.4 8.2 1.2-5.9 5.7 1.4 8.1-7.3-3.9-7.3 3.9 1.4-8.1-5.9-5.7 8.2-1.2z" />
        </>
      );
    case "ai":
      /* 三层神经网络 */
      return (
        <>
          <path d="M28 34l22-6 22 6M28 34l22 16 22-16M28 34l22 38 22-38M50 28l0 22M50 50l0 22" />
          <circle cx="28" cy="34" r="5" />
          <circle cx="28" cy="66" r="5" />
          <circle cx="72" cy="34" r="5" />
          <circle cx="72" cy="66" r="5" />
          <circle cx="50" cy="28" r="5" />
          <circle cx="50" cy="50" r="5" />
          <circle cx="50" cy="72" r="5" />
        </>
      );
    case "embodied":
      /* 机器人头 */
      return (
        <>
          <rect x="32" y="36" width="36" height="30" rx="6" />
          <path d="M50 36V24" />
          <circle cx="50" cy="21" r="3.5" fill="currentColor" stroke="none" />
          <circle cx="43" cy="49" r="3.2" fill="currentColor" stroke="none" />
          <circle cx="57" cy="49" r="3.2" fill="currentColor" stroke="none" />
          <path d="M43 58h14" />
        </>
      );
    case "chip":
      /* CPU 芯片 */
      return (
        <>
          <rect x="30" y="30" width="40" height="40" />
          <rect x="43" y="43" width="14" height="14" />
          <path d="M30 38H18M30 50H18M30 62H18M70 38h12M70 50h12M70 62h12M38 30V18M50 30V18M62 30V18M38 70v12M50 70v12M62 70v12" />
        </>
      );
    case "hpc":
      /* 三台并排/堆叠的服务器 */
      return (
        <>
          <rect x="28" y="24" width="44" height="16" />
          <rect x="28" y="44" width="44" height="16" />
          <rect x="28" y="64" width="44" height="16" />
          <circle cx="37" cy="32" r="2.4" fill="currentColor" stroke="none" />
          <circle cx="37" cy="52" r="2.4" fill="currentColor" stroke="none" />
          <circle cx="37" cy="72" r="2.4" fill="currentColor" stroke="none" />
        </>
      );
    case "cloud":
      /* 云 + 向下的箭头 */
      return (
        <>
          <path d="M30 56c-7 0-12-5-12-11s5-11 12-11c2-7 8-12 16-12 9 0 16 6 17 14 6 0 11 4 11 10s-5 10-11 10z" />
          <path d="M50 60v14M44 68l6 6 6-6" />
          <path d="M36 82h28" />
        </>
      );
    case "network":
      /* 中心节点 + 四个外围节点 */
      return (
        <>
          <path d="M50 50L28 28M50 50l22-18M50 50L30 74M50 50l22 22M28 28l22-8 22 10" />
          <circle cx="50" cy="50" r="6" />
          <circle cx="28" cy="28" r="5" />
          <circle cx="72" cy="30" r="5" />
          <circle cx="30" cy="74" r="5" />
          <circle cx="72" cy="72" r="5" />
        </>
      );
    case "wireless":
      /* 手机 + 信号 */
      return (
        <>
          <rect x="34" y="26" width="28" height="48" rx="5" />
          <path d="M43 66h10" />
          <path d="M68 34c4 4 6 9 6 15M74 27c7 6 10 14 10 22" />
        </>
      );
    case "security":
      /* 盾牌 + 锁孔 */
      return (
        <>
          <path d="M50 20l26 9v20c0 16-10 27-26 33-16-6-26-17-26-33V29z" />
          <circle cx="50" cy="47" r="6" />
          <path d="M50 53v10" />
        </>
      );
    case "se":
      /* 代码括号 + 斜杠 */
      return (
        <>
          <path d="M38 32L20 50l18 18M62 32l18 18-18 18M56 26L44 74" />
        </>
      );
    case "database":
      /* 数据库圆柱 */
      return (
        <>
          <ellipse cx="50" cy="26" rx="20" ry="7" />
          <path d="M30 26v44c0 4 9 7 20 7s20-3 20-7V26" />
          <path d="M30 44c0 4 9 7 20 7s20-3 20-7M30 60c0 4 9 7 20 7s20-3 20-7" />
        </>
      );
    case "hci":
      /* 屏幕 + 光标 */
      return (
        <>
          <rect x="20" y="26" width="60" height="40" rx="3" />
          <path d="M42 72h16M50 66v6" />
          <path d="M52 40l18 8-8 2 5 10-5 2-5-10-5 5z" fill="currentColor" stroke="none" />
        </>
      );
    case "biomed":
      /* 心形 + 心电 */
      return (
        <>
          <path d="M50 78C28 62 20 44 30 34c7-7 17-4 20 4 3-8 13-11 20-4 10 10 2 28-20 44z" />
          <path d="M30 52h8l4-8 6 16 4-8h12" />
        </>
      );
    case "remote":
      /* 卫星 */
      return (
        <>
          <rect x="42" y="42" width="16" height="16" rx="2" />
          <rect x="14" y="44" width="24" height="12" />
          <rect x="62" y="44" width="24" height="12" />
          <path d="M38 50h4M58 50h4M50 42V28M42 24a10 10 0 0 1 16 0" />
        </>
      );
    case "optimize":
      /* 靶心 + 箭 */
      return (
        <>
          <circle cx="62" cy="40" r="17" />
          <circle cx="62" cy="40" r="8" />
          <circle cx="62" cy="40" r="2.4" fill="currentColor" stroke="none" />
          <path d="M26 74L56 46M26 74l13-2-11-11z" />
        </>
      );
    default:
      return <circle cx="50" cy="50" r="16" />;
  }
}

export function DirectionIcon({
  id,
  className,
  style,
}: {
  id: string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      style={style}
      fill="none"
      stroke="currentColor"
      strokeWidth={4.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <DirectionGlyph id={id} />
    </svg>
  );
}
