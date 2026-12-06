/**
 * 2D 科研星图：20 个方向先验坐标 + 学生的 13 步探索轨迹 + 主方向下 Top 导师连线。
 *
 * 坐标与引擎完全同源（Prediger 2D，x = 器物↔人，y = 数据↔观念）；
 * 渲染层只做等比例映射，重叠导师按 mentorId 做确定性微偏移（≤0.03），
 * 不改动任何真实坐标。
 */
import type { PredigerCoord } from "../../contracts/matching-model.ts";
import { DIRECTION_MODEL_BY_ID, DIRECTION_MODELS, PREDIGER_QUADRANT_META } from "./model-config";
import { getMentorProfileById } from "./mentor-profiles";

const WIDTH = 520;
const HEIGHT = 420;
const PAD = 52;

const QUADRANT_LABELS: Array<{ corner: "tl" | "tr" | "bl" | "br"; text: string }> = [
  { corner: "tr", text: PREDIGER_QUADRANT_META.Q1_creative_app.name.replace("区", "") },
  { corner: "tl", text: PREDIGER_QUADRANT_META.Q2_hardcore_algo.name.replace("区", "") },
  { corner: "bl", text: PREDIGER_QUADRANT_META.Q3_system_infra.name.replace("区", "") },
  { corner: "br", text: PREDIGER_QUADRANT_META.Q4_product_data.name.replace("区", "") },
];

function project(coord: PredigerCoord): [number, number] {
  const x = PAD + ((coord.x + 1) / 2) * (WIDTH - PAD * 2);
  const y = HEIGHT - PAD - ((coord.y + 1) / 2) * (HEIGHT - PAD * 2);
  return [Number(x.toFixed(2)), Number(y.toFixed(2))];
}

function hashOffset(id: string): [number, number] {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index++) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const first = ((hash >>> 0) % 1000) / 1000;
  const second = ((hash >>> 10) % 1000) / 1000;
  return [(first - 0.5) * 0.06, (second - 0.5) * 0.06];
}

function labelPoint(coord: PredigerCoord): [number, number] {
  const [x, y] = project(coord);
  return [x + 7, y + 3];
}

export interface ResearchMapProps {
  trajectory: readonly PredigerCoord[];
  finalCoord: PredigerCoord;
  activeDirectionId: string;
  mentors: readonly { mentorId: string; name: string }[];
}

export function ResearchMap({ trajectory, finalCoord, activeDirectionId, mentors }: ResearchMapProps) {
  const active = DIRECTION_MODEL_BY_ID.get(activeDirectionId);
  const trajectoryPoints = trajectory.map((point) => project(point).join(",")).join(" ");
  const last = trajectory[trajectory.length - 1] ?? { x: 0, y: 0 };
  const adjusted = Math.abs(last.x - finalCoord.x) > 1e-6 || Math.abs(last.y - finalCoord.y) > 1e-6;

  const mentorPoints = mentors
    .map((mentor) => {
      const profile = getMentorProfileById(mentor.mentorId);
      if (!profile) return null;
      const jitter = hashOffset(mentor.mentorId);
      const coord = {
        x: Math.min(1, Math.max(-1, profile.prediger.x + jitter[0])),
        y: Math.min(1, Math.max(-1, profile.prediger.y + jitter[1])),
      };
      return { ...mentor, coord, position: project(coord) };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const [finalX, finalY] = project(finalCoord);

  return (
    <svg className="research-map" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="科研星图：展示 20 个方向、你的 13 步探索轨迹，以及主方向下契合度最高的导师位置">
      <rect x={PAD} y={PAD} width={WIDTH - PAD * 2} height={HEIGHT - PAD * 2} fill="none" stroke="var(--line)" />
      <line x1={WIDTH / 2} y1={PAD} x2={WIDTH / 2} y2={HEIGHT - PAD} stroke="var(--line-soft)" strokeDasharray="4 6" />
      <line x1={PAD} y1={HEIGHT / 2} x2={WIDTH - PAD} y2={HEIGHT / 2} stroke="var(--line-soft)" strokeDasharray="4 6" />

      {QUADRANT_LABELS.map(({ corner, text }) => {
        const x = corner === "tl" || corner === "bl" ? PAD + 8 : WIDTH - PAD - 8;
        const y = corner === "tl" || corner === "tr" ? PAD + 16 : HEIGHT - PAD - 8;
        return (
          <text key={corner} x={x} y={y} textAnchor={corner === "tl" || corner === "bl" ? "start" : "end"} className="research-map-quadrant">
            {text}
          </text>
        );
      })}

      {DIRECTION_MODELS.map((direction) => {
        const [x, y] = project(direction.prediger);
        const isActive = direction.id === activeDirectionId;
        return (
          <g key={direction.id}>
            <circle cx={x} cy={y} r={isActive ? 4.4 : 2.4} fill={isActive ? "var(--ink)" : "none"} stroke="var(--line-strong)" strokeWidth={1} />
            {isActive ? (
              <text x={x + 8} y={y + 4} className="research-map-label is-active">
                {direction.name}
              </text>
            ) : null}
          </g>
        );
      })}

      <polyline points={trajectoryPoints} fill="none" stroke="var(--accent-deep)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" opacity={0.85} />
      {trajectory.length > 0 ? (() => {
        const [sx, sy] = project(trajectory[0]);
        return <circle cx={sx} cy={sy} r={3} fill="var(--surface)" stroke="var(--ink)" strokeWidth={1.2} />;
      })() : null}

      {adjusted ? (
        <>
          <line x1={project(last)[0]} y1={project(last)[1]} x2={finalX} y2={finalY} stroke="var(--ink)" strokeWidth={1.2} strokeDasharray="5 4" />
          <circle cx={finalX} cy={finalY} r={5} fill="var(--accent)" stroke="var(--ink)" strokeWidth={1.4} />
        </>
      ) : (
        <circle cx={finalX} cy={finalY} r={5} fill="var(--accent)" stroke="var(--ink)" strokeWidth={1.4} />
      )}

      {mentorPoints.map((mentor) => (
        <g key={mentor.mentorId}>
          <line x1={finalX} y1={finalY} x2={mentor.position[0]} y2={mentor.position[1]} stroke="var(--ink)" strokeWidth={0.8} opacity={0.32} />
          <circle cx={mentor.position[0]} cy={mentor.position[1]} r={3.2} fill="var(--ink)" />
          <text x={labelPoint(mentor.coord)[0]} y={labelPoint(mentor.coord)[1]} className="research-map-label">
            {mentor.name}
          </text>
        </g>
      ))}

      {active ? (
        <text x={WIDTH - PAD} y={PAD - 12} textAnchor="end" className="research-map-caption">
          当前方向：{active.name}
        </text>
      ) : null}
    </svg>
  );
}
