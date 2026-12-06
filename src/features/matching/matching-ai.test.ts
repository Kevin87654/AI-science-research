import assert from "node:assert/strict";
import { test } from "node:test";

import type { ScheinAnchorVector, StudentMatchInput } from "../../contracts/matching-model.ts";
import {
  applyIntentToMatchInput,
  buildMentorExplainPrompt,
  buildRuleMentorExplanation,
  parseExplainModelOutput,
  parseIntentByRules,
  parseIntentModelOutput,
  parseIntentRequest,
  parseMentorExplainRequest,
} from "./matching-ai.ts";
import { runMatchEngine } from "./matching-engine.ts";
import { ALL_MENTOR_PROFILES, getMentorProfileById } from "./mentor-profiles.ts";

const SAMPLE_ANCHORS: ScheinAnchorVector = {
  TF: 0.75,
  CH: 0.65,
  EC: 0.8,
  SE: 0.6,
  SV: 0.7,
  AU: 0.65,
  LS: 0.55,
  GM: 0.45,
};

test("入参校验：拒绝空文本、超长文本和畸形结构，自动清洗合法请求", () => {
  assert.equal(parseIntentRequest({ text: "a" }), null);
  assert.equal(parseIntentRequest({ text: "x".repeat(501) }), null);
  assert.equal(parseIntentRequest({}), null);
  assert.equal(parseIntentRequest({ text: "  我想做医疗影像检测小程序  " }), "我想做医疗影像检测小程序");

  assert.equal(parseMentorExplainRequest({ mentorId: "" }), null);
  assert.equal(
    parseMentorExplainRequest({
      mentorId: "szu-cs-huang-hui",
      input: { prediger: { x: Number.NaN, y: 0 }, anchors: SAMPLE_ANCHORS },
    }),
    null,
  );

  const valid = parseMentorExplainRequest({
    mentorId: "szu-cs-huang-hui",
    input: {
      prediger: { x: 2.5, y: -3 },
      anchors: SAMPLE_ANCHORS,
      studentGrade: "junior",
      preferredDirections: [
        { directionId: "graphics", weight: 1 },
        { directionId: "fake-dir", weight: 2 },
      ],
    },
  });
  assert.ok(valid);
  assert.deepEqual(valid.input.prediger, { x: 1, y: -1 });
  assert.deepEqual(valid.input.preferredDirections, [{ directionId: "graphics", weight: 1 }]);
});

test("意图 JSON 解析：支持代码块包裹、自动丢弃编造方向 ID、严格钳位微调幅度", () => {
  const modelText = [
    "好的，解析如下：",
    "```json",
    JSON.stringify({
      preferredDirections: [
        { directionId: "hallucinated-quantum", weight: 1.0 },
        { directionId: "hci", weight: 0.9 },
        { directionId: "vision", weight: 0.6 },
      ],
      predigerShift: { dx: 0.95, dy: -0.8 },
      anchorBoost: { SV: 0.9, LS: -0.7, INVALID_KEY: 0.5 },
      summary: "学生希望做面向视障群体的视觉辅助交互应用。",
    }),
    "```",
  ].join("\n");

  const parsed = parseIntentModelOutput(modelText);
  assert.ok(parsed);
  assert.equal(parsed.source, "ai");
  assert.deepEqual(
    parsed.preferredDirections.map((d) => d.directionId),
    ["hci", "vision"],
  );
  assert.deepEqual(parsed.predigerShift, { dx: 0.3, dy: -0.3 });
  assert.deepEqual(parsed.anchorBoost, { SV: 0.25, LS: -0.25 });

  // 没有任何有效信号时应返回 null 触发规则降级
  assert.equal(
    parseIntentModelOutput('{"preferredDirections":[{"directionId":"bogus","weight":1}]}'),
    null,
  );
});

test("规则降级意图解析 + 无副作用合并入 StudentMatchInput", () => {
  const intent = parseIntentByRules(
    "我想做一个帮盲人识别红绿灯的手机 App，同时大四要找工作实习希望技术栈好落地",
  );
  assert.equal(intent.source, "rule");
  const ids = intent.preferredDirections.map((d) => d.directionId);
  assert.ok(ids.includes("vision") || ids.includes("hci") || ids.includes("se"));
  assert.ok((intent.anchorBoost.SV ?? 0) > 0);
  assert.ok((intent.anchorBoost.EC ?? 0) > 0);
  assert.ok((intent.anchorBoost.SE ?? 0) > 0);

  const base: StudentMatchInput = {
    prediger: { x: 0.2, y: 0.1 },
    anchors: { ...SAMPLE_ANCHORS },
  };
  const merged = applyIntentToMatchInput(base, intent);
  assert.equal(base.prediger.x, 0.2, "合并操作不得修改原输入对象");
  assert.ok(merged.prediger.x >= -1 && merged.prediger.x <= 1);
  assert.ok((merged.preferredDirections?.length ?? 0) > 0);
});

test("白盒解读提示词包含四条合规红线，且模型输出解析与规则降级均稳健", () => {
  const huangHui = getMentorProfileById("szu-cs-huang-hui");
  assert.ok(huangHui);

  const input: StudentMatchInput = {
    prediger: { x: 0.15, y: 0.5 },
    anchors: SAMPLE_ANCHORS,
    studentGrade: "senior",
    preferredDirections: [{ directionId: "graphics", weight: 1 }],
  };
  const out = runMatchEngine(input, [huangHui]);
  const ctx = {
    studentSummary: out.studentSummary,
    studentGrade: input.studentGrade,
    mentorProfile: huangHui,
    matchResult: out.mentorMatches[0],
  };

  const prompt = buildMentorExplainPrompt(ctx);
  assert.ok(prompt.includes("四条绝对红线"));
  assert.ok(prompt.includes("黄惠"));
  assert.ok(prompt.includes(`${out.mentorMatches[0].fitScore}%`));

  // 模型合法 JSON 解析
  const aiParsed = parseExplainModelOutput(
    JSON.stringify({
      matchNarrative:
        "你与黄惠老师在可视计算方向高度契合，且创新造物诉求与课题特点较为吻合，但需注意官网明示的高强度投入要求。",
      outreachEmailDraft:
        "主题：计软学院大四本科生毕设请教 - [你的姓名]\n\n黄惠老师您好，我对计算机图形学方向很有兴趣，想请教毕设相关准备建议。",
      interviewQuestions: [
        "本科毕设阶段图形学课题一般需要提前掌握哪些渲染或几何基础？",
        "针对官网提及的高强度投入要求，本科毕设阶段的具体时间安排是怎样的？",
        "建议提前阅读哪些入门资料以便准备更清晰的选题设想？",
      ],
    }),
    huangHui.mentorId,
  );
  assert.ok(aiParsed);
  assert.equal(aiParsed.source, "ai");
  assert.equal(aiParsed.interviewQuestions.length, 3);

  // 缺字段或过短输出被拦截
  assert.equal(parseExplainModelOutput('{"matchNarrative":"太短"}', huangHui.mentorId), null);

  // 规则降级版对高强度投入导师给出明确节奏提醒与对应面谈问题
  const ruleExplain = buildRuleMentorExplanation(ctx);
  assert.equal(ruleExplain.source, "rule");
  assert.ok(ruleExplain.matchNarrative.includes("投入强度较高"));
  assert.equal(ruleExplain.interviewQuestions.length, 3);
  assert.ok(ruleExplain.interviewQuestions.some((q) => q.includes("投入强度")));

  // 规则降级版对博士后给出独立指导资格核实问题
  const postdoc = ALL_MENTOR_PROFILES.find((p) => p.eligibility === "confirm_required");
  assert.ok(postdoc);
  const postdocOut = runMatchEngine(
    { ...input, options: { includePostdocs: true } },
    [postdoc],
  );
  const postdocExplain = buildRuleMentorExplanation({
    studentSummary: postdocOut.studentSummary,
    studentGrade: "junior",
    mentorProfile: postdoc,
    matchResult: postdocOut.mentorMatches[0],
  });
  assert.ok(postdocExplain.interviewQuestions.some((q) => q.includes("独立指导资格")));
});
