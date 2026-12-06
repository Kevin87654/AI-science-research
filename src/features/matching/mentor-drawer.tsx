"use client";

/**
 * 导师匹配解读抽屉：点击导师卡片后打开。
 *
 * 调 `POST /api/matching/explain`，服务端会基于白盒引擎重算该导师的分项得分，
 * 再让 DeepSeek 生成大白话解读、首次联系邮件草稿与 3 个面谈问题；
 * 模型超时/未配置时接口自动回落规则版（`source: "rule"`），前端不用写重试。
 */
import { useEffect, useRef, useState } from "react";

import type { MentorExplanation, MentorMatchResult, StudentMatchInput, Teacher } from "@/contracts";
import { postJson } from "@/features/shared/api-client";

export interface MentorDrawerProps {
  mentorId: string;
  teacher: Teacher | undefined;
  match: MentorMatchResult;
  input: StudentMatchInput;
  onClose: () => void;
}

export function MentorDrawer({ mentorId, teacher, match, input, onClose }: MentorDrawerProps) {
  const [explanation, setExplanation] = useState<MentorExplanation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    postJson<MentorExplanation>("/api/matching/explain", { input, mentorId }).then((result) => {
      if (cancelled) return;
      setLoading(false);
      if (result.ok) setExplanation(result.data);
      else setError(result.message);
    });
    return () => {
      cancelled = true;
    };
  }, [input, mentorId]);

  useEffect(() => {
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  async function copyEmail() {
    if (!explanation) return;
    try {
      await navigator.clipboard.writeText(explanation.outreachEmailDraft);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("浏览器不允许自动复制，请手动选中邮件内容。");
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal mentor-drawer" role="dialog" aria-modal="true" aria-labelledby="mentor-drawer-title">
        <header className="mentor-drawer-head">
          <div>
            <p className="eyebrow">匹配解读 · {match.fitScore.toFixed(1)} 分</p>
            <h2 className="mentor-drawer-title" id="mentor-drawer-title">
              {match.name}
              {match.title ? <span>{match.title}</span> : null}
            </h2>
            {teacher?.publicEmail ? <p className="mentor-drawer-mail">{teacher.publicEmail}</p> : null}
          </div>
          <button ref={closeRef} type="button" className="button-ghost" onClick={onClose}>
            关闭
          </button>
        </header>

        <div className="mentor-drawer-body">
          {loading ? (
            <p className="mentor-drawer-status" role="status">
              正在生成解读……大模型超时会自动回落到规则版，不会卡住页面。
            </p>
          ) : null}

          {error ? (
            <p className="error-text" role="alert">
              {error} 下面是基于公开资料的规则版理由：
            </p>
          ) : null}

          <p className="mentor-drawer-narrative">
            {explanation?.matchNarrative ?? match.ruleBasedReasons.join(" ")}
          </p>

          {explanation ? (
            <>
              <div className="mentor-drawer-block">
                <div className="mentor-drawer-block-head">
                  <h3>首次联系邮件草稿</h3>
                  <button type="button" className="button-small" onClick={copyEmail}>
                    {copied ? "已复制" : "复制邮件"}
                  </button>
                </div>
                <pre className="mentor-drawer-email">{explanation.outreachEmailDraft}</pre>
              </div>

              <div className="mentor-drawer-block">
                <h3>面谈可以问的三个问题</h3>
                <ol className="mentor-drawer-questions">
                  {explanation.interviewQuestions.map((question) => (
                    <li key={question}>{question}</li>
                  ))}
                </ol>
              </div>

              <p className="mentor-drawer-source">
                解读来源：{explanation.source === "ai" ? "AI 生成" : "规则版（模型暂不可用）"}
              </p>
            </>
          ) : null}

          <p className="match-disclaimer">{explanation?.disclaimer ?? match.disclaimer}</p>
        </div>
      </div>
    </div>
  );
}
