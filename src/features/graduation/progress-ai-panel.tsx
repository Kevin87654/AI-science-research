"use client";

/**
 * 学生进度页的 AI 助手（2026-11-12 新增）。
 *
 * 两个动作，分别对应两个接口：
 *   1. 对照学院时间轴提醒我 → `/api/graduation/reminder`；
 *   2. 汇总成果 → `/api/graduation/summary`，在时间轴内查看正文。
 *
 * 所有 AI 结果都带 `source`：模型失败时服务端会回落规则版本，页面照常显示，
 * 只把角标从「AI 生成」换成「基础提醒 / 基础汇总」—— 不假装 AI 一定成功。
 */
import { useState } from "react";

import type { GraduationReminder, GraduationSummary, StudentNode } from "@/contracts";
import { postJson } from "@/features/shared/api-client";

type Busy = "reminder" | "summary" | null;

export function ProgressAiPanel({
  nodes,
  today,
}: {
  nodes: readonly StudentNode[];
  today: string;
}) {
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [reminder, setReminder] = useState<GraduationReminder | null>(null);
  const [summary, setSummary] = useState<GraduationSummary | null>(null);
  async function handleReminder() {
    setBusy("reminder");
    setError(null);
    const result = await postJson<GraduationReminder>("/api/graduation/reminder", {
      today,
      nodes,
    });
    setBusy(null);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setReminder(result.data);
  }

  async function handleSummary() {
    if (nodes.length === 0) {
      setError("先记录一条进度，再汇总给导师。");
      return;
    }

    setBusy("summary");
    setError(null);
    const result = await postJson<GraduationSummary>("/api/graduation/summary", {
      today,
      nodes,
    });
    setBusy(null);
    if (!result.ok) {
      setError(result.message);
      return;
    }

    setSummary(result.data);
  }

  const disabled = busy !== null;

  return (
    <section className="ai-panel" aria-labelledby="ai-panel-title">
      <div className="ai-panel-head">
        <div>
          <p className="eyebrow">AI · 进度助手</p>
          <h3 className="ai-panel-title" id="ai-panel-title">
            对照学院时间轴，看看下一步
          </h3>
          <p className="ai-panel-note">
            基于你记录的节点和学院 2027 届工作安排生成。AI 建议仅供参考，节点日期以学院通知为准。
          </p>
        </div>
        <span className="ai-badge">AI</span>
      </div>

      <div className="ai-actions">
        <button className="button-small" type="button" onClick={handleReminder} disabled={disabled}>
          {busy === "reminder" ? "正在对照…" : "对照时间轴提醒我"}
        </button>
        <button className="button-ghost" type="button" onClick={handleSummary} disabled={disabled || nodes.length === 0}>
          {busy === "summary" ? "正在汇总…" : "生成阶段成果汇总"}
        </button>
      </div>

      {nodes.length === 0 ? (
        <p className="ai-note">还没有记录节点：先在上方记一条，「汇总成果」才会有内容。</p>
      ) : null}

      {error ? (
        <p className="error-text ai-error" role="alert">
          {error}
        </p>
      ) : null}

      {reminder ? (
        <div className="ai-result" role="status">
          <div className="ai-result-head">
            <span className="ai-source">{reminder.source === "ai" ? "AI 生成" : "基础提醒"}</span>
          </div>
          <p className="ai-headline">{reminder.headline}</p>
          <ul className="ai-list">
            {reminder.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {summary ? (
        <div className="ai-result" role="status">
          <div className="ai-result-head">
            <span className="ai-source">{summary.source === "ai" ? "AI 生成" : "基础汇总"}</span>
            <span className="ai-result-note">覆盖 {summary.nodeCount} 条节点</span>
          </div>
          <p className="ai-headline">{summary.title}</p>
          <pre className="ai-summary-body">{summary.body}</pre>

        </div>
      ) : null}
    </section>
  );
}
