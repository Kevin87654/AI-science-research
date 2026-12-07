"use client";

/**
 * 面向前端组件的响应式个人兴趣画像 Hook。
 *
 * 一行接入即可同时拿到：
 * - 持久化在当前浏览器的分源档案 `record`（按 `accountId` 隔离，刷新不丢）；
 * - 实时合成的透明快照 `snapshot`（含 `computed` 测算值、`overriddenFields` 覆写标记、`effectiveInput`）；
 * - 实时确定性匹配结果 `matchOutput`（含 20 方向、导师契合分、4 维拆解与 TOPSIS 几何距离）；
 * - 完整操作方法：写入/清除任意小游戏来源、用户拖动滑块手动微调、单项/一键恢复测评值。
 */
import { useCallback, useMemo, useSyncExternalStore } from "react";

import type {
  MatchEngineOutput,
  MicroLabRating,
  ProfileSourceContribution,
  StudentGrade,
  StudentMatchInput,
  StudentProfileRecord,
  SynthesizedProfileSnapshot,
} from "@/contracts";
import { runMatchEngine } from "./matching-engine";
import { ALL_MENTOR_PROFILES } from "./mentor-profiles";
import {
  createEmptyProfileRecord,
  synthesizeStudentProfile,
  type ManualOverrideFieldTarget,
  type ManualOverridePatch,
} from "./profile-aggregator";
import { defaultMatchingProfileStore, type ProfileSaveOutcome } from "./profile-store";

export interface UseStudentProfileResult {
  record: StudentProfileRecord;
  snapshot: SynthesizedProfileSnapshot;
  matchOutput: MatchEngineOutput;
  saveSource: (contribution: ProfileSourceContribution) => ProfileSaveOutcome;
  removeSource: (sourceId: string) => ProfileSaveOutcome;
  updateManualOverrides: (patch: ManualOverridePatch) => ProfileSaveOutcome;
  clearManualField: (target: ManualOverrideFieldTarget) => ProfileSaveOutcome;
  clearAllManual: () => ProfileSaveOutcome;
  updateGrade: (grade: StudentGrade | undefined) => ProfileSaveOutcome;
  updateSourceWeights: (patch: Record<string, number>) => ProfileSaveOutcome;
  resetSourceWeights: () => ProfileSaveOutcome;
  saveMicroLabState: (
    ratings: Record<string, MicroLabRating>,
    contribution: ProfileSourceContribution | null,
  ) => ProfileSaveOutcome;
  resetProfile: () => ProfileSaveOutcome;
}

export function useStudentProfile(
  accountId: string,
  matchOptions?: StudentMatchInput["options"],
): UseStudentProfileResult {
  const envelope = useSyncExternalStore(
    defaultMatchingProfileStore.subscribe,
    defaultMatchingProfileStore.getSnapshot,
    defaultMatchingProfileStore.getServerSnapshot,
  );

  const record = useMemo(
    () => envelope.accounts[accountId] ?? createEmptyProfileRecord(accountId),
    [envelope, accountId],
  );

  const snapshot = useMemo(() => synthesizeStudentProfile(record), [record]);

  const matchOutput = useMemo(
    () =>
      runMatchEngine(
        matchOptions ? { ...snapshot.effectiveInput, options: matchOptions } : snapshot.effectiveInput,
        ALL_MENTOR_PROFILES,
      ),
    [snapshot.effectiveInput, matchOptions],
  );

  const saveSource = useCallback(
    (contribution: ProfileSourceContribution) =>
      defaultMatchingProfileStore.saveSource(accountId, contribution),
    [accountId],
  );

  const removeSource = useCallback(
    (sourceId: string) => defaultMatchingProfileStore.deleteSource(accountId, sourceId),
    [accountId],
  );

  const updateManualOverrides = useCallback(
    (patch: ManualOverridePatch) =>
      defaultMatchingProfileStore.patchManualOverrides(accountId, patch),
    [accountId],
  );

  const clearManualField = useCallback(
    (target: ManualOverrideFieldTarget) =>
      defaultMatchingProfileStore.resetManualField(accountId, target),
    [accountId],
  );

  const clearAllManual = useCallback(
    () => defaultMatchingProfileStore.resetAllManualOverrides(accountId),
    [accountId],
  );

  const updateGrade = useCallback(
    (grade: StudentGrade | undefined) => defaultMatchingProfileStore.saveGrade(accountId, grade),
    [accountId],
  );

  const updateSourceWeights = useCallback(
    (patch: Record<string, number>) =>
      defaultMatchingProfileStore.saveSourceWeights(accountId, patch),
    [accountId],
  );

  const resetSourceWeights = useCallback(
    () => defaultMatchingProfileStore.clearSourceWeights(accountId),
    [accountId],
  );

  const saveMicroLabState = useCallback(
    (ratings: Record<string, MicroLabRating>, contribution: ProfileSourceContribution | null) =>
      defaultMatchingProfileStore.saveMicroLabState(accountId, ratings, contribution),
    [accountId],
  );

  const resetProfile = useCallback(
    () => defaultMatchingProfileStore.clearAccount(accountId),
    [accountId],
  );

  return {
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
    saveMicroLabState,
    resetProfile,
  };
}
