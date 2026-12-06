/**
 * 施恩 8 锚自画像：八轴雷达图（纯 SVG，不依赖图表库）。
 *
 * 数据直接来自引擎的 8 锚向量（0–1），与匹配计算同源；这里只做展示。
 */
import type { ScheinAnchorKey, ScheinAnchorVector } from "../../contracts/matching-model.ts";
import { SCHEIN_ANCHOR_KEYS, SCHEIN_ANCHOR_META } from "./model-config";

const SIZE = 300;
const CENTER = SIZE / 2;
const RADIUS = 92;
const RINGS = [0.25, 0.5, 0.75, 1];

function axisPoint(index: number, ratio: number, radius = RADIUS): [number, number] {
  const angle = -Math.PI / 2 + (index * Math.PI * 2) / SCHEIN_ANCHOR_KEYS.length;
  return [
    Number((CENTER + Math.cos(angle) * radius * ratio).toFixed(2)),
    Number((CENTER + Math.sin(angle) * radius * ratio).toFixed(2)),
  ];
}

function polygon(ratios: readonly number[], radius = RADIUS): string {
  return SCHEIN_ANCHOR_KEYS.map((_, index) => axisPoint(index, ratios[index], radius).join(",")).join(" ");
}

export function AnchorRadar({ anchors }: { anchors: ScheinAnchorVector }) {
  const values = SCHEIN_ANCHOR_KEYS.map((key) => Math.min(1, Math.max(0, anchors[key])));
  const ringPoints = RINGS.map((ratio) =>
    polygon(SCHEIN_ANCHOR_KEYS.map(() => ratio)),
  );

  return (
    <svg
      className="anchor-radar"
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      role="img"
      aria-label={`施恩 8 锚雷达图：${SCHEIN_ANCHOR_KEYS.map(
        (key) => `${SCHEIN_ANCHOR_META[key].shortLabel} ${Math.round(anchors[key] * 100)}`,
      ).join("，")}`}
    >
      {ringPoints.map((points, index) => (
        <polygon
          key={RINGS[index]}
          points={points}
          fill="none"
          stroke="var(--line)"
          strokeWidth={index === RINGS.length - 1 ? 1.2 : 0.8}
        />
      ))}

      {SCHEIN_ANCHOR_KEYS.map((key, index) => {
        const [x, y] = axisPoint(index, 1);
        return <line key={key} x1={CENTER} y1={CENTER} x2={x} y2={y} stroke="var(--line-soft)" strokeWidth={0.8} />;
      })}

      <polygon
        points={polygon(values)}
        fill="rgba(244, 201, 93, 0.4)"
        stroke="var(--ink)"
        strokeWidth={1.4}
        strokeLinejoin="round"
      />

      {SCHEIN_ANCHOR_KEYS.map((key, index) => {
        const [x, y] = axisPoint(index, values[index]);
        return <circle key={`${key}-dot`} cx={x} cy={y} r={2.4} fill="var(--ink)" />;
      })}

      {SCHEIN_ANCHOR_KEYS.map((key: ScheinAnchorKey, index) => {
        const angle = -Math.PI / 2 + (index * Math.PI * 2) / SCHEIN_ANCHOR_KEYS.length;
        const [x, y] = axisPoint(index, 1, RADIUS + 22);
        const cos = Math.cos(angle);
        const anchor = cos > 0.35 ? "start" : cos < -0.35 ? "end" : "middle";
        return (
          <text
            key={`${key}-label`}
            x={x}
            y={y + (Math.sin(angle) < -0.5 ? -2 : Math.sin(angle) > 0.5 ? 8 : 3)}
            textAnchor={anchor}
            className="anchor-radar-label"
          >
            {SCHEIN_ANCHOR_META[key].shortLabel}
          </text>
        );
      })}
    </svg>
  );
}
