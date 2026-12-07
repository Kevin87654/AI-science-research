"use client";

/**
 * 首页：身份入口（Reigns 式单张卡）。
 *
 * 整站只有一道选择：卡面上方是问题「你是否在寻找导师？」——
 *   · 左滑 / 点左边 → 学生登录（`/student`，未登录时那边会自动弹深大邮箱登录框）；
 *   · 右滑 / 点右边 → 科研小助理（`/assistant`，免登录，保留原有探索功能）。
 *
 * 两个选项不放卡片下方，而是分列卡片左右两侧：桌面端像对话里的两个回答，
 * 移动端（≤900px）自动折到卡片下方并排；拖拽卡片时对应一侧会高亮。
 * 导师入口在生产环境本来就隐藏，这里只在非生产环境保留一个小链接。
 */
import Image from "next/image";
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
  const illustrationProgress = Math.min(1, Math.max(0, (Math.abs(dx) - 8) / 56));
  const activeSide = dx < -26 ? "left" : dx > 26 ? "right" : null;

  return (
    <div className="gate identity-gate">
      <header className="gate-top container">
        <LogoLockup size={40} />
      </header>

      <main id="main-content" className="container identity-main" aria-labelledby="identity-question">
        <header className="identity-head">
          <p className="eyebrow">科研小助理 · 身份入口</p>
          <h1 className="identity-question" id="identity-question">
            你是否在寻找导师？
          </h1>
        </header>

        <div className="identity-stage">
          <button
            type="button"
            className={
              activeSide === "left" ? "identity-side identity-side-left is-active" : "identity-side identity-side-left"
            }
            onClick={() => commit("left")}
            disabled={Boolean(leaving) || navigating}
            aria-label="是，我在寻找导师：学生登录"
          >
            <span className="identity-side-key">← 左滑</span>
            <span className="identity-side-label">是，我在寻找导师</span>
            <span className="identity-side-sub">学生登录 · 需要深大邮箱</span>
          </button>

          <div className="deck-stage identity-card-stage">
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
                  <Image src="/brand/identity-entry.webp" alt="" fill unoptimized loading="eager" draggable={false} />
                  <Image
                    className="identity-art-variant"
                    src="/brand/identity-entry-mentor.webp"
                    alt=""
                    fill
                    unoptimized
                    loading="eager"
                    draggable={false}
                    style={{ opacity: dx < 0 ? illustrationProgress : 0 }}
                  />
                  <Image
                    className="identity-art-variant"
                    src="/brand/identity-entry-assistant.webp"
                    alt=""
                    fill
                    unoptimized
                    loading="eager"
                    draggable={false}
                    style={{ opacity: dx > 0 ? illustrationProgress : 0 }}
                  />
                </div>

                <div className="deck-card-body identity-card-body">
                  <p className="identity-card-note">选错也没关系，随时可以回来换一边。</p>
                </div>

                <span
                  className="deck-stamp deck-stamp-left"
                  style={{ opacity: stampStudent }}
                  aria-hidden="true"
                >
                  毕设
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

          <button
            type="button"
            className={
              activeSide === "right" ? "identity-side identity-side-right is-active" : "identity-side identity-side-right"
            }
            onClick={() => commit("right")}
            disabled={Boolean(leaving) || navigating}
            aria-label="否，先随便看看：科研小助理"
          >
            <span className="identity-side-key">右滑 →</span>
            <span className="identity-side-label">否，先随便看看</span>
            <span className="identity-side-sub">科研小助理 · 免登录</span>
          </button>
        </div>

        <p className="identity-hint">拖拽卡片，或按键盘 ← / →；两侧的选项也可以直接点。</p>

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
