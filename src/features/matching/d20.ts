/**
 * D20 的正二十面体几何 + 四元数动画工具（纯函数，不碰 DOM）。
 *
 * ## 为什么自己算
 *
 * 骰子不是贴图：20 个三角面按正二十面体的真实顶点摆进 CSS 3D（每个面一个
 * `matrix3d`），骰子整体再乘一个旋转矩阵。要让「某一面朝上」而不是随便停下，
 * 就必须知道每个面的法线、面内基和重心 —— 这些全部由 12 个顶点推出来。
 *
 * ## 坐标约定
 *
 * 用 CSS 的坐标系：+X 向右、+Y 向下、+Z 朝观察者。骰子绕原点旋转，顶点在单位球上，
 * `D20_SCALE` 把单位长度换成像素。每个面的局部坐标系：
 *   · 局部 x 轴 = 面内 `u`（指向第一个顶点）
 *   · 局部 y 轴 = 面内 `v`（= 法线 × u）
 *   · 局部 z 轴 = 面法线 `n`
 * 三个轴构成右手系，所以面的 `matrix3d` 是旋转而不是镜像。
 *
 * ## 「朝上」怎么定义
 *
 * 结果面要满足两个条件：法线 = 世界上方 `(0,-1,0)`，面内 `v` = 观察者方向 `(0,0,1)`。
 * 这样舞台后仰之后，三角形的数字是正的，而不是躺倒或镜像。
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  w: number;
  x: number;
  y: number;
  z: number;
}

export type Mat3 = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
];

/** 单位球半径 → 像素。骰子直径 = 2 × 这个值。 */
export const D20_SCALE = 150;

const PHI = (1 + Math.sqrt(5)) / 2;
const EPSILON = 1e-6;

function vec(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return vec(a.x + b.x, a.y + b.y, a.z + b.z);
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return vec(a.x - b.x, a.y - b.y, a.z - b.z);
}

function scale(a: Vec3, k: number): Vec3 {
  return vec(a.x * k, a.y * k, a.z * k);
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}

function length(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

function normalize(a: Vec3): Vec3 {
  const len = length(a);
  return len < EPSILON ? vec(0, 1, 0) : scale(a, 1 / len);
}

function distance(a: Vec3, b: Vec3): number {
  return length(sub(a, b));
}

/**
 * 正二十面体的 12 个顶点（黄金比例矩形三组）。
 * https://en.wikipedia.org/wiki/Regular_icosahedron
 */
const RAW_VERTICES: readonly Vec3[] = [
  vec(0, 1, PHI),
  vec(0, -1, PHI),
  vec(0, 1, -PHI),
  vec(0, -1, -PHI),
  vec(1, PHI, 0),
  vec(-1, PHI, 0),
  vec(1, -PHI, 0),
  vec(-1, -PHI, 0),
  vec(PHI, 0, 1),
  vec(-PHI, 0, 1),
  vec(PHI, 0, -1),
  vec(-PHI, 0, -1),
];

const VERTICES = RAW_VERTICES.map(normalize);
const EDGE = distance(VERTICES[0], VERTICES[1]);

export interface D20Face {
  /** 骰面数字 1–20。相对两面数字之和为 21。 */
  face: number;
  /** 面重心（单位球坐标，长度 < 1）。 */
  center: Vec3;
  normal: Vec3;
  u: Vec3;
  v: Vec3;
  /** 三角形外接圆半径（单位球坐标）。 */
  radius: number;
  /** 局部坐标 → 骰子坐标的 CSS matrix3d 字符串。 */
  matrix3d: string;
}

interface RawFace {
  center: Vec3;
  normal: Vec3;
  u: Vec3;
  v: Vec3;
  radius: number;
}

function buildRawFaces(): RawFace[] {
  const faces: RawFace[] = [];

  for (let i = 0; i < VERTICES.length; i += 1) {
    for (let j = i + 1; j < VERTICES.length; j += 1) {
      if (Math.abs(distance(VERTICES[i], VERTICES[j]) - EDGE) > EPSILON) continue;
      for (let k = j + 1; k < VERTICES.length; k += 1) {
        if (Math.abs(distance(VERTICES[i], VERTICES[k]) - EDGE) > EPSILON) continue;
        if (Math.abs(distance(VERTICES[j], VERTICES[k]) - EDGE) > EPSILON) continue;

        const a = VERTICES[i];
        const center = scale(add(add(a, VERTICES[j]), VERTICES[k]), 1 / 3);
        const normal = normalize(center);
        const u = normalize(sub(a, center));
        const v = cross(normal, u);
        faces.push({ center, normal, u, v, radius: distance(a, center) });
      }
    }
  }

  return faces;
}

function matrix3dForFace(face: RawFace): string {
  const { u, v, normal, center } = face;
  const t = scale(center, D20_SCALE);
  /* CSS matrix3d 是列主序：前三列是局部 x/y/z 轴的像，最后一列是平移。 */
  return [
    "matrix3d(",
    `${u.x},${u.y},${u.z},0,`,
    `${v.x},${v.y},${v.z},0,`,
    `${normal.x},${normal.y},${normal.z},0,`,
    `${t.x},${t.y},${t.z},1`,
    ")",
  ].join("");
}

/** 给 20 个面编号：相对的两面数字之和为 21（和真实 d20 一致）。 */
function numberFaces(raw: RawFace[]): D20Face[] {
  const opposites = raw.map((face, index) =>
    raw.findIndex((other, otherIndex) => otherIndex !== index && dot(face.normal, other.normal) < -0.999),
  );

  const numbers = new Array<number>(raw.length).fill(0);
  let next = 1;

  for (let index = 0; index < raw.length; index += 1) {
    if (numbers[index] !== 0) continue;
    numbers[index] = next;
    const opposite = opposites[index];
    if (opposite >= 0 && numbers[opposite] === 0) {
      numbers[opposite] = 21 - next;
    }
    next += 1;
  }

  return raw
    .map((face, index) => ({
      face: numbers[index],
      center: face.center,
      normal: face.normal,
      u: face.u,
      v: face.v,
      radius: face.radius,
      matrix3d: matrix3dForFace(face),
    }))
    .sort((a, b) => a.face - b.face);
}

export const D20_FACES: readonly D20Face[] = numberFaces(buildRawFaces());

/** 三角形面元素的边长（像素）：2 × 外接圆半径 × 缩放。 */
export const FACE_SIZE_PX = 2 * D20_FACES[0].radius * D20_SCALE;

export function faceByNumber(face: number): D20Face {
  return D20_FACES.find((item) => item.face === face) ?? D20_FACES[0];
}

const WORLD_UP = vec(0, -1, 0);
const TOWARD_VIEWER = vec(0, 0, 1);
const WORLD_RIGHT = vec(1, 0, 0);

function multiplyMat3(a: Mat3, b: Mat3): Mat3 {
  return [0, 1, 2].map((row) =>
    [0, 1, 2].map((column) =>
      a[row][0] * b[0][column] + a[row][1] * b[1][column] + a[row][2] * b[2][column],
    ),
  ) as Mat3;
}

/**
 * 让 `face` 落在结果位置的旋转矩阵：
 * 法线 → 世界上方，面内 v → 观察者方向，面内 u → 屏幕右方。
 */
export function rotationForFace(face: D20Face): Mat3 {
  const a: Mat3 = [
    [face.u.x, face.v.x, face.normal.x],
    [face.u.y, face.v.y, face.normal.y],
    [face.u.z, face.v.z, face.normal.z],
  ];
  const b: Mat3 = [
    [WORLD_RIGHT.x, TOWARD_VIEWER.x, WORLD_UP.x],
    [WORLD_RIGHT.y, TOWARD_VIEWER.y, WORLD_UP.y],
    [WORLD_RIGHT.z, TOWARD_VIEWER.z, WORLD_UP.z],
  ];
  const aTransposed: Mat3 = [
    [a[0][0], a[1][0], a[2][0]],
    [a[0][1], a[1][1], a[2][1]],
    [a[0][2], a[1][2], a[2][2]],
  ];
  return multiplyMat3(b, aTransposed);
}

export function quatNormalize(q: Quat): Quat {
  const len = Math.hypot(q.w, q.x, q.y, q.z);
  if (len < EPSILON) return { w: 1, x: 0, y: 0, z: 0 };
  return { w: q.w / len, x: q.x / len, y: q.y / len, z: q.z / len };
}

export function quatFromMat3(m: Mat3): Quat {
  const trace = m[0][0] + m[1][1] + m[2][2];
  let q: Quat;

  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    q = {
      w: 0.25 * s,
      x: (m[2][1] - m[1][2]) / s,
      y: (m[0][2] - m[2][0]) / s,
      z: (m[1][0] - m[0][1]) / s,
    };
  } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2;
    q = {
      w: (m[2][1] - m[1][2]) / s,
      x: 0.25 * s,
      y: (m[0][1] + m[1][0]) / s,
      z: (m[0][2] + m[2][0]) / s,
    };
  } else if (m[1][1] > m[2][2]) {
    const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2;
    q = {
      w: (m[0][2] - m[2][0]) / s,
      x: (m[0][1] + m[1][0]) / s,
      y: 0.25 * s,
      z: (m[1][2] + m[2][1]) / s,
    };
  } else {
    const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2;
    q = {
      w: (m[1][0] - m[0][1]) / s,
      x: (m[0][2] + m[2][0]) / s,
      y: (m[1][2] + m[2][1]) / s,
      z: 0.25 * s,
    };
  }

  return quatNormalize(q);
}

export function quatToMat3(q: Quat): Mat3 {
  const { w, x, y, z } = quatNormalize(q);
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}

/** Hamilton 乘积：`multiply(a, b)` = 先转 b，再转 a。 */
export function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

export function quatAxisAngle(axis: Vec3, angle: number): Quat {
  const unit = normalize(axis);
  const half = angle / 2;
  const sin = Math.sin(half);
  return { w: Math.cos(half), x: unit.x * sin, y: unit.y * sin, z: unit.z * sin };
}

/** 最短路径球面插值；两次投掷之间不会绕远路。 */
export function quatSlerp(from: Quat, to: Quat, t: number): Quat {
  const a = quatNormalize(from);
  let b = quatNormalize(to);
  let cos = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;

  if (cos < 0) {
    b = { w: -b.w, x: -b.x, y: -b.y, z: -b.z };
    cos = -cos;
  }

  if (cos > 0.9995) {
    return quatNormalize({
      w: a.w + (b.w - a.w) * t,
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    });
  }

  const theta = Math.acos(Math.min(1, cos));
  const sin = Math.sin(theta);
  const weightA = Math.sin((1 - t) * theta) / sin;
  const weightB = Math.sin(t * theta) / sin;

  return quatNormalize({
    w: a.w * weightA + b.w * weightB,
    x: a.x * weightA + b.x * weightB,
    y: a.y * weightA + b.y * weightB,
    z: a.z * weightA + b.z * weightB,
  });
}

/** 四元数 → CSS matrix3d（列主序）。 */
export function quatToCssMatrix(q: Quat): string {
  const m = quatToMat3(q);
  return [
    "matrix3d(",
    `${m[0][0]},${m[1][0]},${m[2][0]},0,`,
    `${m[0][1]},${m[1][1]},${m[2][1]},0,`,
    `${m[0][2]},${m[1][2]},${m[2][2]},0,`,
    "0,0,0,1)",
  ].join("");
}

/** 骰子的初始姿态：稍微侧一点，像随手放在桌上。 */
export const IDLE_QUATERNION: Quat = quatMultiply(
  quatAxisAngle(vec(0, 1, 0), (24 * Math.PI) / 180),
  quatMultiply(
    quatAxisAngle(vec(1, 0, 0), (-18 * Math.PI) / 180),
    quatAxisAngle(vec(0, 0, 1), (-8 * Math.PI) / 180),
  ),
);

/** 翻滚轴：不沿任何一个坐标轴，转起来才像在手里滚。 */
export const ROLL_AXIS: Vec3 = normalize(vec(0.42, 1, 0.28));
