import { createHmac, randomInt, randomUUID } from "node:crypto";
import { isIP } from "node:net";

import {
  challengeDigest, EMAIL_CODE_COOLDOWN_SECONDS, isEmailChallengeId, isEmailCode,
  normalizeStudentEmail,
} from "@/server/auth/student-email";
import { createSessionToken, SESSION_TTL_SECONDS } from "@/server/auth/session";
import { callPostgrestRpc } from "@/server/repositories/postgrest";
import { jsonError, jsonOk, toErrorResponse } from "@/server/services/api-response";
import {
  clearedStudentSessionCookie, DEMO_STUDENT_TOKEN, revokeStudentSession, studentSessionCookie,
  studentTokenFromRequest,
} from "@/server/services/student-identity";

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  return origin === `${url.protocol}//${host}`;
}

async function jsonObject(request: Request): Promise<Record<string, unknown> | null> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return null;
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object" && !Array.isArray(body)
      ? body as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function sourceHash(request: Request, secret: string): string | null {
  if (process.env.VERCEL !== "1") return null;
  const ip = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (!ip || !isIP(ip)) return null;
  return createHmac("sha256", secret).update(`student-email-ip:${ip}`).digest("hex");
}

export async function handleStudentEmailRequest(request: Request) {
  if (!sameOrigin(request)) return jsonError("FORBIDDEN", "请求来源无效。");
  const body = await jsonObject(request);
  const email = normalizeStudentEmail(body?.email);
  if (!email) return jsonError("BAD_REQUEST", "请填写深圳大学的学号邮箱。");

  const secret = process.env.SERVER_STUDENT_EMAIL_CODE_SECRET?.trim();
  const apiKey = process.env.SERVER_STUDENT_EMAIL_RESEND_API_KEY?.trim();
  const from = process.env.SERVER_STUDENT_EMAIL_FROM?.trim();
  if (!secret || secret.length < 32 || !apiKey || !from) {
    return jsonError("UPSTREAM_UNAVAILABLE", "校园邮箱登录暂不可用，请稍后再试。");
  }

  const challengeId = randomUUID();
  const code = String(randomInt(1_000_000)).padStart(6, "0");

  try {
    const [row] = await callPostgrestRpc("reserve_student_email_code", {
      p_id: challengeId,
      p_email: email,
      p_code_hash: challengeDigest(secret, challengeId, email, code),
      p_source_hash: sourceHash(request, secret),
    });
    if (row?.reserved !== true) {
      return jsonError("CONFLICT", "验证码请求过于频繁，请稍后再试。");
    }

    const sent = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": challengeId,
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: "科研小助理 · 学生登录验证码",
        text: `你的验证码是 ${code}，10 分钟内有效。若并非本人操作，可以忽略此邮件。`,
      }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);

    if (!sent?.ok) {
      return jsonError("UPSTREAM_UNAVAILABLE", "邮件暂未发出，请稍后重新发送。");
    }
    return jsonOk({ challengeId, retryAfterSeconds: EMAIL_CODE_COOLDOWN_SECONDS });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleStudentEmailVerify(request: Request) {
  if (!sameOrigin(request)) return jsonError("FORBIDDEN", "请求来源无效。");
  const body = await jsonObject(request);
  const email = normalizeStudentEmail(body?.email);
  const challengeId = body?.challengeId;
  const code = body?.code;
  if (!email || !isEmailChallengeId(challengeId) || !isEmailCode(code)) {
    return jsonError("BAD_REQUEST", "请检查校园邮箱与六位验证码。");
  }

  const secret = process.env.SERVER_STUDENT_EMAIL_CODE_SECRET?.trim();
  if (!secret || secret.length < 32) {
    return jsonError("UPSTREAM_UNAVAILABLE", "校园邮箱登录暂不可用，请稍后再试。");
  }

  try {
    const { token, tokenHash } = createSessionToken();
    const [row] = await callPostgrestRpc("verify_student_email_code", {
      p_id: challengeId,
      p_email: email,
      p_code_hash: challengeDigest(secret, challengeId, email, code),
      p_token_hash: tokenHash,
      p_expires_at: new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString(),
    });
    if (row?.verified !== true) {
      return jsonError("UNAUTHORIZED", "验证码错误、已过期或尝试次数已用完。");
    }
    return jsonOk({ signedIn: true }, { "Set-Cookie": studentSessionCookie(token) });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function handleStudentDemoLogin(request: Request) {
  if (!sameOrigin(request)) return jsonError("FORBIDDEN", "请求来源无效。");
  return jsonOk({ signedIn: true }, { "Set-Cookie": studentSessionCookie(DEMO_STUDENT_TOKEN) });
}

export async function handleStudentLogout(request: Request) {
  if (!sameOrigin(request)) return jsonError("FORBIDDEN", "请求来源无效。");
  try {
    await revokeStudentSession(studentTokenFromRequest(request));
    return jsonOk({ signedOut: true }, { "Set-Cookie": clearedStudentSessionCookie() });
  } catch (error) {
    return toErrorResponse(error);
  }
}
