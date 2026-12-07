"use client";

/**
 * 「我的兴趣画像」综合工作台（v2：面向学生与辅导员全面优化可读性与布局层级）。
 *
 * 五大模块从上到下依次展开：
 * 1. 画像数据中心（3 步数据流示意图 + 清晰控制栏：年级 / 博士后开关 / 来源管理）；
 * 2. 全院科研星图（全宽主视觉大尺寸星图 + 通俗坐标系说明 + X/Y 微调）；
 * 3. 施恩 8 种职业锚（双层叠印雷达 + 每项客观直白解释 + 8 项滑块与单项恢复）；
 * 4. 自由想法补充（两步确认：先解析预览增量与方向 → 由用户决定是否融入画像）；
 * 5. 推荐方向与导师清单（精简默认展示前 4 位 + 词条快捷筛选 + 可展开其余方向/导师 + 算法透视）。
 */
import { useMemo, useState } from "react";

import type {
  IntentParseResult,
  MentorExplanation,
  StudentGrade,
  StudentMatchInput,
  Teacher,
} from "@/contracts";
import { buildRuleMentorExplanation, parseIntentByRules } from "./matching-ai";
import { ALL_MENTOR_PROFILES, getMentorProfileById } from "./mentor-profiles";
import {
  DIRECTION_MODEL_BY_ID,
  MATCHING_CONSTANTS,
  PREDIGER_QUADRANT_META,
  PRESET_AHP_ANCHOR,
  PRESET_AHP_COLD,
  PRESET_AHP_TOP,
  SCHEIN_ANCHOR_KEYS,
  SCHEIN_ANCHOR_META,
} from "./model-config";
import { intentResultToSourceContribution } from "./profile-aggregator";
import { buildCrossModalInsight } from "./micro-lab/inference";
import { MICRO_LAB_SOURCE_ID } from "./micro-lab/registry";
import {
  AhpDonutChart,
  AnchorTierBarChart,
  PredigerStarMap,
  ScheinRadarChart,
  TopsisTrackChart,
} from "./profile-charts";
import styles from "./profile-workbench.module.css";
import { useStudentProfile } from "./use-student-profile";

const SAMPLE_INTENTS = [
  "想做帮视障人士识别红绿灯的手机 App，兼顾大四实习节奏",
  "想冲顶会论文，偏多模态大模型或具身智能方向",
  "想做扎实的后端架构或数据库系统，方便秋招写进简历",
] as const;

const TIER_LABEL: Record<1 | 2 | 3, string> = {
  1: "核心权重",
  2: "场景权重",
  3: "辅助权重",
};

type QuickMentorFilter = "all" | "undergrad_welcome" | "competition" | "early_junior";

function hasUsefulIntentSignal(intent: IntentParseResult): boolean {
  return (
    intent.preferredDirections.length > 0 ||
    Math.abs(intent.predigerShift.dx) >= 0.02 ||
    Math.abs(intent.predigerShift.dy) >= 0.02 ||
    Object.keys(intent.anchorBoost).length > 0
  );
}

export interface ModelProfileWorkbenchProps {
  accountId: string;
  teachers: readonly Teacher[];
  onBackToMatch: () => void;
  onOpenMicroLab?: () => void;
}

export function ModelProfileWorkbench({
  accountId,
  teachers,
  onBackToMatch,
  onOpenMicroLab,
}: ModelProfileWorkbenchProps) {
  const [includePostdocs, setIncludePostdocs] = useState(false);
  const [restrictDirectionId, setRestrictDirectionId] = useState<string | null>(null);
  const [showAllDirections, setShowAllDirections] = useState(false);
  const [onlyInspirationDirs, setOnlyInspirationDirs] = useState(false);
  const [quickFilter, setQuickFilter] = useState<QuickMentorFilter>("all");
  const [visibleMentorCount, setVisibleMentorCount] = useState(4);
  const [pickedMentorId, setPickedMentorId] = useState<string | null>(null);

  // 自由想法两步确认状态：先解析进 pendingIntent，用户点击「确认融入」才写入画像
  const [intentText, setIntentText] = useState("");
  const [intentLoading, setIntentLoading] = useState(false);
  const [pendingIntent, setPendingIntent] = useState<IntentParseResult | null>(null);
  const [mergedNotice, setMergedNotice] = useState<string | null>(null);

  // 单导师白盒解读与邮件草稿状态
  const [explanations, setExplanations] = useState<Record<string, MentorExplanation>>({});
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // 取足够多候选以便支持前端筛选与展开（核心计算 < 1ms）
  const matchOptions = useMemo<StudentMatchInput["options"]>(
    () => ({
      ...(restrictDirectionId ? { restrictToDirectionId: restrictDirectionId } : {}),
      includePostdocs,
      limit: ALL_MENTOR_PROFILES.length,
    }),
    [restrictDirectionId, includePostdocs],
  );

  const {
    record,
    snapshot,
    matchOutput,
    saveSource,
    removeSource,
    updateManualOverrides,
    clearManualField,
    clearAllManual,
    updateGrade,
    updateSourceWeights,
    resetSourceWeights,
    resetProfile,
  } = useStudentProfile(accountId, matchOptions);

  const teacherById = useMemo(
    () => new Map(teachers.map((teacher) => [teacher.id, teacher])),
    [teachers],
  );

  const visibleProfiles = useMemo(
    () =>
      ALL_MENTOR_PROFILES.filter((profile) => {
        if (profile.eligibility === "excluded") return false;
        if (profile.eligibility === "confirm_required" && !includePostdocs) return false;
        return true;
      }),
    [includePostdocs],
  );

  // 词条快捷筛选后的导师列表
  const filteredMentors = useMemo(() => {
    return matchOutput.mentorMatches.filter((match) => {
      if (quickFilter === "all") return true;
      const profile = getMentorProfileById(match.mentorId);
      if (quickFilter === "undergrad_welcome") {
        return profile?.recruitmentTier === "undergrad_welcome";
      }
      if (quickFilter === "competition") {
        return match.objectiveSignals.competitionFriendly;
      }
      return match.objectiveSignals.earlyUndergradWelcome;
    });
  }, [matchOutput.mentorMatches, quickFilter]);

  const displayedMentors = filteredMentors.slice(0, visibleMentorCount);

  // 方向芯片列表（默认仅展示前 4 个，支持一键切灵感池或展开全部 20 个）
  const filteredDirections = useMemo(() => {
    if (onlyInspirationDirs) {
      return matchOutput.directionRankings.filter((d) => d.isInspirationCandidate);
    }
    return matchOutput.directionRankings;
  }, [matchOutput.directionRankings, onlyInspirationDirs]);

  const displayedDirections = showAllDirections
    ? filteredDirections
    : filteredDirections.slice(0, 4);

  // 当前选中用于雷达 1v1 对比 & 算法透视的导师
  const activeCompareMentorId = useMemo(() => {
    if (pickedMentorId && filteredMentors.some((m) => m.mentorId === pickedMentorId)) {
      return pickedMentorId;
    }
    return filteredMentors[0]?.mentorId ?? matchOutput.mentorMatches[0]?.mentorId ?? null;
  }, [pickedMentorId, filteredMentors, matchOutput.mentorMatches]);

  const activeCompareProfile = activeCompareMentorId
    ? (getMentorProfileById(activeCompareMentorId) ?? null)
    : null;
  const activeCompareMatch = activeCompareMentorId
    ? (matchOutput.mentorMatches.find((m) => m.mentorId === activeCompareMentorId) ?? null)
    : null;

  const { computed, effectiveInput, overriddenFields, activeSources, blendSources } = snapshot;
  const reignsBlend = blendSources.find((src) => src.sourceId === "reigns-cards");
  const labBlend = blendSources.find((src) => src.sourceId === MICRO_LAB_SOURCE_ID);
  const hasDualBlend = Boolean(reignsBlend && labBlend);
  const labPct = labBlend ? Math.round(labBlend.normalizedRatio * 100) : 30;
  const reignsPct = 100 - labPct;
  const hasCustomWeights = Boolean(record.sourceWeights && Object.keys(record.sourceWeights).length > 0);
  const crossModalInsight = useMemo(() => buildCrossModalInsight(record), [record]);

  function applyDualWeightPct(nextLabPct: number) {
    const clamped = Math.min(100, Math.max(0, Math.round(nextLabPct)));
    updateSourceWeights({
      "reigns-cards": (100 - clamped) / 100,
      [MICRO_LAB_SOURCE_ID]: clamped / 100,
    });
  }
  const manualOverrideCount =
    Number(overriddenFields.predigerX) +
    Number(overriddenFields.predigerY) +
    overriddenFields.anchors.length +
    Number(overriddenFields.preferredDirections);
  const hasAnyManualOverride = manualOverrideCount > 0;

  const quadrantMeta = PREDIGER_QUADRANT_META[matchOutput.studentSummary.quadrantId];
  const topAnchors = matchOutput.studentSummary.topAnchors;
  const lowestAnchor = matchOutput.studentSummary.lowestAnchor;
  const activeAhp =
    matchOutput.mode === "full_4_criteria" ? PRESET_AHP_TOP : PRESET_AHP_COLD;

  /** 步骤 1：仅解析自由想法并展示预览，不直接改动用户画像 */
  async function handlePreviewIntent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = intentText.trim();
    if (cleaned.length < 2 || intentLoading) return;

    setIntentLoading(true);
    setMergedNotice(null);
    try {
      let parsed: IntentParseResult | null = null;
      try {
        const resp = await fetch("/api/matching/parse-intent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: cleaned }),
        });
        const payload = (await resp.json()) as { ok?: boolean; data?: IntentParseResult };
        if (resp.ok && payload.ok && payload.data) {
          parsed = payload.data;
        }
      } catch {
        parsed = null;
      }

      setPendingIntent(parsed ?? parseIntentByRules(cleaned));
    } finally {
      setIntentLoading(false);
    }
  }

  /** 步骤 2：用户确认后才将解析结果写入独立来源 "ai-intent" */
  function handleConfirmMergeIntent() {
    if (!pendingIntent) return;
    saveSource(intentResultToSourceContribution(pendingIntent));
    setMergedNotice(`已将本次解析结果融入画像（${pendingIntent.summary}），随时可在顶部「画像数据中心」中移除。`);
    setPendingIntent(null);
  }

  async function handleExplainMentor(mentorId: string) {
    if (explainingId) return;
    const matchResult = matchOutput.mentorMatches.find((m) => m.mentorId === mentorId);
    const mentorProfile = getMentorProfileById(mentorId);
    if (!matchResult || !mentorProfile) return;

    setPickedMentorId(mentorId);
    setExplainingId(mentorId);

    try {
      let explain: MentorExplanation | null = null;
      try {
        const resp = await fetch("/api/matching/explain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: effectiveInput, mentorId }),
        });
        const payload = (await resp.json()) as { ok?: boolean; data?: MentorExplanation };
        if (resp.ok && payload.ok && payload.data) {
          explain = payload.data;
        }
      } catch {
        explain = null;
      }

      const finalExplain =
        explain ??
        buildRuleMentorExplanation({
          studentSummary: matchOutput.studentSummary,
          studentGrade: record.studentGrade,
          mentorProfile,
          matchResult,
        });

      setExplanations((prev) => ({ ...prev, [mentorId]: finalExplain }));
    } finally {
      setExplainingId(null);
    }
  }

  async function handleCopyEmail(mentorId: string, draft: string) {
    try {
      await navigator.clipboard.writeText(draft);
      setCopiedId(mentorId);
      window.setTimeout(() => setCopiedId((prev) => (prev === mentorId ? null : prev)), 2000);
    } catch {
      /* 剪贴板权限受限时静默忽略 */
    }
  }

  function handleSelectGrade(grade: StudentGrade) {
    updateGrade(record.studentGrade === grade ? undefined : grade);
  }

  const pendingHasSignal = pendingIntent ? hasUsefulIntentSignal(pendingIntent) : false;

  return (
    <div className={styles.workbench}>
      {/* =================================================================
          模块 1：画像来源（纯图形化 3 步示意图 + 清晰大号控制栏）
          ================================================================= */}
      <section className={styles.panelHighlight} aria-labelledby="profile-hub-heading">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle} id="profile-hub-heading">
              画像来源
            </h2>
          </div>
          <div className={styles.headerActionGroup}>
            {onOpenMicroLab ? (
              <button type="button" className={styles.btn} onClick={onOpenMicroLab}>
                去「计院微实验室」→
              </button>
            ) : null}
            <button type="button" className={styles.btnPrimary} onClick={onBackToMatch}>
              去玩 13 张王权抉择卡 →
            </button>
          </div>
        </div>

        {/* 图形化 3 步数据流示意图 */}
        <div className={styles.flowDiagram} aria-label="画像生成三步流程示意图">
          <div className={`${styles.flowStep} ${activeSources.length > 0 ? styles.flowStepActive : ""}`}>
            <div className={styles.flowStepTop}>
              <span
                className={`${styles.flowIconBox} ${activeSources.length === 0 ? styles.flowIconBoxMuted : ""}`}
                aria-hidden="true"
              >
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={1.8}>
                  <rect x="4" y="5" width="12" height="15" />
                  <path d="M8 5V3h12v15h-4" />
                </svg>
              </span>
              <div className={styles.flowStepHead}>
                <span className={styles.flowStepNum}>STEP 01</span>
                <span>测评与补充来源</span>
              </div>
            </div>
            <div className={styles.sourceList}>
              {activeSources.length > 0 ? (
                activeSources.map((src) => (
                  <span key={src.sourceId} className={`${styles.pill} ${styles.pillAccent}`}>
                    {src.label}
                    <button
                      type="button"
                      className={styles.pillRemove}
                      title={`移除「${src.label}」`}
                      aria-label={`移除 ${src.label}`}
                      onClick={() => removeSource(src.sourceId)}
                    >
                      ×
                    </button>
                  </span>
                ))
              ) : (
                <span className={`${styles.pill} ${styles.pillMuted}`}>未录入小游戏（初始中性值）</span>
              )}
            </div>
          </div>

          <div className={styles.flowArrow} aria-hidden="true">→</div>

          <div className={`${styles.flowStep} ${hasAnyManualOverride ? styles.flowStepActive : ""}`}>
            <div className={styles.flowStepTop}>
              <span
                className={`${styles.flowIconBox} ${!hasAnyManualOverride ? styles.flowIconBoxMuted : ""}`}
                aria-hidden="true"
              >
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={1.8}>
                  <line x1="4" y1="7" x2="20" y2="7" />
                  <rect x="13" y="4.5" width="4" height="5" fill="currentColor" />
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <rect x="7" y="9.5" width="4" height="5" fill="currentColor" />
                  <line x1="4" y1="17" x2="20" y2="17" />
                  <rect x="15" y="14.5" width="4" height="5" fill="currentColor" />
                </svg>
              </span>
              <div className={styles.flowStepHead}>
                <span className={styles.flowStepNum}>STEP 02</span>
                <span>多源合成与微调</span>
              </div>
            </div>
            <div className={styles.sourceList}>
              <span className={styles.pill}>
                {hasAnyManualOverride ? `已手动微调 ${manualOverrideCount} 项` : "自动测算状态"}
              </span>
              <span className={styles.pillMuted} style={{ padding: "5px 9px", fontSize: 12.5 }}>
                已存当前浏览器
              </span>
            </div>
          </div>

          <div className={styles.flowArrow} aria-hidden="true">→</div>

          <div className={`${styles.flowStep} ${styles.flowStepActive}`}>
            <div className={styles.flowStepTop}>
              <span className={styles.flowIconBox} aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={1.8}>
                  <rect x="3.5" y="3.5" width="17" height="17" />
                  <line x1="12" y1="3.5" x2="12" y2="20.5" />
                  <line x1="3.5" y1="12" x2="20.5" y2="12" />
                  <rect x="14" y="6" width="3.5" height="3.5" fill="currentColor" />
                </svg>
              </span>
              <div className={styles.flowStepHead}>
                <span className={styles.flowStepNum}>STEP 03</span>
                <span>全院 {visibleProfiles.length} 位导师匹配</span>
              </div>
            </div>
            <div className={styles.sourceList}>
              <span className={`${styles.pill} ${styles.pillAccent}`}>{quadrantMeta.name}</span>
            </div>
          </div>
        </div>

        {/* STEP 02 多源权重配比滑块（主评估来源归一化融合） */}
        <div className={styles.blendMixerBar} aria-label="多源算法权重配比控制">
          {hasDualBlend ? (
            <>
              <div className={styles.blendMixerHead}>
                <div>
                  <span className={styles.blendMixerTitle}>多源算法权重配比（STEP 02 实时生效）</span>
                  <span className={styles.blendMixerReadout}>
                    王权抉择卡 <strong>{reignsPct}%</strong> : 计院微实验室{" "}
                    <strong>{labPct}%</strong>
                  </span>
                </div>
                <div className={styles.blendPresets} role="group" aria-label="权重配比预设">
                  <button
                    type="button"
                    className={`${styles.btnSmall} ${labPct === 30 ? styles.btnSmallActive : ""}`}
                    onClick={() => applyDualWeightPct(30)}
                  >
                    王权优先 7:3
                  </button>
                  <button
                    type="button"
                    className={`${styles.btnSmall} ${labPct === 50 ? styles.btnSmallActive : ""}`}
                    onClick={() => applyDualWeightPct(50)}
                  >
                    双源均衡 5:5
                  </button>
                  <button
                    type="button"
                    className={`${styles.btnSmall} ${labPct === 70 ? styles.btnSmallActive : ""}`}
                    onClick={() => applyDualWeightPct(70)}
                  >
                    实操优先 3:7
                  </button>
                  {hasCustomWeights ? (
                    <button
                      type="button"
                      className={styles.btnSmall}
                      onClick={() => resetSourceWeights()}
                    >
                      恢复默认
                    </button>
                  ) : null}
                </div>
              </div>
              <div className={styles.blendSliderRow}>
                <span className={styles.blendEndLabel}>← 更信王权卡（100:0）</span>
                <input
                  type="range"
                  className={styles.blendSlider}
                  min={0}
                  max={100}
                  step={5}
                  value={labPct}
                  aria-label="调整王权抉择卡与计院微实验室的算法权重配比"
                  onChange={(event) => applyDualWeightPct(Number(event.target.value))}
                />
                <span className={styles.blendEndLabel}>更信微实验室（0:100） →</span>
              </div>
            </>
          ) : (
            <div className={styles.blendHintRow}>
              <span>
                <strong>多源权重配比：</strong>
                {blendSources.length === 1
                  ? `当前仅录入「${blendSources[0].label}」（100% 生效）；再录入另一个主来源后即可在此自由拖动算法配比。`
                  : "同时录入「王权抉择卡」与「计院微实验室」后，可在此自由调节两者对星图与 8 锚的算法权重配比。"}
              </span>
              {!labBlend && onOpenMicroLab ? (
                <button type="button" className={styles.btnSmall} onClick={onOpenMicroLab}>
                  去微实验室试用评分 →
                </button>
              ) : null}
            </div>
          )}
        </div>

        {/* 显眼的大号设置控制栏 */}
        <div className={styles.controlsBar}>
          <div className={styles.controlsGroup}>
            <span className={styles.controlLabel}>当前年级：</span>
            <div className={styles.segmented} role="group" aria-label="选择你的年级">
              <button
                type="button"
                className={`${styles.segBtn} ${record.studentGrade === "junior" ? styles.segBtnActive : ""}`}
                onClick={() => handleSelectGrade("junior")}
              >
                大三（提前探索）
              </button>
              <button
                type="button"
                className={`${styles.segBtn} ${record.studentGrade === "senior" ? styles.segBtnActive : ""}`}
                onClick={() => handleSelectGrade("senior")}
              >
                大四（毕设选题）
              </button>
            </div>

            <label
              className={`${styles.checkboxCard} ${includePostdocs ? styles.checkboxCardActive : ""}`}
            >
              <input
                className={styles.checkboxInput}
                type="checkbox"
                checked={includePostdocs}
                onChange={(event) => setIncludePostdocs(event.target.checked)}
              />
              <span>包含博士后候选（9 位，需确认指导资格）</span>
            </label>
          </div>

          <div className={styles.controlsGroup}>
            <button
              type="button"
              className={styles.btn}
              disabled={!hasAnyManualOverride}
              onClick={() => clearAllManual()}
            >
              恢复全部自动测算值
            </button>
            <button
              type="button"
              className={styles.btn}
              disabled={activeSources.length === 0 && !hasAnyManualOverride && !record.studentGrade}
              onClick={() => {
                resetProfile();
                setPendingIntent(null);
                setMergedNotice(null);
                setExplanations({});
              }}
            >
              清空全部数据
            </button>
          </div>
        </div>
      </section>

      {/* =================================================================
          模块 2：第一部分：科研星图（保留 Prediger 模型解释 + 四象限视觉图例）
          ================================================================= */}
      <section className={styles.panel} aria-labelledby="prediger-heading">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle} id="prediger-heading">
              第一部分：科研星图
            </h2>
            <p className={styles.panelSub}>
              基于职业心理学 <strong>Prediger 二维工作偏好坐标模型（1982）</strong>：横轴区分「底层硬件/系统」与「用户交互/行业应用」，纵轴区分「成熟工程/数据」与「前沿理论/新方法」。全院每位导师按公开研究方向落在图中，离你越近表示研究偏好越契合。
            </p>
          </div>
        </div>

        {crossModalInsight ? (
          <div
            className={
              crossModalInsight.kind === "contrast"
                ? `${styles.insightBanner} ${styles.insightBannerContrast}`
                : styles.insightBanner
            }
            role="status"
          >
            <strong>{crossModalInsight.headline}：</strong>
            <span>{crossModalInsight.detail}</span>
          </div>
        ) : null}

        <div className={styles.starStack}>
          {overriddenFields.predigerX || overriddenFields.predigerY ? (
            <div className={styles.coordOverrideBanner} role="status">
              <p className={styles.coordOverrideText}>
                {activeSources.length > 0 ? (
                  <>
                    当前星图正在使用<strong>手动微调坐标（{effectiveInput.prediger.x.toFixed(2)}，{effectiveInput.prediger.y.toFixed(2)}）</strong>
                    ，已覆盖由 {activeSources.length} 项互动来源（{activeSources.map((s) => s.label).join(" + ")}）汇总出的多源综合原位（
                    {computed.prediger.x.toFixed(2)}，{computed.prediger.y.toFixed(2)}）。
                  </>
                ) : (
                  <>
                    当前星图正在使用<strong>手动微调坐标（{effectiveInput.prediger.x.toFixed(2)}，{effectiveInput.prediger.y.toFixed(2)}）</strong>
                    （尚未记录互动游戏来源，默认原点为 0.00，0.00）。
                  </>
                )}
              </p>
              <button
                type="button"
                className={`${styles.btnSmall} ${styles.btnSmallActive}`}
                onClick={() => clearManualField({ kind: "prediger" })}
              >
                ↩ 同步回多源综合测算坐标
              </button>
            </div>
          ) : null}

          <PredigerStarMap
            studentCoord={effectiveInput.prediger}
            computedCoord={computed.prediger}
            isOverridden={overriddenFields.predigerX || overriddenFields.predigerY}
            mentors={visibleProfiles}
            topMatches={matchOutput.mentorMatches}
            selectedMentorId={activeCompareMentorId}
            onSelectMentor={(mentorId) => setPickedMentorId(mentorId)}
            onPickCoord={(coord) => updateManualOverrides({ prediger: coord })}
          />

          <div className={styles.starBelowGrid}>
            <div className={styles.starBelowCol}>
              <div className={styles.summaryBox}>
                <div className={styles.summaryTitle}>当前落点：{quadrantMeta.name}</div>
                <div>{quadrantMeta.description}</div>
              </div>

              {/* 四象限可视化图例卡片（2×2 对应星图四个角） */}
              <div className={styles.quadrantKeyGrid} aria-label="四象限含义图解">
                {(
                  [
                    {
                      id: "Q2_hardcore_algo",
                      tag: "Q2 左上",
                      title: "硬核算法攻坚",
                      sample: "芯片 / 具身 / 运筹优化",
                    },
                    {
                      id: "Q1_creative_app",
                      tag: "Q1 右上",
                      title: "创意交互应用",
                      sample: "人机交互 / 大模型 / 可视计算",
                    },
                    {
                      id: "Q3_system_infra",
                      tag: "Q3 左下",
                      title: "底层架构工程",
                      sample: "高性能 / 网络 / 安全 / 数据库",
                    },
                    {
                      id: "Q4_product_data",
                      tag: "Q4 右下",
                      title: "业务数据产品",
                      sample: "软件工程 / 推荐检索 / 服务计算",
                    },
                  ] as const
                ).map((q) => {
                  const active = matchOutput.studentSummary.quadrantId === q.id;
                  return (
                    <div
                      key={q.id}
                      className={`${styles.quadrantKeyCard} ${active ? styles.quadrantKeyCardActive : ""}`}
                    >
                      <div className={styles.quadrantKeyHead}>
                        <span className={`${styles.tierBadge} ${active ? styles.tierBadgeCore : ""}`}>
                          {q.tag}
                        </span>
                        <span>{q.title}</span>
                      </div>
                      <div className={styles.quadrantKeySub}>{q.sample}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className={styles.sliderList}>
              <div
                className={`${styles.sliderRow} ${overriddenFields.predigerX ? styles.sliderRowOverridden : ""}`}
              >
                <div className={styles.sliderMeta}>
                  <span className={styles.sliderName}>
                    横轴 X（底层系统 ↔ 行业应用）
                    {overriddenFields.predigerX ? <span className={styles.tierBadge}>已手动修改</span> : null}
                  </span>
                  <span className={styles.sliderValueGroup}>
                    {overriddenFields.predigerX ? (
                      <>
                        <span className={styles.computedHint}>测算 {computed.prediger.x.toFixed(2)}</span>
                        <button
                          type="button"
                          className={styles.btnSmall}
                          onClick={() => clearManualField({ kind: "predigerX" })}
                        >
                          恢复
                        </button>
                      </>
                    ) : null}
                    <strong>{effectiveInput.prediger.x.toFixed(2)}</strong>
                  </span>
                </div>
                <input
                  className={styles.rangeInput}
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={effectiveInput.prediger.x}
                  aria-label="微调横轴 X 坐标"
                  onChange={(event) =>
                    updateManualOverrides({ prediger: { x: Number(event.target.value) } })
                  }
                />
                <div className={styles.axisEnds}>
                  <span>-1.0 底层硬件与系统代码</span>
                  <span>0.0 均衡</span>
                  <span>+1.0 交互界面与行业应用</span>
                </div>
              </div>

              <div
                className={`${styles.sliderRow} ${overriddenFields.predigerY ? styles.sliderRowOverridden : ""}`}
              >
                <div className={styles.sliderMeta}>
                  <span className={styles.sliderName}>
                    纵轴 Y（成熟工程 ↔ 前沿理论）
                    {overriddenFields.predigerY ? <span className={styles.tierBadge}>已手动修改</span> : null}
                  </span>
                  <span className={styles.sliderValueGroup}>
                    {overriddenFields.predigerY ? (
                      <>
                        <span className={styles.computedHint}>测算 {computed.prediger.y.toFixed(2)}</span>
                        <button
                          type="button"
                          className={styles.btnSmall}
                          onClick={() => clearManualField({ kind: "predigerY" })}
                        >
                          恢复
                        </button>
                      </>
                    ) : null}
                    <strong>{effectiveInput.prediger.y.toFixed(2)}</strong>
                  </span>
                </div>
                <input
                  className={styles.rangeInput}
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={effectiveInput.prediger.y}
                  aria-label="微调纵轴 Y 坐标"
                  onChange={(event) =>
                    updateManualOverrides({ prediger: { y: Number(event.target.value) } })
                  }
                />
                <div className={styles.axisEnds}>
                  <span>-1.0 成熟工程与数据分析</span>
                  <span>0.0 均衡</span>
                  <span>+1.0 前沿理论与新方法探索</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================
          模块 3：第二部分：职业锚画像（保留施恩 8 锚理论解释与每项直白说明）
          ================================================================= */}
      <section className={styles.panel} aria-labelledby="anchors-heading">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle} id="anchors-heading">
              第二部分：职业锚画像
            </h2>
            <p className={styles.panelSub}>
              基于麻省理工学院（MIT）埃德加·施恩提出的 <strong>8 种职业锚理论</strong>，刻画选择毕业设计时最看重的 8 项核心诉求。按本科毕设相关性分为核心、场景、辅助三档权重。
            </p>
          </div>
        </div>

        <div className={styles.anchorSectionGrid}>
          <div className={styles.starSideCol}>
            <ScheinRadarChart
              effectiveAnchors={effectiveInput.anchors}
              computedAnchors={computed.anchors}
              hasManualOverride={overriddenFields.anchors.length > 0}
              compareMentor={activeCompareProfile}
            />

            <div className={styles.summaryBox}>
              <div className={styles.summaryTitle}>
                你当前最看重的两项诉求：
                {topAnchors.map((a) => `${SCHEIN_ANCHOR_META[a.key].name}(${a.key})`).join(" + ")}
              </div>
              <div>
                {SCHEIN_ANCHOR_META[topAnchors[0].key].studentDescription}
                相对最次要的一项为「{SCHEIN_ANCHOR_META[lowestAnchor.key].name}({lowestAnchor.key})」。
              </div>
            </div>
          </div>

          <div className={styles.anchorCardsGrid}>
            {SCHEIN_ANCHOR_KEYS.map((key) => {
              const meta = SCHEIN_ANCHOR_META[key];
              const value = effectiveInput.anchors[key];
              const isManual = overriddenFields.anchors.includes(key);
              return (
                <div
                  key={key}
                  className={`${styles.sliderRow} ${isManual ? styles.sliderRowOverridden : ""}`}
                >
                  <div className={styles.sliderMeta}>
                    <span className={styles.sliderName}>
                      {meta.name}（{key}）
                      <span
                        className={`${styles.tierBadge} ${meta.tier === 1 ? styles.tierBadgeCore : ""}`}
                      >
                        {TIER_LABEL[meta.tier]}
                      </span>
                      {isManual ? <span className={styles.tierBadge}>手动</span> : null}
                    </span>
                    <span className={styles.sliderValueGroup}>
                      {isManual ? (
                        <>
                          <span className={styles.computedHint}>
                            测算 {Math.round(computed.anchors[key] * 100)}%
                          </span>
                          <button
                            type="button"
                            className={styles.btnSmall}
                            onClick={() => clearManualField({ kind: "anchor", key })}
                          >
                            恢复
                          </button>
                        </>
                      ) : null}
                      <strong>{Math.round(value * 100)}%</strong>
                    </span>
                  </div>
                  <p className={styles.anchorDesc}>{meta.studentDescription}</p>
                  <input
                    className={styles.rangeInput}
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={value}
                    aria-label={`微调 ${meta.name}`}
                    onChange={(event) =>
                      updateManualOverrides({ anchors: { [key]: Number(event.target.value) } })
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =================================================================
          模块 4：第三部分：自由想法补充（先解析预览 → 用户决定是否融入）
          ================================================================= */}
      <section className={styles.panel} aria-labelledby="intent-heading">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle} id="intent-heading">
              第三部分：自由想法补充
            </h2>
          </div>
        </div>

        <form className={styles.intentForm} onSubmit={handlePreviewIntent}>
          <input
            className={styles.intentInput}
            type="text"
            maxLength={500}
            value={intentText}
            onChange={(event) => setIntentText(event.target.value)}
            placeholder="例如：我想做一个帮视障人士识别红绿灯的手机 App，兼顾大四实习节奏……"
          />
          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={intentText.trim().length < 2 || intentLoading}
          >
            {intentLoading ? "正在解析…" : "先解析预览"}
          </button>
        </form>

        <div className={styles.exampleRow}>
          <span>快速填入示例：</span>
          {SAMPLE_INTENTS.map((sample) => (
            <button
              key={sample}
              type="button"
              className={styles.btnSmall}
              onClick={() => {
                setIntentText(sample);
                setPendingIntent(null);
              }}
            >
              {sample.slice(0, 18)}…
            </button>
          ))}
        </div>

        {/* 解析预览与二次确认框 */}
        {pendingIntent ? (
          <div className={styles.previewCard} role="region" aria-label="自由想法解析结果预览">
            <div className={styles.previewHead}>
              <strong>
                解析结果预览（来源：{pendingIntent.source === "ai" ? "DeepSeek 大模型" : "本地关键词规则"}）
              </strong>
              <span className={styles.tierBadge}>尚未写入画像，等待你的确认</span>
            </div>

            {pendingHasSignal ? (
              <>
                <div>{pendingIntent.summary}</div>
                <div className={styles.previewSignals}>
                  {pendingIntent.preferredDirections.map((dir) => (
                    <span key={dir.directionId} className={`${styles.pill} ${styles.pillAccent}`}>
                      意向方向：{DIRECTION_MODEL_BY_ID.get(dir.directionId)?.name ?? dir.directionId}
                    </span>
                  ))}
                  {Math.abs(pendingIntent.predigerShift.dx) >= 0.02 ? (
                    <span className={styles.pill}>
                      横轴 X 偏移：{pendingIntent.predigerShift.dx > 0 ? "+" : ""}
                      {pendingIntent.predigerShift.dx.toFixed(2)}
                    </span>
                  ) : null}
                  {Math.abs(pendingIntent.predigerShift.dy) >= 0.02 ? (
                    <span className={styles.pill}>
                      纵轴 Y 偏移：{pendingIntent.predigerShift.dy > 0 ? "+" : ""}
                      {pendingIntent.predigerShift.dy.toFixed(2)}
                    </span>
                  ) : null}
                  {Object.entries(pendingIntent.anchorBoost).map(([key, delta]) => {
                    const anchorKey = key as (typeof SCHEIN_ANCHOR_KEYS)[number];
                    if (typeof delta !== "number" || Math.abs(delta) < 0.02) return null;
                    return (
                      <span key={key} className={styles.pill}>
                        {SCHEIN_ANCHOR_META[anchorKey].name}：{delta > 0 ? "+" : ""}
                        {Math.round(delta * 100)}%
                      </span>
                    );
                  })}
                </div>
              </>
            ) : (
              <div>
                <strong>未从输入内容中识别出具体的计算机方向或诉求信号。</strong>
                建议描述具体的技术领域（如视觉、大模型、软件工程、芯片、网络安全）或毕业目标（如发论文、找工作、做应用），再重新解析。
              </div>
            )}

            <div className={styles.previewActions}>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={!pendingHasSignal}
                onClick={handleConfirmMergeIntent}
              >
                确认融入我的画像
              </button>
              <button
                type="button"
                className={styles.btn}
                onClick={() => setPendingIntent(null)}
              >
                放弃本次解析
              </button>
            </div>
          </div>
        ) : null}

        {mergedNotice ? (
          <div className={styles.intentMergedNotice} role="status">
            {mergedNotice}
          </div>
        ) : null}
      </section>

      {/* =================================================================
          模块 5：第四部分：推荐方向与契合导师（默认前 4 位，其余可展开）
          ================================================================= */}
      <section className={styles.panel} aria-labelledby="results-heading">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle} id="results-heading">
              第四部分：推荐方向与契合导师
            </h2>
          </div>
        </div>

        {/* 规整的两层筛选区 */}
        <div className={styles.filterGroup}>
          <div className={styles.filterRow} role="group" aria-label="按研究方向筛选">
            <span className={styles.filterRowLabel}>研究方向：</span>
            <button
              type="button"
              className={`${styles.dirChip} ${restrictDirectionId === null ? styles.dirChipActive : ""}`}
              onClick={() => {
                setRestrictDirectionId(null);
                setVisibleMentorCount(4);
              }}
            >
              全部方向
            </button>
            {displayedDirections.map((dir) => {
              const spec = DIRECTION_MODEL_BY_ID.get(dir.directionId);
              const active = restrictDirectionId === dir.directionId;
              return (
                <button
                  key={dir.directionId}
                  type="button"
                  className={`${styles.dirChip} ${active ? styles.dirChipActive : ""}`}
                  onClick={() => {
                    setRestrictDirectionId(active ? null : dir.directionId);
                    setVisibleMentorCount(4);
                  }}
                >
                  <span>{spec?.name ?? dir.directionId}</span>
                  <span className={styles.dirScore}>{dir.fitScore.toFixed(1)}</span>
                  {dir.isInspirationCandidate ? <span className={styles.sparkTag}>灵感池</span> : null}
                </button>
              );
            })}
            <button
              type="button"
              className={`${styles.btnSmall} ${onlyInspirationDirs ? styles.btnSmallActive : ""}`}
              onClick={() => {
                setOnlyInspirationDirs((v) => !v);
                setShowAllDirections(false);
              }}
            >
              {onlyInspirationDirs ? "显示全部 20 方向" : "仅看跨界灵感池"}
            </button>
            {filteredDirections.length > 4 ? (
              <button
                type="button"
                className={styles.btnSmall}
                onClick={() => setShowAllDirections((v) => !v)}
              >
                {showAllDirections
                  ? "收起方向列表 ▴"
                  : `展开其余 ${filteredDirections.length - 4} 个方向 ▾`}
              </button>
            ) : null}
          </div>

          <div className={styles.filterRow} role="group" aria-label="按公开招募信号筛选">
            <span className={styles.filterRowLabel}>公开条件：</span>
            {(
              [
                ["all", "不限条件"],
                ["undergrad_welcome", "官网欢迎本科生"],
                ["early_junior", "欢迎大三提前进组"],
                ["competition", "支持本科生竞赛"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`${styles.dirChip} ${quickFilter === key ? styles.dirChipActive : ""}`}
                onClick={() => {
                  setQuickFilter(key);
                  setVisibleMentorCount(4);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* 导师契合卡片四宫格（默认 4 位） */}
        {displayedMentors.length > 0 ? (
          <ul className={styles.mentorGrid}>
            {displayedMentors.map((match) => {
              const teacher = teacherById.get(match.mentorId);
              const isSelected = match.mentorId === activeCompareMentorId;
              const explain = explanations[match.mentorId];
              const isExplaining = explainingId === match.mentorId;

              return (
                <li
                  key={match.mentorId}
                  className={`${styles.mentorCard} ${isSelected ? styles.mentorCardSelected : ""}`}
                >
                  <div className={styles.mentorHead}>
                    <h3 className={styles.mentorName}>
                      {match.name}
                      {match.title ? <span className={styles.mentorTitle}>{match.title}</span> : null}
                    </h3>
                    <span className={styles.fitBadge}>契合度 {match.fitScore.toFixed(1)}%</span>
                  </div>

                  {/* 4 维得分条 */}
                  <div className={styles.breakdownGrid}>
                    <div className={styles.barCell}>
                      <div className={styles.barLabel}>
                        <span>S1 兴趣</span>
                        <span>{Math.round(match.breakdown.s1Interest * 100)}</span>
                      </div>
                      <div className={styles.barTrack}>
                        <div
                          className={styles.barFill}
                          style={{ width: `${Math.round(match.breakdown.s1Interest * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div className={styles.barCell}>
                      <div className={styles.barLabel}>
                        <span>S2 8锚</span>
                        <span>{Math.round(match.breakdown.s2Anchor * 100)}</span>
                      </div>
                      <div className={styles.barTrack}>
                        <div
                          className={styles.barFill}
                          style={{ width: `${Math.round(match.breakdown.s2Anchor * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div className={styles.barCell}>
                      <div className={styles.barLabel}>
                        <span>S3 领域</span>
                        <span>
                          {match.breakdown.s3Domain === null
                            ? "—"
                            : Math.round(match.breakdown.s3Domain * 100)}
                        </span>
                      </div>
                      <div className={styles.barTrack}>
                        <div
                          className={styles.barFill}
                          style={{
                            width: `${match.breakdown.s3Domain === null ? 0 : Math.round(match.breakdown.s3Domain * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                    <div className={styles.barCell}>
                      <div className={styles.barLabel}>
                        <span>S4 可达</span>
                        <span>{Math.round(match.breakdown.s4Accessibility * 100)}</span>
                      </div>
                      <div className={styles.barTrack}>
                        <div
                          className={styles.barFill}
                          style={{ width: `${Math.round(match.breakdown.s4Accessibility * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className={styles.tagRow}>
                    {match.topAlignedAnchors.map((key) => (
                      <span key={key} className={styles.miniTag}>
                        契合：{SCHEIN_ANCHOR_META[key].shortLabel}({key})
                      </span>
                    ))}
                    {match.objectiveSignals.earlyUndergradWelcome ? (
                      <span className={`${styles.miniTag} ${styles.miniTagWarn}`}>欢迎大三提前进组</span>
                    ) : null}
                    {match.objectiveSignals.competitionFriendly ? (
                      <span className={styles.miniTag}>支持本科生竞赛</span>
                    ) : null}
                    {match.objectiveSignals.highIntensityWarning ? (
                      <span className={`${styles.miniTag} ${styles.miniTagWarn}`}>官网明示高强度投入</span>
                    ) : null}
                    {match.eligibilityNote ? (
                      <span className={`${styles.miniTag} ${styles.miniTagWarn}`}>需确认博士后指导资格</span>
                    ) : null}
                  </div>

                  <ul className={styles.reasonList}>
                    {match.ruleBasedReasons.slice(0, 2).map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>

                  <div className={styles.linkRow}>
                    {teacher?.publicEmail ? (
                      <a href={`mailto:${teacher.publicEmail}`}>邮箱 · {teacher.publicEmail}</a>
                    ) : (
                      <span>官网未公开邮箱</span>
                    )}
                    {teacher?.source?.url ? (
                      <a href={teacher.source.url} target="_blank" rel="noreferrer noopener">
                        官方主页 ↗
                      </a>
                    ) : null}
                    <span>
                      TOPSIS D⁺={match.topsis.dPlus.toFixed(3)} / D⁻={match.topsis.dMinus.toFixed(3)}
                    </span>
                  </div>

                  <div className={styles.cardActions}>
                    <button
                      type="button"
                      className={`${styles.btnSmall} ${isSelected ? styles.btnSmallActive : ""}`}
                      onClick={() => setPickedMentorId(match.mentorId)}
                    >
                      {isSelected ? "正在星图与雷达中对比" : "在星图与雷达中对比"}
                    </button>
                    <button
                      type="button"
                      className={styles.btnSmall}
                      disabled={isExplaining}
                      onClick={() => handleExplainMentor(match.mentorId)}
                    >
                      {isExplaining
                        ? "生成中…"
                        : explain
                          ? "重新生成解读与邮件"
                          : "生成白盒解读与联系邮件"}
                    </button>
                  </div>

                  {explain ? (
                    <div className={styles.explainDrawer}>
                      <div className={styles.sliderMeta}>
                        <strong>
                          白盒契合解读（{explain.source === "ai" ? "DeepSeek 生成" : "确定性规则生成"}）
                        </strong>
                        <button
                          type="button"
                          className={styles.btnSmall}
                          onClick={() => handleCopyEmail(match.mentorId, explain.outreachEmailDraft)}
                        >
                          {copiedId === match.mentorId ? "已复制邮件草稿 ✓" : "复制联系邮件草稿"}
                        </button>
                      </div>
                      <div>{explain.matchNarrative}</div>
                      <pre className={styles.emailPre}>{explain.outreachEmailDraft}</pre>
                      <div>
                        <strong>建议首次沟通的 3 个破冰问题：</strong>
                        <ol className={styles.reasonList} style={{ marginTop: 4 }}>
                          {explain.interviewQuestions.map((q) => (
                            <li key={q}>{q}</li>
                          ))}
                        </ol>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className={styles.emptyState}>
            当前筛选条件下暂无符合的导师，请尝试放宽「研究方向」或「公开条件」筛选。
          </div>
        )}

        {/* 折叠 / 展开控制条 */}
        {filteredMentors.length > 4 ? (
          <div className={styles.expandBar}>
            <span className={styles.panelSub} style={{ margin: 0 }}>
              当前展示前 <strong>{displayedMentors.length}</strong> 位，共匹配{" "}
              <strong>{filteredMentors.length}</strong> 位导师
            </span>
            <div className={styles.controlsGroup}>
              {visibleMentorCount < filteredMentors.length ? (
                <button
                  type="button"
                  className={styles.btn}
                  onClick={() =>
                    setVisibleMentorCount((n) => Math.min(filteredMentors.length, n + 6))
                  }
                >
                  展开查看更多导师（+{Math.min(6, filteredMentors.length - visibleMentorCount)} 位）▾
                </button>
              ) : null}
              {visibleMentorCount > 4 ? (
                <button
                  type="button"
                  className={styles.btn}
                  onClick={() => setVisibleMentorCount(4)}
                >
                  收起至前 4 位 ▴
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <p className={styles.disclaimer}>{MATCHING_CONSTANTS.COMPLIANCE_DISCLAIMER}</p>
      </section>

      {/* =================================================================
          模块 6：算法白盒透视（全可视化：AHP 环形图 + 8锚阶梯柱状图 + TOPSIS 轨道图）
          ================================================================= */}
      <details className={styles.detailsBox}>
        <summary className={styles.detailsSummary}>
          <span>算法白盒透视（点击展开实时可视化图表） ▾</span>
          <span className={`${styles.tierBadge} ${styles.tierBadgeCore}`}>
            AHP 一致性校验通过 · CR = {activeAhp.cr.toFixed(4)}
          </span>
        </summary>
        <div className={styles.detailsBody}>
          <div className={styles.formulaGrid}>
            <AhpDonutChart
              mode={matchOutput.mode}
              weights={activeAhp.weights}
              cr={activeAhp.cr}
            />
            <AnchorTierBarChart weights={PRESET_AHP_ANCHOR.weights} />
            <TopsisTrackChart match={activeCompareMatch} />
          </div>
        </div>
      </details>
    </div>
  );
}
