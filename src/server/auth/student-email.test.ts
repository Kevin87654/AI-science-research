import assert from "node:assert/strict";
import { test } from "node:test";
import { challengeDigest, isEmailChallengeId, isEmailCode, normalizeStudentEmail } from "./student-email.ts";

test("允许两个官方学号邮箱域，拒绝教师邮箱和相似域名", () => {
  assert.equal(normalizeStudentEmail(" 20220001@EMAIL.SZU.EDU.CN "), "20220001@email.szu.edu.cn");
  assert.equal(normalizeStudentEmail("20240001@mails.szu.edu.cn"), "20240001@mails.szu.edu.cn");
  for (const email of [
    "20220001@szu.edu.cn",
    "20220001@sub.mails.szu.edu.cn",
    "20220001@mails.szu.edu.cn.example.com",
    "alias@email.szu.edu.cn",
    "x@20220001@mails.szu.edu.cn",
  ]) assert.equal(normalizeStudentEmail(email), null);
});

test("验证码保留前导零，摘要绑定邮箱和本次申请", () => {
  const id = "10000000-0000-4000-8000-000000000000";
  const email = "20240001@mails.szu.edu.cn";
  assert.ok(isEmailChallengeId(id));
  assert.ok(isEmailCode("000001"));
  assert.equal(isEmailCode(1), false);
  const digest = challengeDigest("test-secret", id, email, "000001");
  assert.notEqual(digest, challengeDigest("test-secret", id, email, "000002"));
  assert.notEqual(digest, challengeDigest("test-secret", id, "20240002@mails.szu.edu.cn", "000001"));
  assert.notEqual(digest, challengeDigest("test-secret", "20000000-0000-4000-8000-000000000000", email, "000001"));
});
