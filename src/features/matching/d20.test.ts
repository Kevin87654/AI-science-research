/**
 * D20 几何测试。
 *
 * 骰子不是贴图：20 个面必须真的构成一个正二十面体，而且 `rotationForFace()`
 * 必须把指定面转到「法线朝上、数字朝前」的姿态 —— 否则动画再顺，落点也是错的。
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  D20_FACES,
  FACE_SIZE_PX,
  faceByNumber,
  quatFromMat3,
  quatToMat3,
  rotationForFace,
  type Mat3,
  type Vec3,
} from "./d20.ts";

function apply(m: Mat3, v: Vec3): Vec3 {
  return {
    x: m[0][0] * v.x + m[0][1] * v.y + m[0][2] * v.z,
    y: m[1][0] * v.x + m[1][1] * v.y + m[1][2] * v.z,
    z: m[2][0] * v.x + m[2][1] * v.y + m[2][2] * v.z,
  };
}

function close(a: Vec3, b: Vec3, epsilon = 1e-9): boolean {
  return Math.abs(a.x - b.x) < epsilon && Math.abs(a.y - b.y) < epsilon && Math.abs(a.z - b.z) < epsilon;
}

test("20 个面、编号 1–20 不重复，相对两面之和为 21", () => {
  assert.equal(D20_FACES.length, 20);
  assert.deepEqual(
    D20_FACES.map((face) => face.face),
    Array.from({ length: 20 }, (_, index) => index + 1),
  );

  for (const face of D20_FACES) {
    const opposite = D20_FACES.find(
      (other) =>
        other.face !== face.face &&
        Math.abs(
          other.normal.x * face.normal.x +
            other.normal.y * face.normal.y +
            other.normal.z * face.normal.z +
            1,
        ) < 1e-6,
    );
    assert.ok(opposite, `第 ${face.face} 面没有相对面`);
    assert.equal(face.face + opposite.face, 21);
  }
});

test("每个面都是单位法线 + 正交基，三角形外接圆半径一致", () => {
  const radii = new Set(D20_FACES.map((face) => face.radius.toFixed(9)));
  assert.equal(radii.size, 1);
  assert.ok(FACE_SIZE_PX > 150);

  for (const face of D20_FACES) {
    const { u, v, normal } = face;
    assert.ok(Math.abs(Math.hypot(normal.x, normal.y, normal.z) - 1) < 1e-9);
    assert.ok(Math.abs(Math.hypot(u.x, u.y, u.z) - 1) < 1e-9);
    assert.ok(Math.abs(Math.hypot(v.x, v.y, v.z) - 1) < 1e-9);
    assert.ok(Math.abs(u.x * v.x + u.y * v.y + u.z * v.z) < 1e-9, "u·v 应为 0");
    assert.ok(Math.abs(u.x * normal.x + u.y * normal.y + u.z * normal.z) < 1e-9, "u·n 应为 0");
  }
});

test("rotationForFace 把指定面转到「法线朝上、数字朝前」", () => {
  const up = { x: 0, y: -1, z: 0 };
  const towardViewer = { x: 0, y: 0, z: 1 };
  const right = { x: 1, y: 0, z: 0 };

  for (const number of [1, 2, 7, 13, 20]) {
    const face = faceByNumber(number);
    const rotation = rotationForFace(face);
    assert.ok(close(apply(rotation, face.normal), up), `第 ${number} 面法线没朝上`);
    assert.ok(close(apply(rotation, face.v), towardViewer), `第 ${number} 面文字方向不对`);
    assert.ok(close(apply(rotation, face.u), right), `第 ${number} 面水平方向不对`);
  }
});

test("矩阵 → 四元数 → 矩阵 可往返", () => {
  for (const number of [3, 9, 16]) {
    const rotation = rotationForFace(faceByNumber(number));
    const roundTrip = quatToMat3(quatFromMat3(rotation));
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        assert.ok(Math.abs(roundTrip[row][column] - rotation[row][column]) < 1e-9);
      }
    }
  }
});
