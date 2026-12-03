/**
 * 兴趣检定的纯函数测试。
 *
 * 盯三件事：
 * 1. 骰面数 = 方向数 = 20，且方向里的原始词确实覆盖仓库里 10 人公开样本的全部方向
 *    —— 以后补数据时，漏归类的词会在这里被指出来；
 * 2. 锁定的骰面优先，没有锁定时随机落在 1–20（不会越界）；
 * 3. 方向 → 导师：按原始方向词匹配，命中越多排越前，理由可解释。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import type { Catalog } from "../../contracts/index.ts";
import {
  DICE_FACES,
  MATCH_DIRECTIONS,
  directionByFace,
  mentorsForDirection,
  pickFace,
} from "./interest-directions.ts";
import type { MentorProfile } from "./mentor-types.ts";

const catalog = JSON.parse(
  await readFile(new URL("../../../data/szu-teachers.json", import.meta.url), "utf8"),
) as Catalog;

const mentors: MentorProfile[] = catalog.teachers.map((teacher) => ({
  id: teacher.id,
  name: teacher.name,
  title: teacher.title,
  directions: teacher.directions,
  email: teacher.publicEmail,
  homepage: teacher.source.url,
  visit: null,
  recruitment: teacher.recruitment.note,
  summary: teacher.summary,
}));

test("骰面 = 方向 = 20，序号不重复", () => {
  assert.equal(DICE_FACES, 20);
  assert.deepEqual(
    MATCH_DIRECTIONS.map((direction) => direction.face),
    Array.from({ length: 20 }, (_, index) => index + 1),
  );
  assert.equal(new Set(MATCH_DIRECTIONS.map((direction) => direction.id)).size, 20);

  for (const direction of MATCH_DIRECTIONS) {
    assert.ok(direction.topics.length >= 2, `${direction.name} 至少要有两条课题灵感`);
    assert.ok(direction.tags.length > 0);
  }
});

test("10 人公开样本里的每个方向词都被归进至少一个骰面", () => {
  const known = new Set(MATCH_DIRECTIONS.flatMap((direction) => direction.tags));
  const missing = new Set<string>();
  for (const teacher of catalog.teachers) {
    for (const tag of teacher.directions) {
      if (!known.has(tag)) missing.add(tag);
    }
  }
  assert.deepEqual([...missing], [], "这些方向词还没归到任何方向，骰面会漏掉对应的导师");

  for (const teacher of catalog.teachers) {
    const hit = MATCH_DIRECTIONS.some((direction) =>
      teacher.directions.some((tag) => direction.tags.includes(tag)),
    );
    assert.ok(hit, `${teacher.name} 不属于任何骰面`);
  }
});

test("pickFace 的优先级：锁定 > 随机，锁定值越界时退回随机", () => {
  assert.equal(pickFace({ lockedFace: 13 }), 13);
  assert.equal(pickFace({ lockedFace: 21, random: () => 0.5 }), 11);
  assert.equal(pickFace({ lockedFace: 0, random: () => 0.5 }), 11);
});

test("随机结果在 1–20 之间，边界值也安全", () => {
  assert.equal(pickFace({ random: () => 0 }), 1);
  assert.equal(pickFace({ random: () => 1 }), DICE_FACES);
  assert.equal(pickFace({ random: () => 0.5 }), 11);
});

test("方向 → 导师：按方向词匹配，命中越多排越前", () => {
  const direction = directionByFace(5); // 机器学习与数据挖掘
  assert.ok(direction);
  const rows = mentorsForDirection(mentors, direction);
  assert.ok(rows.length >= 3);
  for (const row of rows) {
    assert.ok(row.matchedTags.length > 0);
    assert.ok(row.matchedTags.length <= rows[0].matchedTags.length, "命中多的应排前面");
    for (const tag of row.matchedTags) assert.ok(direction.tags.includes(tag));
  }
  assert.equal(rows[0].matchedTags.length, 2, "机器学习 + 另一个方向词的导师应排最前");
  assert.deepEqual(
    rows.filter((row) => row.matchedTags.length === 2).map((row) => row.mentor.name).sort(),
    ["张毅", "柴合言"].sort(),
  );
});
