"use client";

/**
 * 「计院微实验室」独立侧栏工作台（Phase 1A 汇报版坚实框架）。
 *
 * 三大核心模块：
 * 1. 双模态定位与实时引擎状态摘要（与「我的兴趣画像」多源聚合器 100% 同步）；
 * 2. 学术设计依据与白盒数学推断说明（Hewner 2011 / UCI 2024 / Hidi & Renninger / O'Keefe 2018）；
 * 3. 4 象限 × 2 方向 = 8 个代表性真工作微切片蓝图矩阵 + 真实 1~10 分评分与白盒结算抽屉。
 */
import { useEffect, useMemo, useState } from "react";

import type { MicroLabRating, PredigerQuadrantId } from "@/contracts";
import { resolvePredigerQuadrant } from "../matching-engine";
import {
  DIRECTION_MODEL_BY_ID,
  PREDIGER_QUADRANT_META,
  SCHEIN_ANCHOR_KEYS,
  SCHEIN_ANCHOR_META,
} from "../model-config";
import { useStudentProfile } from "../use-student-profile";
import {
  computeStationMarginalImpact,
  inferProfileFromLabRatings,
  labRatingsToSourceContribution,
} from "./inference";
import styles from "./lab-lobby.module.css";
import {
  ACADEMIC_REFERENCES,
  MICRO_LAB_SOURCE_ID,
  MICRO_LAB_STATION_BY_ID,
  MICRO_LAB_STATIONS,
} from "./registry";
import type { MicroLabStationMeta } from "./types";

const QUADRANT_ORDER: readonly PredigerQuadrantId[] = [
  "Q1_creative_app",
  "Q2_hardcore_algo",
  "Q3_system_infra",
  "Q4_product_data",
];

function formatSigned(value: number, digits = 2): string {
  const rounded = Number(value.toFixed(digits));
  if (Math.abs(rounded) < 1e-6) return "0.00";
  return rounded > 0 ? `+${rounded.toFixed(digits)}` : rounded.toFixed(digits);
}

export interface MicroLabLobbyProps {
  accountId: string;
  onOpenProfileWorkbench: () => void;
  onBackToMatch: () => void;
}

export function MicroLabLobby({
  accountId,
  onOpenProfileWorkbench,
  onBackToMatch,
}: MicroLabLobbyProps) {
  const { record, snapshot, saveMicroLabState } = useStudentProfile(accountId);
  const [showFormula, setShowFormula] = useState(false);
  const [activeStationId, setActiveStationId] = useState<string | null>(null);
  const [draftScore, setDraftScore] = useState<number>(8);
  const [draftCurious, setDraftCurious] = useState<boolean>(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const ratings = useMemo<Record<string, MicroLabRating>>(
    () => record.microLabRatings ?? {},
    [record.microLabRatings],
  );
  const inferred = useMemo(() => inferProfileFromLabRatings(ratings), [ratings]);
  const activeStation: MicroLabStationMeta | null = activeStationId
    ? (MICRO_LAB_STATION_BY_ID.get(activeStationId) ?? null)
    : null;

  useEffect(() => {
    if (!activeStationId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveStationId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeStationId]);

  function openStation(station: MicroLabStationMeta) {
    const existing = ratings[station.id];
    setActiveStationId(station.id);
    setDraftScore(existing ? existing.score : 8);
    setDraftCurious(existing ? existing.unfamiliarButCurious : false);
    setSaveNotice(null);
  }

  function handleSaveRating() {
    if (!activeStation) return;
    const now = new Date().toISOString();
    const nextRatings: Record<string, MicroLabRating> = {
      ...ratings,
      [activeStation.id]: {
        stationId: activeStation.id,
        directionId: activeStation.directionId,
        score: draftScore,
        unfamiliarButCurious: draftCurious,
        ratedAt: now,
      },
    };
    const contribution = labRatingsToSourceContribution(nextRatings, now);
    saveMicroLabState(nextRatings, contribution);
    setSaveNotice("已保存并实时同步至「我的兴趣画像」多源聚合引擎。");
  }

  function handleRemoveStationRating(stationId: string) {
    if (!(stationId in ratings)) return;
    const now = new Date().toISOString();
    const nextRatings: Record<string, MicroLabRating> = { ...ratings };
    delete nextRatings[stationId];
    const contribution = labRatingsToSourceContribution(nextRatings, now);
    saveMicroLabState(nextRatings, contribution);
    setSaveNotice("已移除该工位评分，多源画像已自动回算。");
  }

  function handleClearAllRatings() {
    saveMicroLabState({}, null);
    setSaveNotice(null);
  }

  // 实时预览（用户拖动滑块/切换不熟保护时即可预演结算效果，点击保存正式写入 Store）
  const previewRatings = useMemo<Record<string, MicroLabRating>>(() => {
    if (!activeStation) return ratings;
    return {
      ...ratings,
      [activeStation.id]: {
        stationId: activeStation.id,
        directionId: activeStation.directionId,
        score: draftScore,
        unfamiliarButCurious: draftCurious,
        ratedAt: ratings[activeStation.id]?.ratedAt ?? "preview",
      },
    };
  }, [activeStation, ratings, draftScore, draftCurious]);

  const previewImpact = useMemo(
    () => (activeStation ? computeStationMarginalImpact(previewRatings, activeStation.id) : null),
    [activeStation, previewRatings],
  );

  const labBlendInfo = snapshot.blendSources.find((src) => src.sourceId === MICRO_LAB_SOURCE_ID);
  const reignsBlendInfo = snapshot.blendSources.find((src) => src.sourceId === "reigns-cards");
  const labQuadrant =
    inferred.ratedCount > 0
      ? PREDIGER_QUADRANT_META[resolvePredigerQuadrant(inferred.prediger)]
      : null;

  return (
    <div className={styles.lobby}>
      {/* =================================================================
          模块 1：双模态架构定位与实时引擎状态
          ================================================================= */}
      <section className={styles.panelHighlight} aria-labelledby="micro-lab-overview-heading">
        <div className={styles.heroHead}>
          <div>
            <p className="eyebrow">第二采集源 · 真实工作微切片（Phase 1A 框架已上线）</p>
            <h2 className={styles.heroTitle} id="micro-lab-overview-heading">
              4 象限 × 8 个代表性方向蓝图与白盒反推引擎
            </h2>
            <p className={styles.heroDesc}>
              与「王权抉择卡」测价值观与毕业节奏不同，「计院微实验室」旨在让你用 30–60 秒亲手体验真实计算机工作切片，
              再仅凭<strong> 1–10 分主观喜好 +「不熟但想学」保护</strong>白盒反推 Prediger 坐标与施恩 8 锚。
              当前 8 个交互沙盒排期开发中，<strong>底层白盒反推与多源权重融合引擎已全部上线</strong>，可点开任意工位预览蓝图并实测评分联调。
            </p>
          </div>
          <div className={styles.heroActions}>
            <button type="button" className={styles.btnPrimary} onClick={onOpenProfileWorkbench}>
              前往「我的兴趣画像」调权重 →
            </button>
            <button type="button" className={styles.btnSecondary} onClick={onBackToMatch}>
              去玩王权抉择卡
            </button>
            {inferred.ratedCount > 0 ? (
              <button type="button" className={styles.btnGhost} onClick={handleClearAllRatings}>
                清空微实验室评分
              </button>
            ) : null}
          </div>
        </div>

        <div className={styles.summaryStrip}>
          <div className={styles.summaryCell}>
            <span className={styles.summaryLabel}>已体验 / 已评分工位</span>
            <span className={styles.summaryValue}>{inferred.ratedCount} / 8 个锚点方向</span>
            <span className={styles.summaryNote}>无需全玩，任意评 1~3 个纠结方向即可生效</span>
          </div>
          <div className={styles.summaryCell}>
            <span className={styles.summaryLabel}>微实验室独立推算坐标</span>
            <span className={styles.summaryValue}>
              {inferred.ratedCount > 0
                ? `(${inferred.prediger.x.toFixed(2)}, ${inferred.prediger.y.toFixed(2)})`
                : "待录入评分"}
            </span>
            <span className={styles.summaryNote}>
              {labQuadrant ? `指向：${labQuadrant.name}` : "完全基于 model-config.ts 官方先验反推"}
            </span>
          </div>
          <div className={styles.summaryCell}>
            <span className={styles.summaryLabel}>当前多源权重融合状态</span>
            <span className={styles.summaryValue}>
              {labBlendInfo && reignsBlendInfo
                ? `王权 ${Math.round(reignsBlendInfo.normalizedRatio * 100)}% : 微实验室 ${Math.round(labBlendInfo.normalizedRatio * 100)}%`
                : labBlendInfo
                  ? "微实验室 100% 独立生效"
                  : "未写入（评分后自动激活）"}
            </span>
            <span className={styles.summaryNote}>
              {labBlendInfo && reignsBlendInfo
                ? "可在「我的兴趣画像 · STEP 02」自由拖动配比滑块"
                : "采用归一化加权混合（Convex Blend），绝不溢出"}
            </span>
          </div>
        </div>
      </section>

      {/* =================================================================
          模块 2：学术理论与标杆产品背书 + 白盒公式说明
          ================================================================= */}
      <section className={styles.panel} aria-labelledby="micro-lab-basis-heading">
        <div className={styles.sectionHead}>
          <div>
            <p className="eyebrow">设计依据 · 学术文献与行业标杆</p>
            <h2 className={styles.sectionTitle} id="micro-lab-basis-heading">
              为什么坚持“真工作微切片 + 零考试受挫 + 1–10 分自评”
            </h2>
          </div>
          <button
            type="button"
            className={styles.btnSecondary}
            aria-expanded={showFormula}
            onClick={() => setShowFormula((prev) => !prev)}
          >
            {showFormula ? "收起白盒数学公式 ▲" : "展开白盒反推与融合公式 ▾"}
          </button>
        </div>

        <div className={styles.refGrid}>
          {ACADEMIC_REFERENCES.map((ref) => (
            <article key={ref.id} className={styles.refCard}>
              <span className={styles.refCite}>{ref.citation}</span>
              <span className={styles.refTopic}>{ref.topic}</span>
              <p className={styles.refFinding}>{ref.coreFinding}</p>
              <p className={styles.refApply}>落地：{ref.designApplication}</p>
            </article>
          ))}
        </div>

        {showFormula ? (
          <div className={styles.formulaBox}>
            <div>
              <strong>1. 偏好中心化与 UCI 2024 防误伤保护：</strong>
              将评分 r ∈ [1, 10] 转为中心化偏好{" "}
              <span className={styles.formulaCode}>a = (r - 5.5) / 4.5 ∈ [-1, +1]</span>
              ；若勾选「目前还不熟，但很想学」，自动执行{" "}
              <span className={styles.formulaCode}>a_eff = max(a, +0.30)</span>，绝不把不熟悉误判为不喜欢。
            </div>
            <div>
              <strong>2. 非对称推离与官方先验反推（零魔法常数）：</strong>
              高分全幅拉近（g = a_eff），低分半幅温和推离（
              <span className={styles.formulaCode}>g = 0.45 · a_eff</span>，避免“不喜欢 A ≠ 狂爱反面 B”）；直接加权融合{" "}
              <span className={styles.formulaCode}>model-config.ts</span> 中该方向的官方 Prediger (x, y) 与施恩 8 锚先验偏移，并配平滑阻尼 τ = 0.65 防单关过激。
            </div>
            <div>
              <strong>3. 多源归一化混合（Convex Blending）：</strong>
              当「王权抉择卡」与「计院微实验室」同时存在时，按用户在 STEP 02 设定的配比（默认 70% : 30%）做归一化加权平均，
              再叠加 AI 自由想法增量与手动微调覆写层——任意拉高某源权重都不会饱和溢出。
            </div>
          </div>
        ) : null}
      </section>

      {/* =================================================================
          模块 3：4 象限 × 2 方向 = 8 个代表性工位蓝图矩阵
          ================================================================= */}
      <section className={styles.panel} aria-labelledby="micro-lab-stations-heading">
        <div className={styles.sectionHead}>
          <div>
            <p className="eyebrow">8 个代表性锚点工位 · 覆盖全院 4 象限 7 个 ACM 一级大类</p>
            <h2 className={styles.sectionTitle} id="micro-lab-stations-heading">
              挑你最好奇的 1~3 个方向，查看真实工作蓝图并实测评分引擎
            </h2>
          </div>
        </div>

        <div className={styles.lobby} style={{ marginTop: 0 }}>
          {QUADRANT_ORDER.map((quadId) => {
            const qMeta = PREDIGER_QUADRANT_META[quadId];
            const stations = MICRO_LAB_STATIONS.filter((item) => item.quadrantId === quadId);
            return (
              <div key={quadId} className={styles.quadrantGroup}>
                <header className={styles.quadrantHeader}>
                  <h3 className={styles.quadrantTitle}>{qMeta.name}</h3>
                  <span className={styles.quadrantAxis}>
                    {qMeta.axisSummary} · {qMeta.description}
                  </span>
                </header>

                <div className={styles.stationGrid}>
                  {stations.map((station) => {
                    const spec = DIRECTION_MODEL_BY_ID.get(station.directionId);
                    const rating = ratings[station.id];
                    const topAnchors = spec
                      ? [...SCHEIN_ANCHOR_KEYS]
                          .sort((a, b) => spec.anchors[b] - spec.anchors[a])
                          .slice(0, 3)
                      : [];
                    return (
                      <article
                        key={station.id}
                        className={
                          rating
                            ? `${styles.stationCard} ${styles.stationCardRated}`
                            : styles.stationCard
                        }
                      >
                        <div className={styles.stationTop}>
                          <div className={styles.stationBadgeRow}>
                            <span className={styles.codePill}>{station.code}</span>
                            <span className={styles.phasePill}>
                              {station.phase === 1 ? "Phase 1B 首批" : "Phase 2 扩展"}
                            </span>
                            <span className={styles.statusPill}>交互沙盒开发中</span>
                          </div>
                          {rating ? (
                            <span className={styles.ratedPill}>
                              已评 {rating.score}/10
                              {rating.unfamiliarButCurious ? " · 想学保护" : ""}
                            </span>
                          ) : null}
                        </div>

                        <h4 className={styles.stationTitle}>{station.title}</h4>
                        <p className={styles.stationTagline}>{station.tagline}</p>

                        <div className={styles.stationMeta}>
                          {spec ? (
                            <span className={`${styles.metaTag} ${styles.metaTagStrong}`}>
                              对应：{spec.name}（ACM: {spec.acmL1}）
                            </span>
                          ) : null}
                          <span className={styles.metaTag}>{station.workArtifactTag}</span>
                          {topAnchors.map((key) => (
                            <span key={key} className={styles.metaTag}>
                              {SCHEIN_ANCHOR_META[key].shortLabel}
                            </span>
                          ))}
                        </div>

                        <div className={styles.stationFoot}>
                          <span className={styles.coordNote}>
                            {spec
                              ? `先验 (${spec.prediger.x >= 0 ? "+" : ""}${spec.prediger.x.toFixed(2)}, ${spec.prediger.y >= 0 ? "+" : ""}${spec.prediger.y.toFixed(2)}) · ${station.durationLabel}`
                              : station.durationLabel}
                          </span>
                          <button
                            type="button"
                            className={styles.btnSecondary}
                            onClick={() => openStation(station)}
                          >
                            {rating ? "查看蓝图 / 修改评分 →" : "查看蓝图 & 试用评分引擎 →"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* =================================================================
          工位蓝图预览 + 真实 1~10 分评分与白盒结算抽屉
          ================================================================= */}
      {activeStation ? (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="station-modal-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) setActiveStationId(null);
          }}
        >
          <div className={styles.modalDialog}>
            <header className={styles.modalHead}>
              <div>
                <div className={styles.stationBadgeRow}>
                  <span className={styles.codePill}>{activeStation.code}</span>
                  <span className={styles.phasePill}>
                    {activeStation.phase === 1 ? "Phase 1B 首批沙盒" : "Phase 2 扩展沙盒"}
                  </span>
                  <span className={styles.statusPill}>交互沙盒开发中 · 评分与融合引擎已就绪</span>
                </div>
                <h2 className={styles.modalTitle} id="station-modal-title">
                  {activeStation.title}
                </h2>
                <p className={styles.modalSub}>
                  对应标准方向：{DIRECTION_MODEL_BY_ID.get(activeStation.directionId)?.name} ·{" "}
                  {PREDIGER_QUADRANT_META[activeStation.quadrantId].name} ·{" "}
                  {activeStation.workArtifactTag}
                </p>
              </div>
              <button
                type="button"
                className={styles.modalClose}
                onClick={() => setActiveStationId(null)}
              >
                关闭 ✕
              </button>
            </header>

            <div className={styles.modalGrid}>
              {/* 左栏：真实工作蓝图与零受挫设计预览 */}
              <div className={styles.blueprintCol}>
                <div className={styles.devNotice}>
                  <strong>工位交互沙盒排期开发中（待接入真实前端微工具）</strong>
                  本工位拒绝假积木与考试扣分；汇报阶段先开放完整工作蓝图与已跑通的底层白盒评分/融合引擎，
                  下一迭代将把下方 3 步直接实现为浏览器原生可操作微工作台。
                </div>

                <div>
                  <h3 className={styles.subBlockTitle}>真实科研 / 工程场景</h3>
                  <p className={styles.scenarioText}>{activeStation.scenario}</p>
                </div>

                <div>
                  <h3 className={styles.subBlockTitle}>计划实现的 3 步实操体验（{activeStation.durationLabel}）</h3>
                  <ol className={styles.stepList}>
                    {activeStation.blueprintSteps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>

                <div className={styles.hintBox}>
                  <strong>零受挫「参考思路」兜底（O&apos;Keefe 2018）：</strong>
                  {activeStation.referenceHint}
                  <br />
                  <span>依据：{activeStation.academicBasis}</span>
                </div>
              </div>

              {/* 右栏：真实 1~10 分评分输入 + 白盒影响结算卡 */}
              <div className={styles.engineCol}>
                <div className={styles.ratingBox}>
                  <p className={styles.ratingQuestion}>
                    如果让你在毕设里做这类真实工作，你有多喜欢？（1–10 分）
                  </p>
                  <div className={styles.scoreBar} role="radiogroup" aria-label="1 到 10 分喜好评分">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                      <button
                        key={num}
                        type="button"
                        role="radio"
                        aria-checked={draftScore === num}
                        className={
                          draftScore === num
                            ? `${styles.scoreBtn} ${styles.scoreBtnActive}`
                            : styles.scoreBtn
                        }
                        onClick={() => {
                          setDraftScore(num);
                          setSaveNotice(null);
                        }}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                  <div className={styles.scoreEnds}>
                    <span>1 · 很不喜欢</span>
                    <span>5~6 · 还好/中性</span>
                    <span>10 · 非常喜欢</span>
                  </div>

                  <label className={styles.curiousToggle}>
                    <input
                      type="checkbox"
                      checked={draftCurious}
                      onChange={(event) => {
                        setDraftCurious(event.target.checked);
                        setSaveNotice(null);
                      }}
                    />
                    <span>
                      <strong>目前还不熟，但很想学</strong>
                      <span className={styles.curiousSub}>
                        参考 UCI 2024 毕设匹配研究：将兴趣与熟练度分离，勾选后低/中分不产生负向推离。
                      </span>
                    </span>
                  </label>

                  <div className={styles.ratingActions}>
                    <button type="button" className={styles.btnPrimary} onClick={handleSaveRating}>
                      保存评分并同步到多源画像
                    </button>
                    {ratings[activeStation.id] ? (
                      <button
                        type="button"
                        className={styles.btnGhost}
                        onClick={() => handleRemoveStationRating(activeStation.id)}
                      >
                        移除本工位评分
                      </button>
                    ) : null}
                  </div>
                  {saveNotice ? <p className={styles.summaryNote}>{saveNotice}</p> : null}
                </div>

                {previewImpact ? (
                  <div className={styles.impactCard}>
                    <div className={styles.impactHead}>
                      <h3 className={styles.impactTitle}>白盒模型影响结算预览</h3>
                      <span className={styles.phasePill}>
                        {ratings[activeStation.id] ? "已写入多源画像" : "实时预演"}
                      </span>
                    </div>

                    <div className={styles.impactGrid}>
                      <div className={styles.impactMetric}>
                        偏好有效系数（含保护/非对称）
                        <strong>
                          {formatSigned(previewImpact.effectiveWeight, 2)}
                          {previewImpact.curiousProtected ? " · UCI 保护" : ""}
                        </strong>
                      </div>
                      <div className={styles.impactMetric}>
                        对微实验室坐标边际影响
                        <strong>
                          ΔX {formatSigned(previewImpact.marginalPrediger.x)} / ΔY{" "}
                          {formatSigned(previewImpact.marginalPrediger.y)}
                        </strong>
                      </div>
                    </div>

                    <div>
                      <span className={styles.summaryLabel}>变动最大的施恩职业锚</span>
                      <div className={styles.anchorChipRow} style={{ marginTop: 6 }}>
                        {previewImpact.topAnchorDeltas.length > 0 ? (
                          previewImpact.topAnchorDeltas.map((entry) => (
                            <span
                              key={entry.key}
                              className={
                                entry.delta > 0
                                  ? `${styles.anchorChip} ${styles.anchorChipPos}`
                                  : styles.anchorChip
                              }
                            >
                              {SCHEIN_ANCHOR_META[entry.key].shortLabel}（{entry.key}）{" "}
                              {formatSigned(entry.delta, 2)}
                            </span>
                          ))
                        ) : (
                          <span className={styles.summaryNote}>当前为中性分，锚点无明显偏移</span>
                        )}
                      </div>
                    </div>

                    <p className={styles.summaryNote} style={{ margin: 0 }}>
                      意向方向状态：
                      <strong>
                        {previewImpact.addedToPreferred
                          ? `已将「${DIRECTION_MODEL_BY_ID.get(previewImpact.directionId)?.name}」写入意向方向`
                          : "评分低于阈值，暂不写入意向方向"}
                      </strong>
                    </p>

                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() => {
                        setActiveStationId(null);
                        onOpenProfileWorkbench();
                      }}
                    >
                      去「我的兴趣画像」拖动权重滑块看全院星图变化 →
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
