/**
 * 脱敏导师增强画像数据加载与检索辅助（纯静态只读，不含隐私/电话原文）。
 */
import rawDataset from "../../../data/szu-mentor-profiles.json" with { type: "json" };
import type {
  EnrichedMentorDataset,
  EnrichedMentorProfile,
} from "../../contracts/matching-model.ts";

export const MENTOR_PROFILE_DATASET: EnrichedMentorDataset =
  rawDataset as unknown as EnrichedMentorDataset;

export const ALL_MENTOR_PROFILES: readonly EnrichedMentorProfile[] =
  MENTOR_PROFILE_DATASET.profiles;

export const MENTOR_PROFILE_BY_ID: ReadonlyMap<string, EnrichedMentorProfile> = new Map(
  ALL_MENTOR_PROFILES.map((profile) => [profile.mentorId, profile]),
);

export function getMentorProfileById(mentorId: string): EnrichedMentorProfile | undefined {
  return MENTOR_PROFILE_BY_ID.get(mentorId);
}
