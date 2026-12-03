import "server-only";

/**
 * 可信资料集的加载与校验（C 模块，服务端）。
 *
 * 数据来自 `data/*.json`（产品资产，会被人工编辑），类型来自 `@/contracts`。
 * JSON 导入在类型层面只是"长得像"，因此**必须过一遍 `validateDataset` 才允许当契约用** ——
 * 这正是那个函数存在的理由：把编译期管不到的运行时数据挡在业务之前。
 *
 * 为什么是**懒加载 + 抛错**而不是模块顶层直接 throw：
 * 顶层 throw 会让**整站**在启动时挂掉，包括和我们无关的路由。改成首次取用时校验，
 * 报错只出现在真正用到 C 资料的地方，并且能把"哪几条数据不合格"一次性带出来。
 *
 * ## 本地导师总表（2026-12 新增）
 *
 * 《深大计软导师信息_终极总表》163 人的派生数据放在 `data/szu-mentors.local.json`，
 * **按辅导员要求不入库（见 .gitignore）**。这里在服务端读它，读不到就退回教师资料目录的
 * 10 人公开样本 —— 所以本地演示能看到 152 位有研究方向的导师，Vercel 上仍是公开样本，
 * 不会因为缺文件挂站。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { Catalog, Knowledge } from "@/contracts";
import type { MentorProfile } from "@/features/matching/mentor-types";
import { deepFreeze } from "@/features/resources/deep-freeze";
import { validateDataset } from "@/features/resources/validate-dataset";

import catalogJson from "../../../data/szu-teachers.json";
import knowledgeJson from "../../../data/research-faq.json";

export interface TrustedDataset {
  readonly catalog: Catalog;
  readonly knowledge: Knowledge;
  /** 「匹配我的导师」用的导师档案：优先本地总表，缺文件时退回 10 人公开样本。 */
  readonly mentors: readonly MentorProfile[];
}

let cached: TrustedDataset | null = null;

const MENTOR_FILE = "szu-mentors.local.json";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** 只做结构校验：字段类型不对就丢掉这条，不影响整份数据。 */
function isMentorProfile(value: unknown): value is MentorProfile {
  if (!isRecord(value)) return false;
  if (typeof value.name !== "string" || value.name.trim().length === 0) return false;
  if (!isStringArray(value.directions) || value.directions.length === 0) return false;
  if (typeof value.recruitment !== "string") return false;
  for (const field of ["id", "title", "email", "homepage", "visit"] as const) {
    const fieldValue = value[field];
    if (fieldValue !== null && typeof fieldValue !== "string") return false;
  }
  return true;
}

/** 把 10 人公开样本折成同一种轻量档案，保证没有本地总表时页面也能看。 */
function mentorsFromCatalog(catalog: Catalog): MentorProfile[] {
  return catalog.teachers.map((teacher) => ({
    id: teacher.id,
    name: teacher.name,
    title: teacher.title,
    directions: teacher.directions,
    email: teacher.publicEmail,
    homepage: teacher.source.url,
    visit: null,
    recruitment: teacher.recruitment.note || teacher.recruitment.status,
    summary: teacher.summary,
  }));
}

/**
 * 读本地总表派生数据。文件不存在（CI / Vercel）或格式不对时退回公开样本，
 * 不抛错 —— 匹配页是演示链路，不该因为本地数据缺失整站挂掉。
 */
function loadMentors(catalog: Catalog): readonly MentorProfile[] {
  const file = join(process.cwd(), "data", MENTOR_FILE);
  if (existsSync(file)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (isRecord(parsed) && Array.isArray(parsed.mentors)) {
        const mentors = parsed.mentors.filter(isMentorProfile);
        if (mentors.length > 0) return deepFreeze(mentors);
      }
    } catch {
      /* 读坏/解析失败都退回公开样本，页面照常可用 */
    }
  }
  return deepFreeze(mentorsFromCatalog(catalog));
}

/** 取可信资料集。首次调用时校验并冻结；校验不过就抛，带着全部问题一起抛。 */
export function loadDataset(): TrustedDataset {
  if (cached) return cached;

  const errors = validateDataset(catalogJson, knowledgeJson);
  if (errors.length > 0) {
    throw new Error(`可信资料集校验未通过（${errors.length} 项）：${errors.join("；")}`);
  }

  const catalog = catalogJson as unknown as Catalog;
  cached = deepFreeze({
    catalog,
    knowledge: knowledgeJson as unknown as Knowledge,
    mentors: loadMentors(catalog),
  });
  return cached;
}

/** 只校验、不缓存，供自检接口与测试使用。 */
export function inspectDataset(): { ok: boolean; errors: string[] } {
  const errors = validateDataset(catalogJson, knowledgeJson);
  return { ok: errors.length === 0, errors };
}
