"use client";

/**
 * 「生成兴趣属性加点」模块 —— 本轮只做占位，但接口已经按最终形态留好。
 *
 * 最终形态：一次轻量的加点/小游戏，产出 6 维属性；属性决定 D20 的 1–20 里的某一面，
 * 掷骰只是把这个结果演出来（`MentorMatch` 的 `lockedFace`）。
 *
 * 现在：
 *  - 属性面板**能看不能加点**（加减按钮禁用），分数恒为 0；
 *  - 页面明确写「待开发」，不做假交互；
 *  - 原来的「毕设时间轴」整体收在这个模块里（折叠区），没有丢。
 *
 * 为什么把时间轴放这儿：侧栏第一项已经让位给「匹配我的导师」，时间轴按产品调整
 * 降级，暂存到新模块下；等内容重做完再决定去留。
 */
import type { ReactNode } from "react";

import { DICE_FACES, MATCH_DIRECTIONS, ATTRIBUTE_HINT_PLACEHOLDER } from "./interest-directions";
import { DirectionIcon } from "./direction-icons";

type AttributeKey = "logic" | "insight" | "imagine" | "language" | "build" | "guard";

const ATTRIBUTES: readonly { key: AttributeKey; name: string; en: string; description: string }[] = [
  { key: "logic", name: "逻辑", en: "LOGIC", description: "喜欢拆问题、比较方案，把结果算清楚。" },
  { key: "insight", name: "洞察", en: "INSIGHT", description: "喜欢从数据里找规律，也愿意把结论讲明白。" },
  { key: "imagine", name: "想象", en: "IMAGINE", description: "喜欢图像、空间，和「让它动起来」的东西。" },
  { key: "language", name: "语言", en: "LANGUAGE", description: "喜欢读文献、写东西，和模型对话。" },
  { key: "build", name: "构建", en: "BUILD", description: "喜欢把系统、网络和设备真正搭起来。" },
  { key: "guard", name: "守护", en: "GUARD", description: "在意隐私、安全与内容边界。" },
];

function AttributeIcon({ name }: { name: AttributeKey }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (name) {
    case "logic":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M12 4v6M12 14v6M6 7h12M6 17h12" />
          <circle cx="12" cy="4" r="1.6" />
          <circle cx="12" cy="20" r="1.6" />
          <circle cx="6" cy="7" r="1.6" />
          <circle cx="18" cy="7" r="1.6" />
          <circle cx="6" cy="17" r="1.6" />
          <circle cx="18" cy="17" r="1.6" />
        </svg>
      );
    case "insight":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M3.5 12s3.2-5.5 8.5-5.5S20.5 12 20.5 12s-3.2 5.5-8.5 5.5S3.5 12 3.5 12z" />
          <circle cx="12" cy="12" r="2.6" />
        </svg>
      );
    case "imagine":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z" />
          <path d="M18.5 16.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
        </svg>
      );
    case "language":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M4.5 5.5h15v10h-9l-4 3.5v-3.5h-2z" />
          <path d="M8.5 9h7M8.5 12h4.5" />
        </svg>
      );
    case "build":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />
        </svg>
      );
    case "guard":
      return (
        <svg className="attr-icon" {...common}>
          <path d="M12 3.5l7 2.6v5.4c0 4-2.8 7-7 9-4.2-2-7-5-7-9V6.1z" />
          <path d="M9 12l2.1 2.2L15.2 10" />
        </svg>
      );
  }
}

export interface AttributeModuleProps {
  /** 原来的毕设时间轴（统计条 + 流态旋转），整体塞进折叠区。 */
  timeline: ReactNode;
  onOpenMatch: () => void;
}

export function AttributeModule({ timeline, onOpenMatch }: AttributeModuleProps) {
  return (
    <div className="attr-module">
      <section className="soon" aria-labelledby="attr-heading">
        <header className="soon-head">
          <span className="soon-stamp">待实现 · PLACEHOLDER</span>
          <span className="soon-code">MODULE 01 · ATTRIBUTES</span>
        </header>

        <div className="soon-body">
          <h2 className="soon-heading" id="attr-heading">
            六维兴趣属性，决定 D20 停在哪一面
          </h2>
          <p className="attr-lead">
            下一版会在这里用一次轻量的加点（或小游戏）问你几个问题，把下面六维属性加出来；
            属性的组合决定 {DICE_FACES} 个毕设方向里的哪一个，兴趣检定只负责把这个结果演出来。
            <strong>这一轮只留界面与接口，按钮不可用。</strong>
          </p>

          <ul className="attr-grid">
            {ATTRIBUTES.map((attribute) => (
              <li className="attr-card" key={attribute.key}>
                <AttributeIcon name={attribute.key} />
                <div className="attr-card-body">
                  <h3 className="attr-card-title">
                    {attribute.name}
                    <span>{attribute.en}</span>
                  </h3>
                  <p className="attr-card-text">{attribute.description}</p>
                  <div className="attr-bar" aria-hidden="true">
                    <span style={{ width: "0%" }} />
                  </div>
                  <p className="attr-card-meta">0 / 20</p>
                </div>
                <div className="attr-controls" aria-hidden="true">
                  <button type="button" disabled>
                    −
                  </button>
                  <button type="button" disabled>
                    +
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="attr-directions">
            <p className="attr-directions-title">可选方向 · {DICE_FACES} 个（对应 D20 的 20 个面）</p>
            <ul className="attr-direction-list">
              {MATCH_DIRECTIONS.map((direction) => (
                <li key={direction.id} className="attr-direction">
                  <DirectionIcon id={direction.id} className="attr-direction-icon" />
                  {direction.name}
                </li>
              ))}
            </ul>
          </div>

          <div className="attr-note">
            <strong>接口已留好：</strong>
            <code>6 维属性</code> → 1–20 的骰面 → <code>MentorMatch</code> 的 <code>lockedFace</code>。
            接上之后掷骰流程不用改，只是结果从随机变成受控。
            <p className="attr-note-placeholder">{ATTRIBUTE_HINT_PLACEHOLDER}</p>
          </div>

          <div className="soon-foot">
            <p className="soon-note">本轮没有假装能加点：加减按钮是禁用的，分数恒为 0。</p>
            <button type="button" className="button" onClick={onOpenMatch}>
              跳过加点，去兴趣检定 →
            </button>
          </div>
        </div>
      </section>

      <details className="attr-timeline">
        <summary>
          <span>毕设时间轴（原「毕设时间轴」模块，暂时收在这里）</span>
          <span className="attr-timeline-hint">展开 / 收起</span>
        </summary>
        <div className="attr-timeline-body">{timeline}</div>
      </details>
    </div>
  );
}
