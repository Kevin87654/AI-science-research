import { createHmac } from "node:crypto";

const EMAIL_PATTERN = /^[0-9]{1,32}@(mails|email)\.szu\.edu\.cn$/;
export const EMAIL_CODE_COOLDOWN_SECONDS = 60;

export function normalizeStudentEmail(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 100) return null;
  const email = value.trim().toLowerCase();
  return EMAIL_PATTERN.test(email) ? email : null;
}

export function isEmailCode(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{6}$/.test(value);
}

export function isEmailChallengeId(value: unknown): value is string {
  return typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
}

export function challengeDigest(secret: string, id: string, email: string, code: string): string {
  return createHmac("sha256", secret).update(JSON.stringify([id, email, code])).digest("hex");
}
