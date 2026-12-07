"use client";

/**
 * 兴趣画像可视化 SVG 组件（遵循全站浅色黑白工业风：直角、细墨线、无辉光）。
 *
 * 1. `PredigerStarMap`：全宽交互式科研星图（980×600）+ 默认落点焦点放大 + 鼠标拖拽平移/缩放 + 框选开关控制坐标移动；
 * 2. `ScheinRadarChart`：施恩 8 锚多图层叠印雷达图（测算基准轮廓 + 当前生效轮廓 + 选中对比导师轮廓）；
 * 3. `AhpDonutChart` / `AnchorTierBarChart` / `TopsisTrackChart`：算法白盒透视可视化组件。
 */
import { useId, useRef, useState } from "react";
import type { PointerEvent, ReactNode, WheelEvent } from "react";

import type {
  EnrichedMentorProfile,
  MentorMatchResult,
  PredigerCoord,
  ScheinAnchorVector,
} from "@/contracts";
import { SCHEIN_ANCHOR_KEYS, SCHEIN_ANCHOR_META } from "./model-config";
import styles from "./profile-workbench.module.css";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 仅用于前端防重叠渲染的确定性微小哈希偏移（不影响后台真实匹配坐标） */
function visualJitter(id: string): { dx: number; dy: number } {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const angle = ((hash >>> 0) % 360) * (Math.PI / 180);
  const radius = 0.016 + (((hash >>> 12) % 100) / 100) * 0.032;
  return {
    dx: Math.cos(angle) * radius,
    dy: Math.sin(angle) * radius,
  };
}

export interface PredigerStarMapProps {
  studentCoord: PredigerCoord;
  computedCoord: PredigerCoord;
  isOverridden: boolean;
  mentors: readonly EnrichedMentorProfile[];
  topMatches: readonly MentorMatchResult[];
  selectedMentorId: string | null;
  onSelectMentor: (mentorId: string) => void;
  /** 可选：提供时显示「开启坐标移动」开关，缺省则为只读浏览模式。 */
  onPickCoord?: (coord: PredigerCoord) => void;
  /** 可选：在只读模式下替换工具栏左侧区域（如全院 / 当前方向切换胶囊）。 */
  toolbarLeft?: ReactNode;
  /** 可选：王权 13 步探索轨迹折线，叠画在星图坐标系内。 */
  trajectory?: readonly PredigerCoord[];
  /** 可选：自定义图例右侧操作提示。 */
  legendHint?: string;
}

const STAR_W = 980;
const STAR_H = 600;
const PAD_X = 64;
const PAD_Y = 46;
const PLOT_W = STAR_W - PAD_X * 2;
const PLOT_H = STAR_H - PAD_Y * 2;

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const DEFAULT_FOCUS_ZOOM = 2.4;

interface CameraState {
  mode: "follow" | "free";
  zoom: number;
  cx: number;
  cy: number;
}

interface ViewportBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  cy: number;
}

function resolveViewport(
  camera: CameraState,
  studentCoord: PredigerCoord,
): ViewportBounds {
  const zoom = clamp(camera.zoom, MIN_ZOOM, MAX_ZOOM);
  const halfSpan = 1 / zoom;
  if (zoom <= 1.001) {
    return { minX: -1, maxX: 1, minY: -1, maxY: 1, cx: 0, cy: 0 };
  }
  const rawCx = camera.mode === "follow" ? studentCoord.x : camera.cx;
  const rawCy = camera.mode === "follow" ? studentCoord.y : camera.cy;
  const maxOffset = Math.max(0, 1.08 - halfSpan);
  const cx = clamp(rawCx, -maxOffset, maxOffset);
  const cy = clamp(rawCy, -maxOffset, maxOffset);
  return {
    minX: cx - halfSpan,
    maxX: cx + halfSpan,
    minY: cy - halfSpan,
    maxY: cy + halfSpan,
    cx,
    cy,
  };
}

function projectX(dataX: number, view: ViewportBounds): number {
  return PAD_X + ((dataX - view.minX) / (view.maxX - view.minX)) * PLOT_W;
}

function projectY(dataY: number, view: ViewportBounds): number {
  return PAD_Y + ((view.maxY - dataY) / (view.maxY - view.minY)) * PLOT_H;
}

interface PlacedLabel {
  mentor: EnrichedMentorProfile;
  mx: number;
  my: number;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  text: string;
  isSelected: boolean;
}

/** 为视野内高亮导师铭牌做确定性防重叠排布，同时避让用户当前坐标点 */
function layoutMentorLabels(
  highlighted: readonly EnrichedMentorProfile[],
  matchById: ReadonlyMap<string, MentorMatchResult>,
  selectedMentorId: string | null,
  view: ViewportBounds,
  studentPx: number,
  studentPy: number,
): PlacedLabel[] {
  const placed: PlacedLabel[] = [];
  const candidates = highlighted
    .map((mentor) => {
      const jitter = visualJitter(mentor.mentorId);
      const dataX = clamp(mentor.prediger.x + jitter.dx, -1, 1);
      const dataY = clamp(mentor.prediger.y + jitter.dy, -1, 1);
      const mx = projectX(dataX, view);
      const my = projectY(dataY, view);
      const match = matchById.get(mentor.mentorId);
      const text = match ? `${mentor.name} ${match.fitScore.toFixed(0)}%` : mentor.name;
      const boxW = Math.max(76, text.length * 10 + 18);
      const boxH = 24;
      const inPlot =
        mx >= PAD_X - 4 &&
        mx <= PAD_X + PLOT_W + 4 &&
        my >= PAD_Y - 4 &&
        my <= PAD_Y + PLOT_H + 4;
      return {
        mentor,
        mx,
        my,
        text,
        boxW,
        boxH,
        inPlot,
        isSelected: mentor.mentorId === selectedMentorId,
      };
    })
    .filter((item) => item.inPlot)
    .sort((a, b) => Number(b.isSelected) - Number(a.isSelected) || a.my - b.my);

  const offsets: ReadonlyArray<readonly [number, number]> = [
    [18, -12],
    [-18, -12],
    [18, -42],
    [18, 18],
    [-18, -42],
    [-18, 18],
    [28, -72],
    [28, 48],
    [-28, -72],
    [-28, 48],
    [54, -12],
    [-54, -12],
    [54, -42],
    [54, 18],
    [-54, -42],
    [-54, 18],
  ];

  const studentBox = {
    x: studentPx - 14,
    y: studentPy - 14,
    w: 28,
    h: 28,
  };

  for (const item of candidates) {
    let bestX = clamp(item.mx + 18, PAD_X + 6, STAR_W - PAD_X - item.boxW - 6);
    let bestY = clamp(item.my - item.boxH / 2, PAD_Y + 6, STAR_H - PAD_Y - item.boxH - 6);

    for (const [ox, oy] of offsets) {
      const rawX = ox >= 0 ? item.mx + ox : item.mx + ox - item.boxW;
      const cx = clamp(rawX, PAD_X + 6, STAR_W - PAD_X - item.boxW - 6);
      const cy = clamp(item.my + oy, PAD_Y + 6, STAR_H - PAD_Y - item.boxH - 6);

      const hitsStudent =
        cx < studentBox.x + studentBox.w &&
        cx + item.boxW > studentBox.x &&
        cy < studentBox.y + studentBox.h &&
        cy + item.boxH > studentBox.y;

      const collides =
        hitsStudent ||
        placed.some(
          (other) =>
            cx < other.boxX + other.boxW + 8 &&
            cx + item.boxW + 8 > other.boxX &&
            cy < other.boxY + other.boxH + 6 &&
            cy + item.boxH + 6 > other.boxY,
        );

      if (!collides) {
        bestX = cx;
        bestY = cy;
        break;
      }
    }

    placed.push({
      mentor: item.mentor,
      mx: item.mx,
      my: item.my,
      boxX: bestX,
      boxY: bestY,
      boxW: item.boxW,
      boxH: item.boxH,
      text: item.text,
      isSelected: item.isSelected,
    });
  }

  return placed;
}

function formatTick(value: number): string {
  if (Math.abs(value) < 0.001) return "0.0";
  return value > 0 ? `+${value.toFixed(1)}` : value.toFixed(1);
}

export function PredigerStarMap({
  studentCoord,
  computedCoord,
  isOverridden,
  mentors,
  topMatches,
  selectedMentorId,
  onSelectMentor,
  onPickCoord,
  toolbarLeft,
  trajectory,
  legendHint,
}: PredigerStarMapProps) {
  const clipId = useId();
  const [allowMoveCoord, setAllowMoveCoord] = useState(false);
  const canMoveCoord = Boolean(onPickCoord) && allowMoveCoord;
  const [camera, setCamera] = useState<CameraState>({
    mode: "follow",
    zoom: DEFAULT_FOCUS_ZOOM,
    cx: studentCoord.x,
    cy: studentCoord.y,
  });
  const [isDragging, setIsDragging] = useState(false);

  const dragRef = useRef<{
    pointerId: number;
    kind: "pan" | "move-coord";
    startClientX: number;
    startClientY: number;
    startCx: number;
    startCy: number;
    moved: boolean;
  } | null>(null);

  const view = resolveViewport(camera, studentCoord);
  const top5Ids = new Set(topMatches.slice(0, 5).map((item) => item.mentorId));
  const matchById = new Map(topMatches.map((item) => [item.mentorId, item]));
  const studentPx = projectX(studentCoord.x, view);
  const studentPy = projectY(studentCoord.y, view);
  const computedPx = projectX(computedCoord.x, view);
  const computedPy = projectY(computedCoord.y, view);

  const highlightedMentors = mentors.filter(
    (mentor) => top5Ids.has(mentor.mentorId) || mentor.mentorId === selectedMentorId,
  );
  const placedLabels = layoutMentorLabels(
    highlightedMentors,
    matchById,
    selectedMentorId,
    view,
    studentPx,
    studentPy,
  );

  function clientToData(clientX: number, clientY: number, svgEl: SVGSVGElement): PredigerCoord {
    const rect = svgEl.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * STAR_W;
    const relY = ((clientY - rect.top) / rect.height) * STAR_H;
    const rawX = view.minX + ((relX - PAD_X) / PLOT_W) * (view.maxX - view.minX);
    const rawY = view.maxY - ((relY - PAD_Y) / PLOT_H) * (view.maxY - view.minY);
    return {
      x: Math.round(clamp(rawX, -1, 1) * 100) / 100,
      y: Math.round(clamp(rawY, -1, 1) * 100) / 100,
    };
  }

  function stepZoom(delta: number) {
    setCamera((prev) => {
      const nextZoom = Math.round(clamp(prev.zoom + delta, MIN_ZOOM, MAX_ZOOM) * 10) / 10;
      if (nextZoom <= 1.01) {
        return { mode: "free", zoom: 1, cx: 0, cy: 0 };
      }
      const currentView = resolveViewport(prev, studentCoord);
      return {
        mode: prev.mode,
        zoom: nextZoom,
        cx: currentView.cx,
        cy: currentView.cy,
      };
    });
  }

  function handleFocusStudent() {
    setCamera({
      mode: "follow",
      zoom: DEFAULT_FOCUS_ZOOM,
      cx: studentCoord.x,
      cy: studentCoord.y,
    });
  }

  function handleResetOverview() {
    setCamera({
      mode: "free",
      zoom: 1,
      cx: 0,
      cy: 0,
    });
  }

  function handlePointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    const target = event.target as SVGElement;
    if (target.dataset.mentorId) return;

    const svgEl = event.currentTarget;
    svgEl.setPointerCapture(event.pointerId);

    if (canMoveCoord && onPickCoord) {
      // 坐标移动模式下先锁定当前视野中心，防止拖点时画布跟着跳动
      setCamera((prev) => {
        if (prev.mode === "free") return prev;
        const currentView = resolveViewport(prev, studentCoord);
        return { mode: "free", zoom: prev.zoom, cx: currentView.cx, cy: currentView.cy };
      });
      dragRef.current = {
        pointerId: event.pointerId,
        kind: "move-coord",
        startClientX: event.clientX,
        startClientY: event.clientY,
        startCx: view.cx,
        startCy: view.cy,
        moved: false,
      };
      setIsDragging(true);
      onPickCoord(clientToData(event.clientX, event.clientY, svgEl));
      return;
    }

    dragRef.current = {
      pointerId: event.pointerId,
      kind: "pan",
      startClientX: event.clientX,
      startClientY: event.clientY,
      startCx: view.cx,
      startCy: view.cy,
      moved: false,
    };
    setIsDragging(true);
  }

  function handlePointerMove(event: PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const svgEl = event.currentTarget;
    if (drag.kind === "move-coord" && onPickCoord) {
      drag.moved = true;
      onPickCoord(clientToData(event.clientX, event.clientY, svgEl));
      return;
    }

    const dxPx = event.clientX - drag.startClientX;
    const dyPx = event.clientY - drag.startClientY;
    if (Math.abs(dxPx) > 2 || Math.abs(dyPx) > 2) {
      drag.moved = true;
    }

    const rect = svgEl.getBoundingClientRect();
    const plotPxW = (PLOT_W / STAR_W) * rect.width;
    const plotPxH = (PLOT_H / STAR_H) * rect.height;
    const spanX = view.maxX - view.minX;
    const spanY = view.maxY - view.minY;

    const nextCx = drag.startCx - (dxPx / plotPxW) * spanX;
    const nextCy = drag.startCy + (dyPx / plotPxH) * spanY;
    const halfSpan = 1 / camera.zoom;
    const maxOffset = Math.max(0, 1.08 - halfSpan);

    setCamera((prev) => ({
      mode: "free",
      zoom: prev.zoom,
      cx: clamp(nextCx, -maxOffset, maxOffset),
      cy: clamp(nextCy, -maxOffset, maxOffset),
    }));
  }

  function handlePointerEnd(event: PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setIsDragging(false);
  }

  function handleWheel(event: WheelEvent<SVGSVGElement>) {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    stepZoom(event.deltaY < 0 ? 0.4 : -0.4);
  }

  const majorTicks = [-1, -0.5, 0, 0.5, 1];
  const minorTicks = camera.zoom >= 1.8 ? [-0.75, -0.25, 0.25, 0.75] : [];
  const axisX = projectX(0, view);
  const axisY = projectY(0, view);

  const svgCursorClass = canMoveCoord
    ? styles.starSvgMove
    : isDragging
      ? styles.starSvgGrabbing
      : styles.starSvgPan;

  const isFocusedView = camera.mode === "follow" && camera.zoom >= 1.8;
  const isOverview = camera.zoom <= 1.01;
  const hasTrajectory = Boolean(trajectory && trajectory.length >= 2);
  const trajectoryPoints = hasTrajectory
    ? trajectory!.map((pt) => `${projectX(pt.x, view).toFixed(1)},${projectY(pt.y, view).toFixed(1)}`).join(" ")
    : "";

  return (
    <div className={styles.chartFrame}>
      {/* 星图顶部交互工具栏：坐标移动开关 / 自定义左侧控件 + 聚焦/缩放控制 */}
      <div className={styles.mapToolbar}>
        {onPickCoord ? (
          <label
            className={`${styles.mapModeToggle} ${allowMoveCoord ? styles.mapModeToggleActive : ""}`}
          >
            <input
              type="checkbox"
              className={styles.checkboxInput}
              checked={allowMoveCoord}
              onChange={(event) => setAllowMoveCoord(event.target.checked)}
            />
            <span>开启坐标移动（勾选后点击/拖拽可直接移动你的坐标）</span>
          </label>
        ) : (
          <div>{toolbarLeft ?? null}</div>
        )}

        <div className={styles.mapZoomGroup} aria-label="星图视野缩放控制">
          <button
            type="button"
            className={`${styles.btnSmall} ${isFocusedView ? styles.btnSmallActive : ""}`}
            onClick={handleFocusStudent}
          >
            聚焦我的落点
          </button>
          <button
            type="button"
            className={`${styles.btnSmall} ${isOverview ? styles.btnSmallActive : ""}`}
            onClick={handleResetOverview}
          >
            全院总览 (1×)
          </button>
          <div className={styles.mapZoomStepper}>
            <button
              type="button"
              className={styles.btnSmall}
              disabled={camera.zoom <= MIN_ZOOM}
              aria-label="缩小星图"
              onClick={() => stepZoom(-0.4)}
            >
              −
            </button>
            <span className={styles.mapZoomReadout}>{camera.zoom.toFixed(1)}×</span>
            <button
              type="button"
              className={styles.btnSmall}
              disabled={camera.zoom >= MAX_ZOOM}
              aria-label="放大星图"
              onClick={() => stepZoom(0.4)}
            >
              +
            </button>
          </div>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${STAR_W} ${STAR_H}`}
        className={`${styles.starSvg} ${svgCursorClass}`}
        role="img"
        aria-label="计院全院导师二维科研星图，支持拖拽平移视野与勾选开启坐标移动"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onWheel={handleWheel}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={PAD_X} y={PAD_Y} width={PLOT_W} height={PLOT_H} />
          </clipPath>
        </defs>

        {/* 主画布边框 */}
        <rect
          x={PAD_X}
          y={PAD_Y}
          width={PLOT_W}
          height={PLOT_H}
          fill="#ffffff"
          stroke="rgba(11,13,16,0.32)"
          strokeWidth={1.3}
        />

        {/* 四轴方向标签（画布外侧，不遮挡导师星点） */}
        <text x={STAR_W / 2} y={24} textAnchor="middle" fontSize="14" fontWeight="700" fill="#0b0d10">
          ↑ 前沿理论与新方法探索（+Y）
        </text>
        <text
          x={STAR_W / 2}
          y={STAR_H - 10}
          textAnchor="middle"
          fontSize="14"
          fontWeight="700"
          fill="#0b0d10"
        >
          ↓ 成熟工程与数据规律落地（-Y）
        </text>
        <text x={PAD_X} y={24} textAnchor="start" fontSize="12.5" fontWeight="600" fill="#555b61">
          ← 底层硬件 / 系统（-X）
        </text>
        <text
          x={STAR_W - PAD_X}
          y={24}
          textAnchor="end"
          fontSize="12.5"
          fontWeight="600"
          fill="#555b61"
        >
          用户交互 / 行业应用（+X） →
        </text>

        {/* 视野坐标刻度（画布外侧） */}
        {majorTicks.map((tick) => {
          const tx = projectX(tick, view);
          const ty = projectY(tick, view);
          return (
            <g key={`axis-tick-${tick}`}>
              {tx >= PAD_X + 12 && tx <= PAD_X + PLOT_W - 12 ? (
                <text
                  x={tx}
                  y={PAD_Y + PLOT_H + 17}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#666d74"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {formatTick(tick)}
                </text>
              ) : null}
              {ty >= PAD_Y + 12 && ty <= PAD_Y + PLOT_H - 12 ? (
                <text
                  x={PAD_X - 8}
                  y={ty + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#666d74"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {formatTick(tick)}
                </text>
              ) : null}
            </g>
          );
        })}

        {/* 裁剪区内部：网格、坐标轴、象限水印、连线、所有导师与用户落点 */}
        <g clipPath={`url(#${clipId})`}>
          {/* 细网格（放大后自动出现 0.25 细分网格） */}
          {minorTicks.map((tick) => (
            <g key={`minor-${tick}`}>
              <line
                x1={projectX(tick, view)}
                y1={PAD_Y}
                x2={projectX(tick, view)}
                y2={PAD_Y + PLOT_H}
                stroke="rgba(11,13,16,0.045)"
                strokeWidth={1}
              />
              <line
                x1={PAD_X}
                y1={projectY(tick, view)}
                x2={PAD_X + PLOT_W}
                y2={projectY(tick, view)}
                stroke="rgba(11,13,16,0.045)"
                strokeWidth={1}
              />
            </g>
          ))}

          {/* 主网格 */}
          {[-0.5, 0.5].map((tick) => (
            <g key={`grid-${tick}`}>
              <line
                x1={projectX(tick, view)}
                y1={PAD_Y}
                x2={projectX(tick, view)}
                y2={PAD_Y + PLOT_H}
                stroke="rgba(11,13,16,0.09)"
                strokeWidth={1}
              />
              <line
                x1={PAD_X}
                y1={projectY(tick, view)}
                x2={PAD_X + PLOT_W}
                y2={projectY(tick, view)}
                stroke="rgba(11,13,16,0.09)"
                strokeWidth={1}
              />
            </g>
          ))}

          {/* 数据边界框 [-1, 1] */}
          <rect
            x={projectX(-1, view)}
            y={projectY(1, view)}
            width={projectX(1, view) - projectX(-1, view)}
            height={projectY(-1, view) - projectY(1, view)}
            fill="none"
            stroke="rgba(11,13,16,0.16)"
            strokeWidth={1}
            strokeDasharray="3 3"
          />

          {/* 主十字坐标轴 (X=0, Y=0) */}
          <line
            x1={PAD_X}
            y1={axisY}
            x2={PAD_X + PLOT_W}
            y2={axisY}
            stroke="rgba(11,13,16,0.34)"
            strokeWidth={1.2}
            strokeDasharray="5 4"
          />
          <line
            x1={axisX}
            y1={PAD_Y}
            x2={axisX}
            y2={PAD_Y + PLOT_H}
            stroke="rgba(11,13,16,0.34)"
            strokeWidth={1.2}
            strokeDasharray="5 4"
          />

          {/* 四象限水印（随坐标系定位） */}
          <text
            x={projectX(-0.5, view)}
            y={projectY(0.75, view)}
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            fill="rgba(11,13,16,0.22)"
          >
            Q2 · 硬核算法与前沿攻坚区
          </text>
          <text
            x={projectX(0.5, view)}
            y={projectY(0.75, view)}
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            fill="rgba(11,13,16,0.22)"
          >
            Q1 · 创意交互与前沿应用区
          </text>
          <text
            x={projectX(-0.5, view)}
            y={projectY(-0.75, view)}
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            fill="rgba(11,13,16,0.22)"
          >
            Q3 · 底层架构与系统工程区
          </text>
          <text
            x={projectX(0.5, view)}
            y={projectY(-0.75, view)}
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            fill="rgba(11,13,16,0.22)"
          >
            Q4 · 业务工程与数据产品区
          </text>

          {/* 学生到 Top 5 与选中导师的连线 */}
          {placedLabels.map((item) => (
            <line
              key={`link-${item.mentor.mentorId}`}
              x1={studentPx}
              y1={studentPy}
              x2={item.mx}
              y2={item.my}
              stroke={item.isSelected ? "#0b0d10" : "rgba(11,13,16,0.28)"}
              strokeWidth={item.isSelected ? 2 : 1.1}
              strokeDasharray={item.isSelected ? undefined : "4 3"}
            />
          ))}

          {/* 全院其余有效导师星点 */}
          {mentors
            .filter((mentor) => !top5Ids.has(mentor.mentorId) && mentor.mentorId !== selectedMentorId)
            .map((mentor) => {
              const jitter = visualJitter(mentor.mentorId);
              const mx = projectX(clamp(mentor.prediger.x + jitter.dx, -1, 1), view);
              const my = projectY(clamp(mentor.prediger.y + jitter.dy, -1, 1), view);
              if (
                mx < PAD_X - 12 ||
                mx > PAD_X + PLOT_W + 12 ||
                my < PAD_Y - 12 ||
                my > PAD_Y + PLOT_H + 12
              ) {
                return null;
              }
              return (
                <circle
                  key={mentor.mentorId}
                  data-mentor-id={mentor.mentorId}
                  cx={mx}
                  cy={my}
                  r={camera.zoom >= 2 ? 5.2 : 4.2}
                  fill="rgba(11,13,16,0.16)"
                  stroke="rgba(11,13,16,0.46)"
                  strokeWidth={1}
                  style={{ cursor: "pointer" }}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectMentor(mentor.mentorId);
                  }}
                >
                  <title>
                    {mentor.name}（{mentor.rawDirections.slice(0, 2).join(" / ")}）
                  </title>
                </circle>
              );
            })}

          {/* 高亮导师节点 + 引线 + 防重叠白底铭牌 */}
          {placedLabels.map((item) => {
            const anchorX = item.boxX > item.mx ? item.boxX : item.boxX + item.boxW;
            const anchorY = item.boxY + item.boxH / 2;
            return (
              <g
                key={`hi-${item.mentor.mentorId}`}
                style={{ cursor: "pointer" }}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectMentor(item.mentor.mentorId);
                }}
              >
                <line
                  x1={item.mx}
                  y1={item.my}
                  x2={anchorX}
                  y2={anchorY}
                  stroke="rgba(11,13,16,0.45)"
                  strokeWidth={1}
                />
                <rect
                  data-mentor-id={item.mentor.mentorId}
                  x={item.mx - (item.isSelected ? 7 : 5.5)}
                  y={item.my - (item.isSelected ? 7 : 5.5)}
                  width={item.isSelected ? 14 : 11}
                  height={item.isSelected ? 14 : 11}
                  fill={item.isSelected ? "#0b0d10" : "#ffe9a3"}
                  stroke="#0b0d10"
                  strokeWidth={1.6}
                />
                <rect
                  data-mentor-id={item.mentor.mentorId}
                  x={item.boxX}
                  y={item.boxY}
                  width={item.boxW}
                  height={item.boxH}
                  fill={item.isSelected ? "#0b0d10" : "#ffffff"}
                  stroke="#0b0d10"
                  strokeWidth={item.isSelected ? 1.6 : 1.1}
                />
                <text
                  data-mentor-id={item.mentor.mentorId}
                  x={item.boxX + item.boxW / 2}
                  y={item.boxY + 16}
                  textAnchor="middle"
                  fontSize="12.5"
                  fontWeight="700"
                  fill={item.isSelected ? "#ffffff" : "#0b0d10"}
                >
                  {item.text}
                </text>
              </g>
            );
          })}

          {/* 可选：王权 13 步探索轨迹折线 */}
          {hasTrajectory && trajectory ? (
            <g pointerEvents="none">
              <polyline
                points={trajectoryPoints}
                fill="none"
                stroke="#c9931c"
                strokeWidth={2.2}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity={0.78}
              />
              <circle
                cx={projectX(trajectory[0].x, view)}
                cy={projectY(trajectory[0].y, view)}
                r={4.2}
                fill="#ffffff"
                stroke="#0b0d10"
                strokeWidth={1.4}
              />
            </g>
          ) : null}

          {/* 手动微调后标出自动测算原位 */}
          {isOverridden ? (
            <g>
              <line
                x1={computedPx}
                y1={computedPy}
                x2={studentPx}
                y2={studentPy}
                stroke="rgba(11,13,16,0.5)"
                strokeDasharray="3 2"
              />
              <circle
                cx={computedPx}
                cy={computedPy}
                r={6}
                fill="#ffffff"
                stroke="#555b61"
                strokeWidth={1.4}
                strokeDasharray="2 2"
              >
                <title>多源互动综合测算原位</title>
              </circle>
            </g>
          ) : null}

          {/* 学生当前坐标准星 */}
          <g pointerEvents="none">
            <rect
              x={studentPx - 9.5}
              y={studentPy - 9.5}
              width={19}
              height={19}
              fill="#ffe9a3"
              stroke="#0b0d10"
              strokeWidth={2.3}
            />
            <rect x={studentPx - 3.5} y={studentPy - 3.5} width={7} height={7} fill="#0b0d10" />
          </g>
        </g>
      </svg>

      <div className={styles.legendRow}>
        <span className={styles.legendItem}>
          <span className={styles.legendSwatch} style={{ background: "#ffe9a3", borderWidth: 2 }} />
          你的当前坐标（{studentCoord.x.toFixed(2)}, {studentCoord.y.toFixed(2)}）
        </span>
        <span className={styles.legendItem}>
          <span className={styles.legendSwatch} style={{ background: "#0b0d10" }} />
          当前选中的对比导师
        </span>
        <span className={styles.legendItem}>
          <span
            className={styles.legendSwatch}
            style={{ background: "rgba(11,13,16,0.18)", borderColor: "rgba(11,13,16,0.45)" }}
          />
          全院其余有效导师（共 {mentors.length} 位）
        </span>
        {hasTrajectory ? (
          <span className={styles.legendItem}>
            <span
              className={styles.legendSwatch}
              style={{ background: "#c9931c", borderColor: "#c9931c", height: 3 }}
            />
            探索轨迹（{Math.max(0, (trajectory?.length ?? 1) - 1)} 步）
          </span>
        ) : null}
        <span className={styles.legendStatus}>
          {canMoveCoord
            ? "移动坐标模式：点击或拖动星图调整你的位置"
            : legendHint ?? "浏览模式：按住鼠标左键拖动平移视野，点击导师点切换对比"}
        </span>
      </div>
    </div>
  );
}

export interface ScheinRadarChartProps {
  effectiveAnchors: ScheinAnchorVector;
  computedAnchors: ScheinAnchorVector;
  hasManualOverride: boolean;
  compareMentor?: EnrichedMentorProfile | null;
}

const RADAR_W = 400;
const RADAR_H = 360;
const RADAR_CX = RADAR_W / 2;
const RADAR_CY = RADAR_H / 2;
const RADAR_R = 116;

function radarPoint(index: number, ratio: number): [number, number] {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / SCHEIN_ANCHOR_KEYS.length;
  return [
    RADAR_CX + Math.cos(angle) * RADAR_R * ratio,
    RADAR_CY + Math.sin(angle) * RADAR_R * ratio,
  ];
}

function polygonPoints(vector: ScheinAnchorVector): string {
  return SCHEIN_ANCHOR_KEYS.map((key, idx) => {
    const [x, y] = radarPoint(idx, clamp(vector[key], 0, 1));
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}

export function ScheinRadarChart({
  effectiveAnchors,
  computedAnchors,
  hasManualOverride,
  compareMentor,
}: ScheinRadarChartProps) {
  const rings = [0.25, 0.5, 0.75, 1.0];

  return (
    <div className={styles.chartFrame}>
      <svg
        viewBox={`0 0 ${RADAR_W} ${RADAR_H}`}
        className={styles.radarSvg}
        role="img"
        aria-label="施恩 8 种职业锚双层对比雷达图"
      >
        {rings.map((ring) => (
          <polygon
            key={ring}
            points={SCHEIN_ANCHOR_KEYS.map((_, idx) => {
              const [x, y] = radarPoint(idx, ring);
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            }).join(" ")}
            fill={ring === 1 ? "#ffffff" : "none"}
            stroke="rgba(11,13,16,0.14)"
            strokeWidth={1}
          />
        ))}

        {SCHEIN_ANCHOR_KEYS.map((key, idx) => {
          const [ex, ey] = radarPoint(idx, 1);
          const [lx, ly] = radarPoint(idx, 1.28);
          const meta = SCHEIN_ANCHOR_META[key];
          return (
            <g key={key}>
              <line
                x1={RADAR_CX}
                y1={RADAR_CY}
                x2={ex}
                y2={ey}
                stroke="rgba(11,13,16,0.16)"
                strokeWidth={1}
              />
              <text
                x={lx}
                y={ly + 2}
                textAnchor="middle"
                fontSize="12"
                fontWeight="700"
                fill="#0b0d10"
              >
                {meta.shortLabel}
              </text>
              <text x={lx} y={ly + 16} textAnchor="middle" fontSize="10.5" fill="#555b61">
                {key} {Math.round(effectiveAnchors[key] * 100)}%
              </text>
            </g>
          );
        })}

        {hasManualOverride ? (
          <polygon
            points={polygonPoints(computedAnchors)}
            fill="none"
            stroke="#868c93"
            strokeWidth={1.4}
            strokeDasharray="4 3"
          />
        ) : null}

        <polygon
          points={polygonPoints(effectiveAnchors)}
          fill="rgba(255, 233, 163, 0.58)"
          stroke="#0b0d10"
          strokeWidth={2}
        />

        {compareMentor ? (
          <polygon
            points={polygonPoints(compareMentor.anchors)}
            fill="rgba(11, 13, 16, 0.09)"
            stroke="#0b0d10"
            strokeWidth={1.6}
            strokeDasharray="5 3"
          />
        ) : null}

        {SCHEIN_ANCHOR_KEYS.map((key, idx) => {
          const [x, y] = radarPoint(idx, clamp(effectiveAnchors[key], 0, 1));
          return <rect key={`pt-${key}`} x={x - 2.5} y={y - 2.5} width={5} height={5} fill="#0b0d10" />;
        })}
      </svg>

      <div className={styles.legendRow}>
        <span className={styles.legendItem}>
          <span
            className={styles.legendSwatch}
            style={{ background: "rgba(255,233,163,0.75)", borderWidth: 2 }}
          />
          你的当前诉求
        </span>
        {compareMentor ? (
          <span className={styles.legendItem}>
            <span
              className={styles.legendSwatch}
              style={{ background: "rgba(11,13,16,0.12)", borderStyle: "dashed" }}
            />
            对比导师：{compareMentor.name}
          </span>
        ) : null}
        {hasManualOverride ? (
          <span className={styles.legendItem}>
            <span
              className={styles.legendSwatch}
              style={{ background: "transparent", borderColor: "#868c93", borderStyle: "dashed" }}
            />
            互动测算原轮廓
          </span>
        ) : null}
      </div>
    </div>
  );
}

// ============================================================================
// 算法白盒透视 3 大可视化图表（实时联动，零晦涩文字公式）
// ============================================================================

export interface AhpDonutChartProps {
  mode: "full_4_criteria" | "cold_explore_3_criteria";
  weights: readonly number[];
  cr: number;
}

/** 1. AHP 顶层权重环形图 + CR 一致性校验刻度尺 */
export function AhpDonutChart({ mode, weights, cr }: AhpDonutChartProps) {
  const segments =
    mode === "full_4_criteria"
      ? [
          { label: "二维兴趣", value: weights[0] ?? 0, color: "#0b0d10" },
          { label: "职业锚", value: weights[1] ?? 0, color: "#ffe9a3" },
          { label: "ACM 领域", value: weights[2] ?? 0, color: "#7f868e" },
          { label: "招募可达", value: weights[3] ?? 0, color: "#d5d8d3" },
        ]
      : [
          { label: "二维兴趣", value: weights[0] ?? 0, color: "#0b0d10" },
          { label: "职业锚", value: weights[1] ?? 0, color: "#ffe9a3" },
          { label: "招募可达", value: weights[2] ?? 0, color: "#9da3aa" },
        ];

  const r = 56;
  const cx = 74;
  const cy = 74;
  const circumference = 2 * Math.PI * r;
  const arcs = segments.reduce<Array<{ seg: (typeof segments)[number]; len: number; offset: number }>>(
    (list, seg) => {
      const prevEnd = list.length > 0 ? list[list.length - 1].offset + list[list.length - 1].len : 0;
      return [...list, { seg, len: seg.value * circumference, offset: prevEnd }];
    },
    [],
  );

  // CR 刻度尺范围 0 ~ 0.15，0.10 为一致性红线
  const crRatio = clamp(cr / 0.15, 0, 1);

  return (
    <div className={styles.vizCard}>
      <div className={styles.vizTitle}>1. AHP 顶层准则权重分布</div>
      <div className={styles.donutWrap}>
        <svg viewBox="0 0 148 148" width={132} height={132} role="img" aria-label="AHP 权重环形图">
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#e9ebe8" strokeWidth={22} />
          {arcs.map(({ seg, len, offset }) => (
            <circle
              key={seg.label}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth={22}
              strokeDasharray={`${Math.max(0, len - 1.5)} ${circumference}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${cx} ${cy})`}
            />
          ))}
          <text x={cx} y={cy - 2} textAnchor="middle" fontSize="14" fontWeight="800" fill="#0b0d10">
            {mode === "full_4_criteria" ? "4 准则" : "3 准则"}
          </text>
          <text x={cx} y={cy + 15} textAnchor="middle" fontSize="10" fill="#555b61">
            {mode === "full_4_criteria" ? "完整模式" : "自动降维"}
          </text>
        </svg>

        <ul className={styles.vizLegendList}>
          {segments.map((seg) => (
            <li key={seg.label} className={styles.vizLegendRow}>
              <span
                className={styles.legendSwatch}
                style={{ background: seg.color, borderColor: "#0b0d10" }}
              />
              <span>{seg.label}</span>
              <strong>{(seg.value * 100).toFixed(1)}%</strong>
            </li>
          ))}
        </ul>
      </div>

      {/* CR 一致性刻度尺 */}
      <div className={styles.crMeter}>
        <div className={styles.crHead}>
          <span>一致性检验 CR</span>
          <strong>{cr.toFixed(4)}（合格 &lt; 0.10）</strong>
        </div>
        <svg viewBox="0 0 240 24" className={styles.crSvg} aria-hidden="true">
          <rect x={0} y={8} width={160} height={8} fill="#ffe9a3" stroke="#0b0d10" strokeWidth={0.8} />
          <rect x={160} y={8} width={80} height={8} fill="#e9ebe8" stroke="rgba(11,13,16,0.2)" strokeWidth={0.8} />
          <line x1={160} y1={2} x2={160} y2={22} stroke="#0b0d10" strokeWidth={1.5} strokeDasharray="2 2" />
          <rect x={crRatio * 232} y={4} width={8} height={16} fill="#0b0d10" />
        </svg>
      </div>
    </div>
  );
}

export interface AnchorTierBarChartProps {
  weights: readonly number[];
}

/** 2. 施恩 8 锚三梯队权重阶梯柱状图 */
export function AnchorTierBarChart({ weights }: AnchorTierBarChartProps) {
  const maxW = Math.max(...weights, 0.2);

  return (
    <div className={styles.vizCard}>
      <div className={styles.vizTitle}>2. 职业锚三梯队权重阶梯</div>
      <svg
        viewBox="0 0 300 156"
        className={styles.barChartSvg}
        role="img"
        aria-label="施恩 8 锚三梯队 AHP 权重柱状图"
      >
        <line x1={12} y1={116} x2={288} y2={116} stroke="#0b0d10" strokeWidth={1.2} />
        {SCHEIN_ANCHOR_KEYS.map((key, idx) => {
          const w = weights[idx] ?? 0;
          const barH = (w / maxW) * 84;
          const x = 18 + idx * 34;
          const y = 116 - barH;
          const tier = SCHEIN_ANCHOR_META[key].tier;
          const fill = tier === 1 ? "#ffe9a3" : tier === 2 ? "#555b61" : "#cfd3d7";
          return (
            <g key={key}>
              <rect
                x={x}
                y={y}
                width={22}
                height={barH}
                fill={fill}
                stroke="#0b0d10"
                strokeWidth={1.2}
              />
              <text
                x={x + 11}
                y={y - 5}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="700"
                fill="#0b0d10"
              >
                {(w * 100).toFixed(0)}%
              </text>
              <text
                x={x + 11}
                y={131}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="#0b0d10"
              >
                {key}
              </text>
              <text x={x + 11} y={145} textAnchor="middle" fontSize="8.5" fill="#555b61">
                {tier === 1 ? "核心" : tier === 2 ? "场景" : "辅助"}
              </text>
            </g>
          );
        })}
      </svg>
      <div className={styles.legendRow} style={{ marginTop: 6 }}>
        <span className={styles.legendItem}>
          <span className={styles.legendSwatch} style={{ background: "#ffe9a3" }} />
          核心 4 项（69.6%）
        </span>
        <span className={styles.legendItem}>
          <span className={styles.legendSwatch} style={{ background: "#555b61" }} />
          场景 3 项（26.1%）
        </span>
        <span className={styles.legendItem}>
          <span className={styles.legendSwatch} style={{ background: "#cfd3d7" }} />
          辅助 1 项（4.3%）
        </span>
      </div>
    </div>
  );
}

export interface TopsisTrackChartProps {
  match: MentorMatchResult | null;
}

/** 3. 绝对 TOPSIS 几何距离可视化轨道图（最差解 Z- ↔ 完美理想解 Z+） */
export function TopsisTrackChart({ match }: TopsisTrackChartProps) {
  if (!match) {
    return (
      <div className={styles.vizCard}>
        <div className={styles.vizTitle}>3. 绝对 TOPSIS 理想解距离图</div>
        <div className={styles.emptyState}>点击上方导师卡片即可查看实时几何计算图</div>
      </div>
    );
  }

  const ratio = clamp(match.topsis.closeness, 0, 1);
  const trackLeft = 24;
  const trackW = 252;
  const markerX = trackLeft + ratio * trackW;

  const dims = [
    { label: "S1 二维兴趣", val: match.breakdown.s1Interest },
    { label: "S2 职业锚", val: match.breakdown.s2Anchor },
    ...(match.breakdown.s3Domain !== null
      ? [{ label: "S3 ACM领域", val: match.breakdown.s3Domain }]
      : []),
    { label: "S4 招募可达", val: match.breakdown.s4Accessibility },
  ];

  return (
    <div className={styles.vizCard}>
      <div className={styles.vizTitle}>3. 绝对 TOPSIS 几何定位（{match.name}）</div>
      <svg
        viewBox="0 0 300 92"
        className={styles.barChartSvg}
        role="img"
        aria-label={`绝对 TOPSIS 理想解定位图，当前契合度 ${match.fitScore}%`}
      >
        {/* 轨道背景 */}
        <rect x={trackLeft} y={40} width={trackW} height={14} fill="#e9ebe8" stroke="#0b0d10" strokeWidth={1} />
        {/* 远离最差解 D- 填充段 */}
        <rect
          x={trackLeft}
          y={40}
          width={Math.max(0, markerX - trackLeft)}
          height={14}
          fill="#ffe9a3"
          stroke="#0b0d10"
          strokeWidth={1}
        />
        {/* 当前导师落点游标 */}
        <line x1={markerX} y1={22} x2={markerX} y2={62} stroke="#0b0d10" strokeWidth={2.2} />
        <rect x={markerX - 24} y={4} width={48} height={18} fill="#0b0d10" />
        <text x={markerX} y={16.5} textAnchor="middle" fontSize="11" fontWeight="700" fill="#ffffff">
          {match.fitScore.toFixed(1)}%
        </text>

        {/* 左右端点标识 */}
        <text x={trackLeft} y={76} textAnchor="start" fontSize="9.5" fill="#555b61">
          Z⁻ 最差解 (0)
        </text>
        <text x={trackLeft + trackW} y={76} textAnchor="end" fontSize="9.5" fontWeight="700" fill="#0b0d10">
          Z⁺ 完美解 (100)
        </text>
        <text x={trackLeft} y={89} textAnchor="start" fontSize="9" fill="#555b61">
          远离最差 D⁻={match.topsis.dMinus.toFixed(3)}
        </text>
        <text x={trackLeft + trackW} y={89} textAnchor="end" fontSize="9" fill="#555b61">
          距理想 D⁺={match.topsis.dPlus.toFixed(3)}
        </text>
      </svg>

      <div className={styles.miniDimBars}>
        {dims.map((d) => (
          <div key={d.label} className={styles.miniDimRow}>
            <span>{d.label}</span>
            <div className={styles.barTrack}>
              <div className={styles.barFill} style={{ width: `${Math.round(d.val * 100)}%` }} />
            </div>
            <strong>{Math.round(d.val * 100)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
