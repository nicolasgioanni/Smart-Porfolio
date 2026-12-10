import type { SkillGroup } from "@/content/types";
import { SkillsCloud } from "@/features/skills/components/SkillsCloud";

export function HomeSkillsSnapshot({ skillGroups, staticContent = false }: { skillGroups: SkillGroup[]; staticContent?: boolean }) {
  return <SkillsCloud compact groups={skillGroups} staticContent={staticContent} />;
}
