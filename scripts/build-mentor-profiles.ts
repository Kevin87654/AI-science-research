/**
 * 导师画像离线脱敏建档脚本（对应《兴趣匹配模型与算法设计方案书》v1.1 §4.5）。
 *
 * 运行方式：
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/build-mentor-profiles.ts
 *
 * 输入：
 *   1. 必选：data/szu-teachers.json（公开目录基线，提供规范 ID 与公开字段）
 *   2. 可选：docs/深大计软导师信息_终极总表.xlsx（本地深度表，gitignored，存在时自动融合抽取 L2 证据）
 *
 * 输出：
 *   data/szu-mentor-profiles.json（严格脱敏的纯数学特征画像，严禁包含办公电话、房间号或未授权长段原文）
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { inflateRawSync } from "node:zlib";

import type { Catalog, Teacher } from "../src/contracts/catalog.ts";
import type {
  AcmTopCategory,
  EnrichedMentorDataset,
  EnrichedMentorProfile,
  MentorEligibility,
  MentorObjectiveSignals,
  PredigerCoord,
  ProfileConfidence,
  RecruitmentTier,
  ScheinAnchorKey,
  ScheinAnchorVector,
} from "../src/contracts/matching-model.ts";
import { MATCH_DIRECTIONS } from "../src/features/matching/interest-directions.ts";
import {
  DIRECTION_MODEL_BY_ID,
  SCHEIN_ANCHOR_KEYS,
} from "../src/features/matching/model-config.ts";

interface DeepTableRow {
  name: string;
  title: string;
  directions: string;
  email: string;
  visitInfo: string;
  homepage: string;
  education: string;
  works: string;
  recruitment: string;
}

const ASSISTANT_DIRECTION_KEYWORDS = new Set([
  "行政助理",
  "财务助理",
  "研究助理",
  "科研助理",
]);

const DEFAULT_RECRUITMENT_PLACEHOLDERS = [
  "暂未明确说明是否招收本科生",
  "官网未明确说明是否招收本科生",
  "未提及",
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * 零依赖轻量 ZIP 中央目录解析器（仅用于读取本地 .xlsx 内部 XML，支持 STORED 与 DEFLATE）。
 */
function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= Math.max(0, buffer.length - 65557); offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("无效的 XLSX/ZIP 文件：未找到 EOCD 记录");
  }

  const centralDirCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, Buffer>();

  let pos = centralDirOffset;
  for (let i = 0; i < centralDirCount; i += 1) {
    if (buffer.readUInt32LE(pos) !== 0x02014b50) {
      break;
    }
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localHeaderOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawData = buffer.subarray(dataStart, dataStart + compressedSize);

    if (method === 0) {
      entries.set(name, rawData);
    } else if (method === 8) {
      entries.set(name, inflateRawSync(rawData));
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)));
}

function extractTextTags(xmlChunk: string): string {
  const parts: string[] = [];
  const regex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  let match: RegExpExecArray | null = regex.exec(xmlChunk);
  while (match) {
    parts.push(decodeXmlEntities(match[1]));
    match = regex.exec(xmlChunk);
  }
  return parts.join("");
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const regex = /<si>([\s\S]*?)<\/si>/g;
  let match: RegExpExecArray | null = regex.exec(xml);
  while (match) {
    strings.push(extractTextTags(match[1]));
    match = regex.exec(xml);
  }
  return strings;
}

function parseDeepTableXlsx(xlsxPath: string): Map<string, DeepTableRow> {
  const rowsByName = new Map<string, DeepTableRow>();
  if (!existsSync(xlsxPath)) {
    return rowsByName;
  }

  const entries = readZipEntries(readFileSync(xlsxPath));
  const sharedStringsXml = entries.get("xl/sharedStrings.xml")?.toString("utf8") ?? "";
  const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml) : [];
  const sheetXml = entries.get("xl/worksheets/sheet1.xml")?.toString("utf8");
  if (!sheetXml) {
    return rowsByName;
  }

  const parsedRows: Array<Record<string, string>> = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null = rowRegex.exec(sheetXml);

  while (rowMatch) {
    const rowContent = rowMatch[1];
    const cellMap: Record<string, string> = {};
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cellMatch: RegExpExecArray | null = cellRegex.exec(rowContent);

    while (cellMatch) {
      const attrs = cellMatch[1];
      const body = cellMatch[2];
      const refMatch = /r="([A-Z]+)\d+"/.exec(attrs);
      if (refMatch) {
        const col = refMatch[1];
        const typeMatch = /t="([^"]+)"/.exec(attrs);
        const cellType = typeMatch ? typeMatch[1] : "";
        let value = "";
        if (cellType === "s") {
          const vMatch = /<v>(\d+)<\/v>/.exec(body);
          if (vMatch) {
            value = sharedStrings[Number(vMatch[1])] ?? "";
          }
        } else if (cellType === "inlineStr") {
          value = extractTextTags(body);
        } else {
          const vMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
          if (vMatch) {
            value = decodeXmlEntities(vMatch[1]);
          }
        }
        cellMap[col] = value.trim();
      }
      cellMatch = cellRegex.exec(rowContent);
    }

    if (Object.keys(cellMap).length > 0) {
      parsedRows.push(cellMap);
    }
    rowMatch = rowRegex.exec(sheetXml);
  }

  if (parsedRows.length <= 1) {
    return rowsByName;
  }

  const header = parsedRows[0];
  const colByHeader = new Map<string, string>();
  for (const [col, title] of Object.entries(header)) {
    colByHeader.set(title.trim(), col);
  }

  const getField = (row: Record<string, string>, label: string): string => {
    const col = colByHeader.get(label);
    return col ? (row[col] ?? "").trim() : "";
  };

  for (const row of parsedRows.slice(1)) {
    const name = getField(row, "姓名");
    if (!name) continue;
    rowsByName.set(name, {
      name,
      title: getField(row, "职称"),
      directions: getField(row, "研究方向"),
      email: getField(row, "邮箱"),
      visitInfo: getField(row, "接访信息"),
      homepage: getField(row, "个人主页"),
      education: getField(row, "教育背景"),
      works: getField(row, "代表作"),
      recruitment: getField(row, "招生要求"),
    });
  }

  return rowsByName;
}

function isMeaningfulText(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned || cleaned.length < 6) return false;
  if (
    cleaned.startsWith("页面未提供") ||
    cleaned.startsWith("页面仅列姓名") ||
    cleaned.startsWith("未提及")
  ) {
    return false;
  }
  return !DEFAULT_RECRUITMENT_PLACEHOLDERS.some((placeholder) => cleaned === placeholder);
}

function mapRawDirectionsToIds(rawDirections: readonly string[]): string[] {
  const matched: string[] = [];
  for (const direction of MATCH_DIRECTIONS) {
    const tagSet = new Set(direction.tags);
    if (rawDirections.some((tag) => tagSet.has(tag))) {
      matched.push(direction.id);
    }
  }
  return matched;
}

function resolveEligibility(
  teacher: Teacher,
  directionIds: readonly string[],
): { eligibility: MentorEligibility; eligibilityNote?: string } {
  const isAssistantTitle = teacher.title === "研究/辅助管理";
  const allAssistantDirections =
    teacher.directions.length > 0 &&
    teacher.directions.every((item) => ASSISTANT_DIRECTION_KEYWORDS.has(item));

  if (isAssistantTitle || allAssistantDirections || directionIds.length === 0) {
    return {
      eligibility: "excluded",
      eligibilityNote: "非本科毕设指导教师岗位（研究/辅助管理或无教学科研方向），已由资格网关剔除。",
    };
  }

  if (teacher.title === "博士后") {
    return {
      eligibility: "confirm_required",
      eligibilityNote: "博士后：建议确认是否具备独立本科毕设指导资格，或由所在课题组教授联合指导。",
    };
  }

  return { eligibility: "eligible" };
}

function resolveRecruitmentTier(teacher: Teacher, deepRow?: DeepTableRow): RecruitmentTier {
  const status = teacher.recruitment.status.trim();
  const combinedRecruit = `${teacher.recruitment.note} ${deepRow?.recruitment ?? ""}`;

  if (status === "页面欢迎本科生") {
    return "undergrad_welcome";
  }

  const explicitlyWelcomesUndergrad =
    /(欢迎|招收|招募)[^。；\n]{0,20}(本科生|本科实习生|本校本科|大二|大三)/.test(combinedRecruit) &&
    !/未提及|暂未明确说明|官网未明确说明/.test(combinedRecruit.slice(0, 24));

  if (explicitlyWelcomesUndergrad) {
    return "undergrad_welcome";
  }

  const mentionsUndergrad =
    /(本科生|本科实习生|竞赛|未限定学历|实习生)/.test(combinedRecruit) &&
    !/暂未明确说明是否招收本科生|官网未明确说明是否招收本科生/.test(combinedRecruit);

  if (mentionsUndergrad) {
    return "undergrad_mentioned";
  }

  if (status === "已确认" || /^(有|常年|长期|每年|欢迎|招收)/.test(deepRow?.recruitment ?? "")) {
    return "grad_only_confirmed";
  }

  return "unspecified";
}

function extractObjectiveSignals(teacher: Teacher, deepRow?: DeepTableRow): MentorObjectiveSignals {
  const recruitText = `${teacher.recruitment.note} ${deepRow?.recruitment ?? ""}`;

  const earlyUndergradWelcome =
    /(大二|大三|二年级|三年级|低年级本科|提前开展科研|提前进组)/.test(recruitText);

  const competitionFriendly =
    /(竞赛|大创|挑战杯|创新创业|学科竞赛|ACM[-\s]?ICPC|ICPC|CCPC|蓝桥杯|Kaggle|数学建模)/i.test(
      `${recruitText} ${deepRow?.works ?? ""}`,
    );

  const highIntensityWarning =
    /(每天\s*[≥>=]\s*1[02]|每周\s*6\s*天|高强度投入|持续\s*12-18\s*个月|全职投入|至少\s*12\s*小时)/.test(
      recruitText,
    );

  return {
    earlyUndergradWelcome,
    competitionFriendly,
    highIntensityWarning,
  };
}

function computeBaseAccessibility(
  teacher: Teacher,
  deepRow: DeepTableRow | undefined,
  tier: RecruitmentTier,
  eligibility: MentorEligibility,
): number {
  const baseByTier: Record<RecruitmentTier, number> = {
    undergrad_welcome: 0.85,
    undergrad_mentioned: 0.7,
    grad_only_confirmed: 0.5,
    unspecified: 0.35,
  };

  let score = baseByTier[tier];

  if (teacher.publicEmail || deepRow?.email) {
    score += 0.05;
  }

  const hasUnitOrVisit =
    (teacher.researchUnit &&
      teacher.researchUnit !== "其他/未分类" &&
      teacher.researchUnit !== "其它") ||
    Boolean(deepRow?.visitInfo);
  if (hasUnitOrVisit) {
    score += 0.05;
  }

  const hasSpecificRecruitNote =
    isMeaningfulText(deepRow?.recruitment ?? "") ||
    !DEFAULT_RECRUITMENT_PLACEHOLDERS.some((p) => teacher.recruitment.note.includes(p));
  if (hasSpecificRecruitNote) {
    score += 0.05;
  }

  if (eligibility === "confirm_required") {
    score -= 0.15;
  }

  return round(clamp(score, 0, 1), 4);
}

function buildPriorProfile(directionIds: readonly string[]): {
  prediger: PredigerCoord;
  anchors: ScheinAnchorVector;
  acmCategories: AcmTopCategory[];
} {
  const specs = directionIds
    .map((id) => DIRECTION_MODEL_BY_ID.get(id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  if (specs.length === 0) {
    return {
      prediger: { x: 0, y: 0 },
      anchors: { TF: 0.5, CH: 0.5, EC: 0.5, SE: 0.5, SV: 0.5, AU: 0.5, LS: 0.5, GM: 0.5 },
      acmCategories: [],
    };
  }

  const prediger: PredigerCoord = {
    x: specs.reduce((sum, spec) => sum + spec.prediger.x, 0) / specs.length,
    y: specs.reduce((sum, spec) => sum + spec.prediger.y, 0) / specs.length,
  };

  const anchors = Object.fromEntries(
    SCHEIN_ANCHOR_KEYS.map((key) => [
      key,
      specs.reduce((sum, spec) => sum + spec.anchors[key], 0) / specs.length,
    ]),
  ) as ScheinAnchorVector;

  const acmCategories = [...new Set(specs.map((spec) => spec.acmL1))];
  return { prediger, anchors, acmCategories };
}

function countMatches(text: string, regex: RegExp): number {
  const matches = text.match(regex);
  return matches ? matches.length : 0;
}

function applyEvidenceAdjustment(
  teacher: Teacher,
  deepRow: DeepTableRow | undefined,
  priorPrediger: PredigerCoord,
  priorAnchors: ScheinAnchorVector,
  signals: MentorObjectiveSignals,
  tier: RecruitmentTier,
): {
  prediger: PredigerCoord;
  anchors: ScheinAnchorVector;
  confidence: ProfileConfidence;
  evidenceTags: string[];
} {
  const hasEdu = isMeaningfulText(deepRow?.education ?? "");
  const hasWorks = isMeaningfulText(deepRow?.works ?? "");
  const hasRecruit = isMeaningfulText(deepRow?.recruitment ?? "");
  const deepCount = Number(hasEdu) + Number(hasWorks) + Number(hasRecruit);
  const confidence: ProfileConfidence =
    deepCount >= 2 ? "L2_public_evidence" : "L1_direction_prior";
  const maxDelta = confidence === "L2_public_evidence" ? 0.4 : 0.25;

  const fullText = [
    teacher.researchUnit,
    teacher.title ?? "",
    teacher.directions.join(" "),
    teacher.summary,
    teacher.recruitment.note,
    deepRow?.education ?? "",
    deepRow?.works ?? "",
    deepRow?.recruitment ?? "",
  ].join(" ");

  let dx = 0;
  let dy = 0;
  const da: Record<ScheinAnchorKey, number> = {
    TF: 0,
    CH: 0,
    EC: 0,
    SE: 0,
    SV: 0,
    AU: 0,
    LS: 0,
    GM: 0,
  };
  const evidenceTags = new Set<string>();

  // 1. 顶会顶刊 / 国家基金 / 理论学术深度信号
  const topVenueHits = countMatches(
    fullText,
    /(CCF[\s-]*A|Nature|Science|SIGGRAPH|NeurIPS|ICML|ICLR|CVPR|ICCV|ECCV|ACL|EMNLP|AAAI|IJCAI|SIGMOD|VLDB|SOSP|OSDI|SIGCOMM|CCS|IEEE\s*S&P|TPAMI|TOG|TVCG|TON|TIFS|TDSC|杰青|优青|院士|讲席教授|特聘教授|国家级高层次|973|863|国家自然科学基金重点|重点研发计划|理论分析|紧框架|形式化|博弈论)/gi,
  );
  if (topVenueHits > 0) {
    const strength = Math.min(1, topVenueHits / 5);
    dy += 0.08 + 0.18 * strength;
    da.CH += 0.06 + 0.12 * strength;
    da.TF += 0.04 + 0.06 * strength;
    da.SE -= 0.06 + 0.1 * strength;
    da.LS -= 0.04 + 0.06 * strength;
    evidenceTags.add("顶会顶刊/基金科研导向");
  }

  // 2. 工程实战 / 产学研横向 / 专利系统落地信号
  const engineeringHits = countMatches(
    fullText,
    /(工程实践|工程经验|产学研|横向项目|横向课题|企业合作|华为|腾讯|阿里|百度|字节|中兴|专利|成果转化|系统研发|应用落地|产业化|工程实验室|软件开发|中间件|平台研发|编程基础|编程经验|Python|PyTorch|C\+\+|开源代码|GitHub)/gi,
  );
  if (engineeringHits > 0) {
    const strength = Math.min(1, engineeringHits / 4);
    dy -= 0.08 + 0.16 * strength;
    da.TF += 0.04 + 0.06 * strength;
    da.EC += 0.04 + 0.08 * strength;
    da.SE += 0.08 + 0.12 * strength;
    da.CH -= 0.03 * (topVenueHits === 0 ? 1 : 0);
    evidenceTags.add("工程实战/产学研导向");
  }

  // 3. 人机交互 / 社会民生 / 交叉应用赋能信号
  const socialAppHits = countMatches(
    fullText,
    /(医疗|医学|临床|医院|肿瘤|健康|生物信息|脑机|无障碍|教育|智慧城市|智慧海关|交通|金融|情感计算|人机交互|可视计算|可视化|隐私保护|内容安全|推荐|社交媒体|广告)/gi,
  );
  if (socialAppHits > 0) {
    const strength = Math.min(1, socialAppHits / 4);
    dx += 0.08 + 0.16 * strength;
    da.SV += 0.08 + 0.16 * strength;
    da.EC += 0.03 + 0.06 * strength;
    evidenceTags.add("交叉应用/社会赋能");
  }

  // 4. 底层硬件 / 芯片 / 机器人 / 算力设备依赖信号
  const hardwareHits = countMatches(
    fullText,
    /(芯片|体系结构|处理器|存储管理|嵌入式|FPGA|机器人|机械臂|具身|无人车|车联网|物联网|传感器|可穿戴|高性能计算|并行计算|无线通信|5G|边缘计算|电子设计自动化)/gi,
  );
  if (hardwareHits > 0) {
    const strength = Math.min(1, hardwareHits / 4);
    dx -= 0.08 + 0.14 * strength;
    da.TF += 0.04 + 0.06 * strength;
    da.LS -= 0.06 + 0.08 * strength;
    da.SV -= 0.04;
    evidenceTags.add("底层系统/硬件紧密");
  }

  // 5. 大型架构 / 服务计算 / 多智能体协同治理信号
  const archHits = countMatches(
    fullText,
    /(服务计算|软件工程|数据治理|数据质量|大型|多智能体|分布式|云计算|区块链|复杂网络|协同)/gi,
  );
  if (archHits > 0) {
    const strength = Math.min(1, archHits / 4);
    da.GM += 0.08 + 0.14 * strength;
    da.SE += 0.04;
    evidenceTags.add("系统架构/统筹建模");
  }

  // 6. 创新造物 / 生成式 AI / 多媒体原型信号
  const creativeHits = countMatches(
    fullText,
    /(AIGC|视频生成|图像生成|内容生成|多模态|大模型|智能体|三维重建|图形学|多媒体|数字媒体)/gi,
  );
  if (creativeHits > 0) {
    const strength = Math.min(1, creativeHits / 4);
    dy += 0.05 + 0.08 * strength;
    da.EC += 0.06 + 0.1 * strength;
    da.AU += 0.04 + 0.06 * strength;
    evidenceTags.add("生成式/原型创作");
  }

  // 7. 公开招募客观信号（完全基于原文，零主观猜测）
  if (tier === "undergrad_welcome") {
    da.SE += 0.05;
    da.LS += 0.04;
    evidenceTags.add("官网欢迎本科生");
  }

  if (signals.earlyUndergradWelcome) {
    da.AU += 0.07;
    da.SE += 0.04;
    evidenceTags.add("欢迎大三提前进组");
  }

  if (signals.competitionFriendly) {
    da.EC += 0.08;
    da.AU += 0.06;
    da.TF += 0.04;
    evidenceTags.add("支持本科生竞赛");
  }

  if (signals.highIntensityWarning) {
    da.CH += 0.14;
    da.LS -= 0.32;
    da.SE -= 0.12;
    evidenceTags.add("官网明示高强度投入");
  }

  if (/(推免|读博|博士生导师|科研佐证|研究计划)/.test(`${teacher.recruitment.note} ${deepRow?.recruitment ?? ""}`)) {
    da.CH += 0.06;
    dy += 0.05;
    evidenceTags.add("科研深造导向");
  }

  if (/(对科研感兴趣|感兴趣的同学|欢迎交流|踏实努力|未限定学历)/.test(`${teacher.recruitment.note} ${deepRow?.recruitment ?? ""}`)) {
    da.AU += 0.05;
    da.LS += 0.06;
  }

  // 应用严格有界微调（|Δ| <= maxDelta）
  const prediger: PredigerCoord = {
    x: round(clamp(priorPrediger.x + clamp(dx, -maxDelta, maxDelta), -1, 1), 4),
    y: round(clamp(priorPrediger.y + clamp(dy, -maxDelta, maxDelta), -1, 1), 4),
  };

  const anchors = Object.fromEntries(
    SCHEIN_ANCHOR_KEYS.map((key) => [
      key,
      round(clamp(priorAnchors[key] + clamp(da[key], -maxDelta, maxDelta), 0.05, 0.98), 4),
    ]),
  ) as ScheinAnchorVector;

  if (evidenceTags.size === 0) {
    evidenceTags.add("基于标准研究方向先验建档");
  }

  return {
    prediger,
    anchors,
    confidence,
    evidenceTags: [...evidenceTags].slice(0, 5),
  };
}

function main() {
  const rootDir = resolve(process.cwd());
  const catalogPath = resolve(rootDir, "data/szu-teachers.json");
  const deepXlsxPath = resolve(rootDir, "docs/深大计软导师信息_终极总表.xlsx");
  const outputPath = resolve(rootDir, "data/szu-mentor-profiles.json");

  const catalog = JSON.parse(readFileSync(catalogPath, "utf8")) as Catalog;
  const deepRows = parseDeepTableXlsx(deepXlsxPath);

  const profiles: EnrichedMentorProfile[] = [];
  let eligibleCount = 0;
  let confirmRequiredCount = 0;
  let excludedCount = 0;
  let l2Count = 0;
  let l1Count = 0;

  for (const teacher of catalog.teachers) {
    const deepRow = deepRows.get(teacher.name);
    const directionIds = mapRawDirectionsToIds(teacher.directions);
    const { eligibility, eligibilityNote } = resolveEligibility(teacher, directionIds);

    if (eligibility === "eligible") eligibleCount += 1;
    else if (eligibility === "confirm_required") confirmRequiredCount += 1;
    else excludedCount += 1;

    const prior = buildPriorProfile(directionIds);
    const recruitmentTier = resolveRecruitmentTier(teacher, deepRow);
    const objectiveSignals = extractObjectiveSignals(teacher, deepRow);
    const baseAccessibilityScore = computeBaseAccessibility(
      teacher,
      deepRow,
      recruitmentTier,
      eligibility,
    );

    const adjusted =
      eligibility === "excluded"
        ? {
            prediger: prior.prediger,
            anchors: prior.anchors,
            confidence: "L1_direction_prior" as ProfileConfidence,
            evidenceTags: ["非指导教师岗位（已过滤）"],
          }
        : applyEvidenceAdjustment(
            teacher,
            deepRow,
            prior.prediger,
            prior.anchors,
            objectiveSignals,
            recruitmentTier,
          );

    if (eligibility !== "excluded") {
      if (adjusted.confidence === "L2_public_evidence") l2Count += 1;
      else l1Count += 1;
    }

    profiles.push({
      mentorId: teacher.id,
      name: teacher.name,
      title: teacher.title,
      eligibility,
      ...(eligibilityNote ? { eligibilityNote } : {}),
      directionIds,
      acmCategories: prior.acmCategories,
      rawDirections: [...teacher.directions],
      prediger: adjusted.prediger,
      anchors: adjusted.anchors,
      baseAccessibilityScore,
      recruitmentTier,
      objectiveSignals,
      profileConfidence: adjusted.confidence,
      evidenceTags: adjusted.evidenceTags,
    });
  }

  const dataset: EnrichedMentorDataset = {
    schemaVersion: "1.1.0",
    generatedAt: new Date().toISOString().slice(0, 10),
    sourceSummary:
      deepRows.size > 0
        ? "由公开目录与本地深度总表离线脱敏融合生成（仅保留数学特征与客观标签，不含办公电话或未授权原文）"
        : "由公开目录离线脱敏生成（仅保留数学特征与客观标签）",
    stats: {
      totalRecords: profiles.length,
      eligibleCount,
      confirmRequiredCount,
      excludedCount,
      l2ConfidenceCount: l2Count,
      l1ConfidenceCount: l1Count,
    },
    profiles,
  };

  writeFileSync(outputPath, `${JSON.stringify(dataset, null, 2)}\n`, "utf8");
  console.log("Generated:", outputPath);
  console.log("Deep table rows matched:", deepRows.size);
  console.log("Stats:", dataset.stats);
}

main();
