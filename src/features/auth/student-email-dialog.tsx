"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { postJson } from "@/features/shared/api-client";

const EMAIL_SUFFIXES = ["@mails.szu.edu.cn", "@email.szu.edu.cn"] as const;

function applyEmailSuffix(current: string, suffix: string): string {
  const trimmed = current.trim();
  const atIndex = trimmed.indexOf("@");
  const localPart = (atIndex >= 0 ? trimmed.slice(0, atIndex) : trimmed).trim();
  return `${localPart}${suffix}`;
}

export function StudentEmailDialog({ onClose, onSuccess }: {
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [email, setEmail] = useState("");
  const [challenge, setChallenge] = useState<{ id: string; email: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, [challenge]);

  useEffect(() => {
    if (!remaining) return;
    const timer = window.setTimeout(() => setRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [remaining]);

  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [busy, onClose]);

  async function sendEmail() {
    setBusy(true);
    setError("");
    const address = email.trim().toLowerCase();
    const result = await postJson<{ challengeId: string; retryAfterSeconds: number }>(
      "/api/auth/email/request", { email: address },
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setChallenge({ id: result.data.challengeId, email: address });
    setRemaining(result.data.retryAfterSeconds);
    setCode("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!challenge) {
      await sendEmail();
      return;
    }

    setBusy(true);
    setError("");
    const result = await postJson<{ signedIn: boolean }>("/api/auth/email/verify", {
      email: challenge.email, challengeId: challenge.id, code,
    });
    setBusy(false);
    if (result.ok) onSuccess();
    else setError(result.message);
  }

  function pickSuffix(suffix: string) {
    setEmail((current) => applyEmailSuffix(current, suffix));
    setError("");
    input.current?.focus();
  }

  async function enterDemo() {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await postJson<{ signedIn: boolean }>("/api/auth/demo", {});
    setBusy(false);
    if (result.ok) onSuccess();
    else setError(result.message);
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (!busy && event.target === event.currentTarget) onClose();
    }}>
      <div className="modal modal-login" role="dialog" aria-modal="true"
        aria-labelledby="student-email-title" aria-describedby="student-email-description">
        <h2 className="login-title" id="student-email-title">使用深大学生邮箱继续</h2>
        <p className="login-lead" id="student-email-description">
          {challenge
            ? <>验证码已发送至 <strong>{challenge.email}</strong>，10 分钟内有效。</>
            : <>请输入学号邮箱，支持 <code>@mails.szu.edu.cn</code> 和 <code>@email.szu.edu.cn</code>。</>}
        </p>

        <form className="login-form" onSubmit={submit}>
          <div className="field">
            {challenge ? (
              <>
                <label className="field-label" htmlFor="student-email-code">六位验证码</label>
                <input key="code" id="student-email-code" className="field-input" ref={input} value={code}
                  inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
                  maxLength={6} required onChange={(event) => setCode(event.target.value)} />
              </>
            ) : (
              <>
                <label className="field-label" htmlFor="student-email">学号邮箱</label>
                <input key="email" id="student-email" className="field-input" ref={input} type="email" autoComplete="email"
                  maxLength={100} required value={email} placeholder="学号@mails.szu.edu.cn"
                  onChange={(event) => setEmail(event.target.value)} />
                <div className="email-suffix-row" role="group" aria-label="快速填充邮箱后缀">
                  <span className="email-suffix-label">点击填充后缀</span>
                  {EMAIL_SUFFIXES.map((suffix) => {
                    const active = email.trim().toLowerCase().endsWith(suffix);
                    return (
                      <button
                        key={suffix}
                        type="button"
                        className={active ? "email-suffix-chip email-suffix-chip-active" : "email-suffix-chip"}
                        disabled={busy}
                        onClick={() => pickSuffix(suffix)}
                      >
                        {suffix}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {error && <p className="error-text login-error" role="alert">{error}</p>}
          <div className="form-actions">
            <button className="button" type="submit" disabled={busy}>
              {busy ? "请稍候…" : challenge ? "验证并进入" : "发送验证码"}
            </button>
            {challenge && (
              <button type="button" className="button-ghost" disabled={busy || remaining > 0}
                onClick={() => void sendEmail()}>
                {remaining > 0 ? `${remaining} 秒后可重发` : "重新发送"}
              </button>
            )}
            {challenge && (
              <button type="button" className="button-ghost" disabled={busy} onClick={() => {
                setChallenge(null);
                setCode("");
                setError("");
                setRemaining(0);
              }}>返回重填邮箱</button>
            )}
            <button className="button-ghost" type="button" disabled={busy} onClick={onClose}>取消</button>
          </div>
        </form>

        {!challenge && (
          <div className="login-hint">
            <p className="login-hint-title">演示账号（测试 / 演示快速体验）</p>
            <p className="login-hint-line">
              林知遥 · 学号 <code>20220001</code>（免收验证码，直接进入工作台）
            </p>
            <button
              className="button-ghost login-hint-fill"
              type="button"
              disabled={busy}
              onClick={() => void enterDemo()}
            >
              {busy ? "正在进入…" : "使用演示账号直接进入"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
