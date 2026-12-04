import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ATTRIBUTES,
  DIRECTION_WEIGHTS,
  FREE_POINT_LIMIT,
  INITIAL_INTEREST_BUILD,
  INTEREST_QUESTS,
  adjustInterestPoint,
  canEnterQuest,
  playQuestMove,
  questRewardPoints,
  rankInterestDirections,
  remainingInterestPoints,
} from "./interest-build.ts";
import { MATCH_DIRECTIONS, mentorsForDirection, pickFace } from "./interest-directions.ts";
import type { MentorProfile } from "./mentor-types.ts";

const [data, story, privacy] = INTEREST_QUESTS;

test("自由点数有上限，可退回；不做试炼也能锁面并匹配导师", () => {
  const initial = INITIAL_INTEREST_BUILD;
  assert.deepEqual(rankInterestDirections(initial), []);
  assert.equal(adjustInterestPoint(initial, "imagine", -1), initial);
  let build = initial;
  for (let count = 0; count < FREE_POINT_LIMIT; count++) {
    build = adjustInterestPoint(build, "imagine", 1);
  }
  assert.equal(remainingInterestPoints(build), 0);
  assert.equal(adjustInterestPoint(build, "build", 1), build);
  const reverted = adjustInterestPoint(build, "imagine", -1);
  assert.equal(remainingInterestPoints(reverted), 1);
  assert.equal(INITIAL_INTEREST_BUILD.free.imagine, 0);

  const chosen = rankInterestDirections(build)[1].direction;
  const lockedFace = pickFace({ lockedFace: chosen.face, random: () => assert.fail("候选方向不应随机") });
  const mentor: MentorProfile = {
    id: "example",
    name: "测试导师",
    title: null,
    directions: [chosen.tags[0]],
    email: null,
    homepage: null,
    visit: null,
    recruitment: "",
    summary: "",
  };
  const rows = mentorsForDirection([mentor], MATCH_DIRECTIONS[lockedFace - 1]);
  assert.deepEqual(rows.map(({ matchedTags }) => matchedTags), [[chosen.tags[0]]]);
});

test("奖励只在正确完成操作后发放，可修改实时候选且不能重复领取", () => {
  assert.equal(canEnterQuest(INITIAL_INTEREST_BUILD, data.id), false);
  const initial = adjustInterestPoint(INITIAL_INTEREST_BUILD, "guard", 1);
  assert.equal(rankInterestDirections(initial)[0].direction.id, "security");
  assert.equal(playQuestMove(initial, data, "11").outcome, "retry");
  const main = playQuestMove(initial, data, "98");
  assert.equal(main.outcome, "cleared");
  assert.equal(questRewardPoints(main.build).insight, 1);
  const optional = playQuestMove(main.build, data, "10");
  assert.equal(questRewardPoints(optional.build).logic, 1);
  assert.equal(rankInterestDirections(optional.build)[0].direction.id, "ml");
  assert.equal(playQuestMove(optional.build, data, "10").build, optional.build);
  assert.equal(remainingInterestPoints(optional.build), FREE_POINT_LIMIT - 1);
});

test("允许暂停多步关卡；只计两关的主线与支线奖励", () => {
  let build = adjustInterestPoint(INITIAL_INTEREST_BUILD, "language", 1);
  assert.equal(playQuestMove(build, story, "灯光恢复").outcome, "retry");
  const placement = playQuestMove(build, story, "走进实验楼");
  assert.equal(placement.outcome, "placed");
  build = playQuestMove(placement.build, privacy, "姓名").build;
  assert.deepEqual(build.runs.story.placed, ["走进实验楼"]);
  assert.equal(questRewardPoints(build).guard, 0);
  build = playQuestMove(build, privacy, "学号").build;
  for (const value of ["读取原始表", "移除身份字段", "发布教室汇总"]) {
    build = playQuestMove(build, privacy, value).build;
  }
  for (const value of ["模型突然停机", "灯光恢复", "实验小队", "排查电路", "恢复运行"]) {
    build = playQuestMove(build, story, value).build;
  }
  assert.deepEqual(questRewardPoints(build), {
    logic: 0, insight: 0, imagine: 1, language: 1, build: 1, guard: 1,
  });
  assert.equal(canEnterQuest(build, data.id), false);
  assert.equal(playQuestMove(build, data, "98").outcome, "ignored");
});

test("20 个骰面的权重总量一致，均可通过自由加点进入前三候选", () => {
  assert.equal(DIRECTION_WEIGHTS.length, MATCH_DIRECTIONS.length);
  for (const weights of DIRECTION_WEIGHTS) {
    assert.equal(weights.length, ATTRIBUTES.length);
    assert.equal(weights.reduce<number>((sum, value) => sum + value, 0), 6);
  }
  const faces = new Set<number>();
  function collect(build: typeof INITIAL_INTEREST_BUILD, attributeIndex: number) {
    const attribute = ATTRIBUTES[attributeIndex];
    if (!attribute) {
      for (const { direction } of rankInterestDirections(build)) faces.add(direction.face);
      return;
    }
    collect(build, attributeIndex + 1);
    while (remainingInterestPoints(build) > 0) {
      build = adjustInterestPoint(build, attribute.key, 1);
      collect(build, attributeIndex + 1);
    }
  }
  collect(INITIAL_INTEREST_BUILD, 0);
  assert.deepEqual([...faces].sort((a, b) => a - b), MATCH_DIRECTIONS.map(({ face }) => face));
});
