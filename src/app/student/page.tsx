import type { Metadata } from "next";
import { cookies } from "next/headers";

import { RoleGate } from "@/features/graduation/role-gate";
import { StudentWorkspace } from "@/features/graduation/student-workspace";
import { loadDataset } from "@/server/resources/dataset";
import { readStudentSession, STUDENT_COOKIE_NAME } from "@/server/services/student-identity";

export const metadata: Metadata = {
  title: "匹配我的导师",
  description: "投一次 D20 兴趣骰，从一个毕设方向出发，找到可以聊的导师与课题。",
};

/**
 * 强制按请求渲染：本地导师总表（`data/szu-mentors.local.json`，gitignore）
 * 只应该在运行时读，不能被打进静态 HTML / 构建产物里。
 */
export const dynamic = "force-dynamic";

export default async function StudentPage() {
  const session = await readStudentSession((await cookies()).get(STUDENT_COOKIE_NAME)?.value);
  if (!session) return <RoleGate role="student" />;

  const { catalog, mentors } = loadDataset();

  return <StudentWorkspace key={session.id} catalog={catalog} mentors={mentors} session={session} />;
}
