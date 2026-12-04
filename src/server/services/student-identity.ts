import "server-only";

import { parseCookies, serializeCookie, serializeClearedCookie } from "@/server/auth/cookie";
import {
  getSessionCookieOptions, hashToken, isPlausibleToken, shouldUseSecureCookie,
} from "@/server/auth/session";
import { callPostgrestRpc } from "@/server/repositories/postgrest";

export const STUDENT_COOKIE_NAME = "ssr_student";
export const DEMO_STUDENT_TOKEN = "demo-student";

export interface StudentIdentity {
  id: string;
  email: string;
}

export const DEMO_STUDENT_IDENTITY: StudentIdentity = {
  id: "20220001",
  email: "演示账号 · 20220001",
};

export function studentSessionCookie(token: string): string {
  return serializeCookie(STUDENT_COOKIE_NAME, token, getSessionCookieOptions(shouldUseSecureCookie()));
}

export function clearedStudentSessionCookie(): string {
  return serializeClearedCookie(STUDENT_COOKIE_NAME, getSessionCookieOptions(shouldUseSecureCookie()));
}

export async function readStudentSession(token: string | undefined): Promise<StudentIdentity | null> {
  if (token === DEMO_STUDENT_TOKEN) return DEMO_STUDENT_IDENTITY;
  if (!isPlausibleToken(token)) return null;
  const [row] = await callPostgrestRpc("read_student_email_session", { p_token_hash: hashToken(token) });
  if (!row) return null;
  if (typeof row.id !== "string" || typeof row.email !== "string") {
    throw new Error("学生会话数据格式无效。");
  }
  return { id: row.id, email: row.email };
}

export function studentTokenFromRequest(request: Request): string | undefined {
  return parseCookies(request.headers.get("cookie"))[STUDENT_COOKIE_NAME];
}

export async function revokeStudentSession(token: string | undefined): Promise<void> {
  if (isPlausibleToken(token)) {
    await callPostgrestRpc("revoke_student_email_session", { p_token_hash: hashToken(token) });
  }
}
