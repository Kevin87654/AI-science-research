/**
 * 「匹配我的导师」用的轻量导师档案。
 *
 * 为什么不直接用 `@/contracts` 的 `Teacher`：
 * `Teacher` 是教师资料目录那套契约（要求 `summary`、`representativeWorks`、
 * `source.checkedAt` 等逐条核验字段）。163 人总表只提供姓名 / 职称 / 研究方向 /
 * 邮箱 / 主页 / 接访信息 / 招生说明，硬套 `Teacher` 会逼着我们编造没核验过的字段。
 *
 * 所以这里单独定一份**只包含总表真实有**的字段：
 * - 本地有 `data/szu-mentors.local.json`（gitignore）时用它，152 位有研究方向的导师；
 * - 没有时退回教师资料目录的 10 人公开样本，字段少一些，页面照常能看。
 */
export interface MentorProfile {
  id: string;
  name: string;
  title: string | null;
  /** 与兴趣方向的 `tags` 做精确比对。 */
  directions: readonly string[];
  email: string | null;
  homepage: string | null;
  /** 接访时间 / 地点 / 电话等，总表里合并成一段。 */
  visit: string | null;
  /** 招生说明（总表原文摘要，可能被截断）。 */
  recruitment: string;
  /** 只有 10 人公开样本带简介。 */
  summary?: string;
}
