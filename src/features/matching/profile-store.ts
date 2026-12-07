/**
 * 用户个人兴趣画像的持久化 Store（⚠️ Demo 期保存在当前浏览器 `localStorage`）。
 *
 * 设计与 `src/features/graduation/student-nodes.ts` 保持完全一致的四条纪律：
 * 1. **按 `accountId` 严格分区隔离**：不同学生账号的数据互不可见、互不覆盖；
 * 2. **读盘必做结构校验**：损坏 JSON 或旧版本结构自动丢弃，绝不把脏数据喂进匹配引擎；
 * 3. **隐私模式无声降级**：`localStorage` 不可用时返回 `{ ok: false, message }`，不抛异常；
 * 4. **未来无缝升级落库**：将来接入后端 `student_matching_profiles` 表时，只需替换本文件的读写实现，
 *    上层 `useStudentProfile()`、所有小游戏与匹配引擎一行无需改动。
 */
import type { IsoDateTime } from "../../contracts/common.ts";
import type {
  ManualProfileOverrides,
  MicroLabRating,
  ProfileSourceContribution,
  StudentGrade,
  StudentProfileRecord,
} from "../../contracts/matching-model.ts";
import { SCHEIN_ANCHOR_KEYS } from "./model-config.ts";
import {
  PROFILE_SCHEMA_VERSION,
  clearAllManualOverrides,
  clearManualOverrideField,
  createEmptyProfileRecord,
  removeSourceContribution,
  resetSourceWeights,
  setManualOverrides,
  setMicroLabState,
  setSourceWeights,
  setStudentGrade,
  upsertSourceContribution,
  type ManualOverrideFieldTarget,
  type ManualOverridePatch,
} from "./profile-aggregator.ts";

export const MATCHING_PROFILE_STORAGE_KEY = "research-assistant:matching-profile:v1";

export interface ProfileStoreEnvelope {
  schemaVersion: string;
  /** accountId → 该学生的完整多源兴趣画像档案 */
  accounts: Record<string, StudentProfileRecord>;
}

export type ProfileSaveOutcome = { ok: true } | { ok: false; message: string };

/** 抽象最小 Storage 接口，便于 Node.js 单元测试注入内存实现 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

type Listener = () => void;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSourceContribution(value: unknown): value is ProfileSourceContribution {
  if (!isRecord(value)) return false;
  if (typeof value.sourceId !== "string" || value.sourceId.trim().length === 0) return false;
  if (typeof value.label !== "string") return false;
  if (typeof value.updatedAt !== "string") return false;
  return true;
}

function isManualOverrides(value: unknown): value is ManualProfileOverrides {
  if (!isRecord(value)) return false;
  if (typeof value.updatedAt !== "string") return false;
  if (value.prediger !== undefined && !isRecord(value.prediger)) return false;
  if (value.anchors !== undefined) {
    if (!isRecord(value.anchors)) return false;
    for (const [k, v] of Object.entries(value.anchors)) {
      if (!SCHEIN_ANCHOR_KEYS.includes(k as (typeof SCHEIN_ANCHOR_KEYS)[number])) return false;
      if (typeof v !== "number" || !Number.isFinite(v)) return false;
    }
  }
  return true;
}

function isMicroLabRating(value: unknown): value is MicroLabRating {
  if (!isRecord(value)) return false;
  if (typeof value.stationId !== "string" || value.stationId.trim().length === 0) return false;
  if (typeof value.directionId !== "string" || value.directionId.trim().length === 0) return false;
  if (typeof value.score !== "number" || !Number.isFinite(value.score)) return false;
  if (typeof value.unfamiliarButCurious !== "boolean") return false;
  if (typeof value.ratedAt !== "string") return false;
  return true;
}

function isStudentProfileRecord(value: unknown): value is StudentProfileRecord {
  if (!isRecord(value)) return false;
  if (value.schemaVersion !== PROFILE_SCHEMA_VERSION) return false;
  if (typeof value.accountId !== "string" || value.accountId.trim().length === 0) return false;
  if (typeof value.updatedAt !== "string") return false;
  if (
    value.studentGrade !== undefined &&
    value.studentGrade !== "junior" &&
    value.studentGrade !== "senior"
  ) {
    return false;
  }
  if (!isRecord(value.sources)) return false;
  for (const item of Object.values(value.sources)) {
    if (!isSourceContribution(item)) return false;
  }
  if (value.sourceWeights !== undefined) {
    if (!isRecord(value.sourceWeights)) return false;
    for (const w of Object.values(value.sourceWeights)) {
      if (typeof w !== "number" || !Number.isFinite(w) || w < 0) return false;
    }
  }
  if (value.microLabRatings !== undefined) {
    if (!isRecord(value.microLabRatings)) return false;
    for (const r of Object.values(value.microLabRatings)) {
      if (!isMicroLabRating(r)) return false;
    }
  }
  if (value.manualOverrides !== null && !isManualOverrides(value.manualOverrides)) {
    return false;
  }
  return true;
}

function isProfileEnvelope(value: unknown): value is ProfileStoreEnvelope {
  if (!isRecord(value)) return false;
  if (value.schemaVersion !== PROFILE_SCHEMA_VERSION) return false;
  if (!isRecord(value.accounts)) return false;
  return Object.values(value.accounts).every(isStudentProfileRecord);
}

function browserStorage(): KeyValueStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function createMatchingProfileStore(
  getStorage: () => KeyValueStorage | null = browserStorage,
  storageKey: string = MATCHING_PROFILE_STORAGE_KEY,
) {
  const listeners = new Set<Listener>();
  // ⚠️ 缓存哨兵必须为 `undefined`（未缓存），避免清空存储后 `null === null` 返回陈旧快照。
  let cachedRaw: string | null | undefined;
  let cachedEnvelope: ProfileStoreEnvelope = {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    accounts: {},
  };

  function readRaw(): string | null {
    const store = getStorage();
    if (!store) return null;
    try {
      return store.getItem(storageKey);
    } catch {
      return null;
    }
  }

  function getSnapshot(): ProfileStoreEnvelope {
    const raw = readRaw();
    if (cachedRaw !== undefined && raw === cachedRaw) return cachedEnvelope;

    cachedRaw = raw;
    let accounts: Record<string, StudentProfileRecord> = {};
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isProfileEnvelope(parsed)) {
          accounts = parsed.accounts;
        }
      } catch {
        accounts = {};
      }
    }

    cachedEnvelope = { schemaVersion: PROFILE_SCHEMA_VERSION, accounts };
    return cachedEnvelope;
  }

  const serverEnvelope: ProfileStoreEnvelope = {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    accounts: {},
  };

  function getServerSnapshot(): ProfileStoreEnvelope {
    return serverEnvelope;
  }

  function emitChange(): void {
    cachedRaw = undefined;
    for (const listener of listeners) listener();
  }

  function subscribe(listener: Listener): () => void {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) {
        cachedRaw = undefined;
        listener();
      }
    };
    if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
  }

  function writeAccounts(accounts: Record<string, StudentProfileRecord>): ProfileSaveOutcome {
    const store = getStorage();
    if (!store) {
      return { ok: false, message: "当前浏览器不允许保存本地数据，刷新后画像将丢失。" };
    }
    try {
      const payload: ProfileStoreEnvelope = {
        schemaVersion: PROFILE_SCHEMA_VERSION,
        accounts,
      };
      store.setItem(storageKey, JSON.stringify(payload));
      emitChange();
      return { ok: true };
    } catch {
      return { ok: false, message: "保存本地画像失败（可能超出配额或处于隐私模式）。" };
    }
  }

  function readRecord(accountId: string): StudentProfileRecord {
    const existing = getSnapshot().accounts[accountId];
    return existing ?? createEmptyProfileRecord(accountId);
  }

  function mutateAccount(
    accountId: string,
    updater: (current: StudentProfileRecord) => StudentProfileRecord,
  ): ProfileSaveOutcome {
    const trimmedId = accountId.trim();
    if (!trimmedId) {
      return { ok: false, message: "缺少学生账号标识，无法保存画像。" };
    }
    const envelope = getSnapshot();
    const current = envelope.accounts[trimmedId] ?? createEmptyProfileRecord(trimmedId);
    const updated = updater(current);
    return writeAccounts({
      ...envelope.accounts,
      [trimmedId]: updated,
    });
  }

  function saveSource(
    accountId: string,
    contribution: ProfileSourceContribution,
  ): ProfileSaveOutcome {
    return mutateAccount(accountId, (current) => upsertSourceContribution(current, contribution));
  }

  function deleteSource(
    accountId: string,
    sourceId: string,
    now?: IsoDateTime,
  ): ProfileSaveOutcome {
    return mutateAccount(accountId, (current) => removeSourceContribution(current, sourceId, now));
  }

  function patchManualOverrides(
    accountId: string,
    patch: ManualOverridePatch,
    now?: IsoDateTime,
  ): ProfileSaveOutcome {
    return mutateAccount(accountId, (current) => setManualOverrides(current, patch, now));
  }

  function resetManualField(
    accountId: string,
    target: ManualOverrideFieldTarget,
    now?: IsoDateTime,
  ): ProfileSaveOutcome {
    return mutateAccount(accountId, (current) => clearManualOverrideField(current, target, now));
  }

  function resetAllManualOverrides(accountId: string, now?: IsoDateTime): ProfileSaveOutcome {
    return mutateAccount(accountId, (current) => clearAllManualOverrides(current, now));
  }

  function saveGrade(
    accountId: string,
    grade: StudentGrade | undefined,
    now?: IsoDateTime,
  ): ProfileSaveOutcome {
    return mutateAccount(accountId, (current) => setStudentGrade(current, grade, now));
  }

  function saveSourceWeights(
    accountId: string,
    patch: Record<string, number>,
    now?: IsoDateTime,
  ): ProfileSaveOutcome {
    return mutateAccount(accountId, (current) => setSourceWeights(current, patch, now));
  }

  function clearSourceWeights(accountId: string, now?: IsoDateTime): ProfileSaveOutcome {
    return mutateAccount(accountId, (current) => resetSourceWeights(current, now));
  }

  function saveMicroLabState(
    accountId: string,
    ratings: Record<string, MicroLabRating>,
    contribution: ProfileSourceContribution | null,
    now?: IsoDateTime,
  ): ProfileSaveOutcome {
    return mutateAccount(accountId, (current) =>
      setMicroLabState(current, ratings, contribution, now),
    );
  }

  function clearAccount(accountId: string): ProfileSaveOutcome {
    const trimmedId = accountId.trim();
    if (!trimmedId) return { ok: false, message: "缺少学生账号标识。" };
    const envelope = getSnapshot();
    if (!(trimmedId in envelope.accounts)) return { ok: true };
    const nextAccounts = { ...envelope.accounts };
    delete nextAccounts[trimmedId];
    return writeAccounts(nextAccounts);
  }

  return {
    getSnapshot,
    getServerSnapshot,
    subscribe,
    readRecord,
    saveSource,
    deleteSource,
    patchManualOverrides,
    resetManualField,
    resetAllManualOverrides,
    saveGrade,
    saveSourceWeights,
    clearSourceWeights,
    saveMicroLabState,
    clearAccount,
  };
}

/** 浏览器端默认全局单例 Store */
export const defaultMatchingProfileStore = createMatchingProfileStore();
