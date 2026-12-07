"use client";

/**
 * 大四学生工作台：选导师主链路 + 进度模块。
 *
 * 「匹配我的导师」是「十张卡片判断 → D20 揭晓方向 → 契合导师清单」的主链路。
 * 毕设时间轴有独立的侧栏入口。
 *
 * 时间轴本身仍是一块舞台：
 *   · 左半边 = **学生自己记的**进度（可增删，落在本机）；
 *   · 右半边 = **学院下达的**统一节点（人人相同，不能改）；
 *   · 中间 = 「今天」，两侧轨道随滚动与指针轻微转动。
 * 学院节点卡只保留日期 / 状态 / 标题，完整说明与材料清单点开后再看 ——
 * 14 个节点如果全部铺开，页面会变成一篇没人读完的长文。
 *
 * 数据现状：学校节点是常量；自建节点存在本机（`student-nodes.ts`），
 * 登录使用校园邮箱会话，个人节点仍保存在当前浏览器。
 */
import { useEffect, useState } from "react";

import type { Catalog, GraduationMilestone, StudentNode } from "@/contracts";
import type { StudentIdentity } from "@/server/services/student-identity";
import { useIsClient } from "@/features/shared/use-local-flow";
import { NODE_NOTE_MAX, NODE_TITLE_MAX, validateNodeDraft } from "./node-rules";
import { SCHOOL_MILESTONES } from "./school-milestones";
import { StudentDock, type StudentView } from "./student-dock";
import { addNode, nodesFor, removeNode } from "./student-nodes";
import { OrbitTimeline } from "./orbit-timeline";
import { ProgressAiPanel } from "./progress-ai-panel";
import { TeacherDirectory } from "@/features/resources/teacher-directory";
import { MentorMatch } from "@/features/matching/mentor-match";
import { MicroLabLobby } from "@/features/matching/micro-lab/lab-lobby";
import { ModelProfileWorkbench } from "@/features/matching/profile-workbench";
import { reignsReductionToSourceContribution } from "@/features/matching/profile-aggregator";
import { defaultMatchingProfileStore } from "@/features/matching/profile-store";
import type { SwipeRecord } from "@/features/matching/reigns-deck";
import { resolveReignsSession } from "@/features/matching/reigns-session";

import { formatIsoDate, latestByDate, pickNextMilestone, toLocalIsoDate } from "./timeline-meta";
import { useStudentNodesState } from "./use-student-nodes";
import { WorkspaceBar } from "./workspace-bar";

type FormMessage = { kind: "error" | "ok"; text: string } | null;

const HERO: Record<StudentView, { eyebrow: string; title: string; lead?: string }> = {
  match: {
    eyebrow: "毕业设计 · 选导师",
    title: "匹配我的导师",
  },
  "micro-lab": {
    eyebrow: "方向微体验 · 第二画像来源",
    title: "计院微实验室",
  },
  "profile-model": {
    eyebrow: "兴趣与匹配模型",
    title: "我的兴趣画像",
  },
  timeline: {
    eyebrow: "毕业设计 · 进度",
    title: "毕设时间轴",
    lead: "查看学院节点和个人记录。",
  },
  "mentor-rag": {
    eyebrow: "导师资料",
    title: "导师资料问答",
    lead: "按方向、姓名检索导师的公开资料；每条结论都带上来源与核对日期，名额与课题不猜。",
  },
};

function StudentTimelineView({
  nodes,
  next,
  today,
  composer,
  onRemove,
}: {
  nodes: readonly StudentNode[];
  next: GraduationMilestone | null;
  today: string;
  composer: React.ReactNode;
  onRemove: (nodeId: string) => void;
}) {
  return (
    <section className="timeline-section" aria-labelledby="timeline-title">
      <div className="section-head">
        <p className="eyebrow">毕业设计 · 流态旋转时间轴</p>
        <h2 className="section-title" id="timeline-title">
          双轨时间轴
        </h2>
        <p className="section-note">
          左半边是你自己记录的进度，右半边是学院统一节点，两条轨道绕着中间的「今天」转动。
          两侧各显示 3 个节点，滚轮上下翻看；学院节点只保留日期、状态与标题，点击后在浮层里展开完整说明与材料清单。
        </p>
      </div>

      <OrbitTimeline
        milestones={SCHOOL_MILESTONES}
        nodes={nodes}
        today={today}
        next={next}
        composer={composer}
        assistant={<ProgressAiPanel nodes={nodes} today={today} />}
        onRemove={onRemove}
      />

      <p className="gate-note">
        个人进度保存在当前浏览器，换设备或清除浏览器数据后需要重新记录。
      </p>
    </section>
  );
}

export function StudentWorkspace({
  catalog,
  session,
}: {
  catalog: Catalog;
  session: StudentIdentity;
}) {
  const isClient = useIsClient();
  const state = useStudentNodesState();

  const [date, setDate] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<FormMessage>(null);
  const [view, setView] = useState<StudentView>("match");
  const [deckRecords, setDeckRecords] = useState<{ accountId: string; records: SwipeRecord[] } | null>(null);

  // 切换侧栏视图后回到顶部：否则从很长的时间轴切到「联系导师」，
  // 会直接落在会话中间，连标题都看不到。
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view]);

  if (!isClient) return <div className="workspace-loading" aria-busy="true" />;
  const accountId = session.id;
  const today = toLocalIsoDate(new Date());
  const nodes: StudentNode[] = nodesFor(state, accountId);
  const next = pickNextMilestone(SCHOOL_MILESTONES, today);
  const latest = latestByDate(nodes);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateNodeDraft({ date: date || today, title, note });
    if (!result.ok) {
      setMessage({ kind: "error", text: result.message });
      return;
    }

    const written = addNode(accountId, result.value);
    if (!written.ok) {
      setMessage({ kind: "error", text: written.message });
      return;
    }

    setMessage({ kind: "ok", text: `已添加：${written.node.title}（${formatIsoDate(written.node.date)}）` });
    setDate("");
    setTitle("");
    setNote("");
  }

  /** 表单由工作台维护状态，交给时间轴组件放进左半场，展开时才显示。 */
  const composer = (
    <>
      <form className="node-form" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label className="field-label" htmlFor="node-date">
            日期
          </label>
          <input
            id="node-date"
            className="field-input"
            type="date"
            value={date || today}
            onChange={(event) => {
              setDate(event.target.value);
              setMessage(null);
            }}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="node-title">
            节点标题（最多 {NODE_TITLE_MAX} 字）
          </label>
          <input
            id="node-title"
            className="field-input"
            value={title}
            maxLength={NODE_TITLE_MAX}
            onChange={(event) => {
              setTitle(event.target.value);
              setMessage(null);
            }}
            placeholder="例如：把开题报告的调研部分写完"
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="node-note">
            备注（可选，最多 {NODE_NOTE_MAX} 字）
          </label>
          <input
            id="node-note"
            className="field-input"
            value={note}
            maxLength={NODE_NOTE_MAX}
            onChange={(event) => {
              setNote(event.target.value);
              setMessage(null);
            }}
            placeholder="例如：导师建议把范围收窄到方法对比"
          />
        </div>

        <div className="node-form-actions">
          <button className="button-small" type="submit">
            添加到时间轴
          </button>
        </div>
      </form>

      {message ? (
        <p
          className={message.kind === "error" ? "error-text node-message" : "node-message node-message-ok"}
          role={message.kind === "error" ? "alert" : "status"}
        >
          {message.text}
        </p>
      ) : null}
    </>
  );

  const timelineBundle = (
    <div className="timeline-moved">
      <dl className="stat-row">
        <div className="stat">
          <dt className="stat-label">最近一个学校节点</dt>
          <dd className="stat-value">{next ? next.title : "已无待办节点"}</dd>
          <dd className="stat-note">{next ? next.dateLabel : "以学院通知为准"}</dd>
        </div>
        <div className="stat">
          <dt className="stat-label">我记录的节点</dt>
          <dd className="stat-value">{nodes.length}</dd>
          <dd className="stat-note">{latest ? `最近一次：${formatIsoDate(latest.date)}` : "还没有记录"}</dd>
        </div>
        <div className="stat">
          <dt className="stat-label">今天</dt>
          <dd className="stat-value stat-value-mono">{today}</dd>
          <dd className="stat-note">倒计时按本地日期计算</dd>
        </div>
      </dl>

      <StudentTimelineView
        nodes={nodes}
        next={next}
        today={today}
        composer={composer}
        onRemove={(nodeId) => {
          removeNode(accountId, nodeId);
          setMessage(null);
        }}
      />
    </div>
  );

  return (
    <div className="workspace workspace-docked">
      <StudentDock value={view} onChange={setView} />

      <WorkspaceBar
        role="student"
        name="学生"
        accountId={session.email}
        detail=""
      />

      <main id="main-content" className="container workspace-main">
        <section className="workspace-hero" aria-labelledby="student-title">
          <p className="eyebrow">{HERO[view].eyebrow}</p>
          <h1 className="workspace-title" id="student-title">
            {HERO[view].title}
          </h1>
          {HERO[view].lead ? <p className="workspace-lead">{HERO[view].lead}</p> : null}
        </section>

        {view === "match" ? (
          <MentorMatch
            key={accountId}
            teachers={catalog.teachers}
            records={deckRecords?.accountId === accountId ? deckRecords.records : []}
            onRecordsChange={(records) => {
              setDeckRecords({ accountId, records });
              if (records.length > 0) {
                const resolved = resolveReignsSession(records);
                defaultMatchingProfileStore.saveSource(
                  accountId,
                  reignsReductionToSourceContribution(resolved.reduction),
                );
                if (resolved.reduction.input.studentGrade) {
                  defaultMatchingProfileStore.saveGrade(
                    accountId,
                    resolved.reduction.input.studentGrade,
                  );
                }
              } else {
                defaultMatchingProfileStore.deleteSource(accountId, "reigns-cards");
              }
            }}
            onOpenDirectory={() => setView("mentor-rag")}
            onOpenProfileWorkbench={() => setView("profile-model")}
          />
        ) : view === "micro-lab" ? (
          <MicroLabLobby
            key={accountId}
            accountId={accountId}
            onOpenProfileWorkbench={() => setView("profile-model")}
            onBackToMatch={() => setView("match")}
          />
        ) : view === "profile-model" ? (
          <ModelProfileWorkbench
            key={accountId}
            accountId={accountId}
            teachers={catalog.teachers}
            onBackToMatch={() => setView("match")}
            onOpenMicroLab={() => setView("micro-lab")}
          />
        ) : view === "timeline" ? (
          timelineBundle
        ) : (
          <TeacherDirectory catalog={catalog} />
        )}
      </main>
      <footer className="container site-footer">科研小助理 · 深圳大学酱味大鸡队呈现</footer>
    </div>
  );
}
