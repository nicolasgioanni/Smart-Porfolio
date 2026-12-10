import type { SkillGroup } from "@/content/types";
import { PortfolioCard } from "@/components/portfolio/shared/PortfolioCard";
import { PortfolioSkillShowcase } from "@/features/skills/components/PortfolioSkillShowcase";

function formatCategory(category: string): string {
  return category
    .replaceAll("_", " ")
    .split(" ")
    .filter(Boolean)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(" ");
}

export function SkillsGroup({ compact = false, group, staticContent = false }: { compact?: boolean; group: SkillGroup; staticContent?: boolean }) {
  return (
    <PortfolioCard
      as="section"
      className={["skills-group", compact ? "skills-group--compact" : null, staticContent ? "skills-group--static" : null].filter(Boolean).join(" ")}
      variant="summary"
    >
      <h3 className="skills-group__title">{formatCategory(group.category)}</h3>
      {staticContent ? (
        group.skills.map((skill) => skill.summary?.trim() && skill.proficiency?.trim() && skill.whereUsed?.trim() ? (
          <details key={skill.id}>
            <summary>{skill.name}</summary>
            <p>Proficiency · {skill.proficiency}</p>
            <p>{skill.summary}</p>
            <p>{skill.whereUsed}</p>
          </details>
        ) : <span className="skill-badge" key={skill.id}>{skill.name}</span>)
      ) : <PortfolioSkillShowcase category={formatCategory(group.category)} skills={group.skills} />}
    </PortfolioCard>
  );
}
