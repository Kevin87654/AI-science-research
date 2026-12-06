"use client";

/**
 * 首页：身份入口（Reigns 式单张卡）。
 *
 * 整站只有一道选择：屏幕上是一张卡片，问「你是否在寻找导师？」——
 *   · 左滑 / 点左边 → 学生登录（`/student`，未登录时那边会自动弹深大邮箱登录框）；
 *   · 右滑 / 点右边 → 科研小助理（`/assistant`，免登录，保留原有探索功能）。
 *
 * 之前的三张身份卡（学生 / 导师 / 科研萌新）收敛成这一张：新用户第一眼只需要回答
 * 一个问题，不用先理解三种身份分别是什么；导师入口在生产环境本来就隐藏，这里只在
 * 非生产环境保留一个小链接，方便开发与演示。
 */
import { useRouter } from "next/navigation";
import { useState } from "react";

import { LogoLockup } from "@/components/logo";
import type { Role } from "@/contracts";
import { LoginDialog } from "@/features/auth/login-dialog";
import { useRoleSession } from "@/features/auth/use-role-session";
import { useSwipeDecision } from "@/features/shared/use-swipe-decision";

const ENTRY_PATH: Record<Role, string> = { student: "/student", mentor: "/mentor" };

export function IdentityGate() {
  const router = useRouter();
  const session = useRoleSession();
  const [pendingRole, setPendingRole] = useState<Role | null>(null);
  const [navigating, setNavigating] = useState(false);

  const { dx, dragging, leaving, commit, handlers } = useSwipeDecision({
    disabled: navigating || pendingRole !== null,
    onDecide: (direction) => {
      setNavigating(true);
      router.push(direction === "left" ? "/student" : "/assistant");
    },
  });

  const stampStudent = Math.min(1, Math.max(0, -dx / 110));
  const stampAssistant = Math.min(1, Math.max(0, dx / 110));

  return (
    <div className="gate identity-gate">
      <header className="gate-top container">
        <LogoLockup size={40} />
      </header>

      <main id="main-content" className="container identity-main">
        <section className="deck-section identity-deck" aria-labelledby="identity-question">
          <div className="deck-status">
            <span>身份入口 · 1 / 1</span>
            <span>左右滑动选择</span>
          </div>

          <div className="deck-stage">
            <div className="deck-stack">
              <div className="deck-card deck-card-ghost deck-card-ghost-1" aria-hidden="true" />
              <div
                className="deck-card deck-card-front identity-card"
                data-dragging={dragging || undefined}
                data-leaving={leaving ?? undefined}
                style={{
                  transform: `translateX(${dx}px) rotate(${dx / 30}deg)`,
                  transition: dragging ? "none" : "transform 190ms var(--ease, ease)",
                }}
                {...handlers}
              >
                <div className="deck-card-head">
                  <span className="deck-scene">身份入口</span>
                  <span className="deck-tag">左右滑</span>
                </div>

                <div className="deck-art identity-art" aria-hidden="true">
                  <span className="deck-art-no">?</span>
                  <svg
                    viewBox="0 0 120 120"
                    className="deck-art-glyph"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                  >
                    <path d="M60 20v80" />
                    <path d="M36 34h40l12 9-12 9H36z" />
                    <path d="M84 70H44l-12 9 12 9h40z" />
                    <circle cx="60" cy="20" r="3.5" fill="currentColor" />
                  </svg>
                  <span className="deck-art-note">两个入口示意</span>
                </div>

                <div className="deck-card-body">
                  <h1 className="deck-statement" id="identity-question">
                    你是否在寻找导师？
                  </h1>
                  <p className="deck-note">
                    左滑：学生登录，用深大学号邮箱进入毕设工作台。右滑：科研小助理，免登录继续原来的探索。
                  </p>
                </div>

                <p className="deck-card-foot">
                  <span>← 学生登录</span>
                  <span>科研小助理 →</span>
                </p>

                <span
                  className="deck-stamp deck-stamp-left"
                  style={{ opacity: stampStudent }}
                  aria-hidden="true"
                >
                  学生
                </span>
                <span
                  className="deck-stamp deck-stamp-right"
                  style={{ opacity: stampAssistant }}
                  aria-hidden="true"
                >
                  小助理
                </span>
              </div>
            </div>
          </div>

          <div className="deck-choices">
            <button
              type="button"
              className="deck-choice identity-choice"
              onClick={() => commit("left")}
              disabled={Boolean(leaving) || navigating}
            >
              <span className="identity-choice-main">是，我在找导师</span>
              <span className="identity-choice-sub">学生登录 · 需要深大邮箱</span>
            </button>
            <button
              type="button"
              className="deck-choice identity-choice"
              onClick={() => commit("right")}
              disabled={Boolean(leaving) || navigating}
            >
              <span className="identity-choice-main">否，先随便看看</span>
              <span className="identity-choice-sub">科研小助理 · 免登录</span>
            </button>
          </div>
          <p className="deck-hint">左滑学生登录 · 右滑科研小助理，也可以按键盘 ← / →。</p>
        </section>

        {process.env.NODE_ENV !== "production" ? (
          <p className="identity-mentor">
            <span>导师身份？</span>
            <button
              type="button"
              className="gate-session-link"
              onClick={() => {
                if (session?.role === "mentor") router.push("/mentor");
                else setPendingRole("mentor");
              }}
            >
              登录管理学生 →
            </button>
            {session?.role === "mentor" ? <span>（当前：{session.name}）</span> : null}
          </p>
        ) : null}
      </main>

      <footer className="container site-footer">科研小助理 · 深圳大学酱味大鸡队呈现</footer>

      {pendingRole ? (
        <LoginDialog
          role={pendingRole}
          onClose={() => setPendingRole(null)}
          onSuccess={(next) => {
            setPendingRole(null);
            router.push(ENTRY_PATH[next.role]);
          }}
        />
      ) : null}
    </div>
  );
}
