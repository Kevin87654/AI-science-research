"use client";

/**
 * 学生端的左侧图标栏（与全站图标栏同一套形态：收起 72px、移入展开、选中项左侧 3px 黑条）。
 *
 * 为什么放在学生页里、而不是塞进 `app-shell.tsx`：
 * 这里的选项**不是路由**，是同一页里的视图切换，状态必须和页面内容共享。
 * 放进外壳就要把状态提到外壳或用 URL 参数，前者让外壳变成业务组件，
 * 后者让一个纯视图切换产生可被收藏的历史记录 —— 都不划算。
 *
 */
import Link from "next/link";

import { LogoMark } from "@/components/logo";

export type StudentView = "match" | "micro-lab" | "profile-model" | "timeline" | "mentor-rag";

const TABS: readonly { key: StudentView; label: string; icon: React.ReactNode }[] = [
  {
    key: "match",
    label: "匹配我的导师",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        <rect x="3.5" y="3.5" width="17" height="17" />
        <circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="16" cy="8" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="8" cy="16" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="16" cy="16" r="1.3" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    key: "micro-lab",
    label: "计院微实验室",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 3.5h6M10 3.5v5.2L5.5 18.2A1.6 1.6 0 0 0 6.9 20.5h10.2a1.6 1.6 0 0 0 1.4-2.3L14 8.7V3.5" />
        <path d="M7.8 14.5h8.4" />
      </svg>
    ),
  },
  {
    key: "profile-model",
    label: "我的兴趣画像",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        <polygon points="12,3.5 19.5,8 19.5,16 12,20.5 4.5,16 4.5,8" />
        <line x1="12" y1="3.5" x2="12" y2="20.5" />
        <line x1="4.5" y1="12" x2="19.5" y2="12" />
        <rect x="10.2" y="10.2" width="3.6" height="3.6" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    key: "timeline",
    label: "毕设时间轴",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5v5l3.5 2" />
      </svg>
    ),
  },
  {
    key: "mentor-rag",
    label: "导师资料问答",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 4.5h9M5 8.5h9M5 12.5h4.5" />
        <circle cx="15.5" cy="15" r="3.4" />
        <path d="M18 17.5L20 19.8" />
      </svg>
    ),
  },
];

export function StudentDock({
  value,
  onChange,
}: {
  value: StudentView;
  onChange: (next: StudentView) => void;
}) {
  return (
    <aside className="dock dock-student" aria-label="学生工作台视图">
      <div className="dock-inner">
        <Link className="dock-brand" href="/" aria-label="返回身份选择">
          <span className="dock-brand-mark">
            <LogoMark size={44} />
          </span>
          <span className="dock-brand-text">
            <span className="dock-brand-name">科研小助理</span>
            <span className="dock-brand-sub">RESEARCH COPILOT</span>
          </span>
        </Link>

        <nav className="dock-nav dock-nav-tabs" aria-label="选择学生工作台视图">
          {TABS.map((tab) => {
            const active = tab.key === value;
            const className = [
              "dock-item",
              "dock-item-button",
              active ? "dock-item-active" : "",
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <button
                key={tab.key}
                className={className}
                type="button"
                onClick={() => onChange(tab.key)}
                aria-current={active ? "true" : undefined}
                /* 收起时文字被裁掉，靠原生 tooltip 补一下可发现性 */
                title={tab.label}
              >
                <span className="dock-item-icon" aria-hidden="true">
                  {tab.icon}
                </span>
                <span className="dock-item-label">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="dock-contact-wrap">
          <Link className="dock-item dock-item-button" href="/" title="返回身份选择">
            <span className="dock-item-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 6l-6 6 6 6" />
              </svg>
            </span>
            <span className="dock-item-label">身份选择</span>
          </Link>
        </div>
      </div>
    </aside>
  );
}
