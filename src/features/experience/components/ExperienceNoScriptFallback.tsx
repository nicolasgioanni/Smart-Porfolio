"use client";

import type { ExperienceItem } from "@/content/types";
import { SmartLink } from "@/components/navigation/SmartLink";
import { PageContainer } from "@/components/layout/PageContainer";
import { EmptyState } from "@/components/portfolio/shared/EmptyState";
import { StaticNarrative } from "@/components/portfolio/shared/StaticNarrative";
import { ExperienceDuration } from "@/features/experience/components/ExperienceDuration";
import { getExperienceModeContent } from "@/features/experience/content/experienceNarratives";
import { formatProfileOverviewDateRange } from "@/lib/formatting/profileContent";
import { routeHeaderContent } from "@/lib/content/routeHeaderContent";

export function ExperienceNoScriptFallback({ items, summary }: { items: ExperienceItem[]; summary: string }) {
  return (
    <PageContainer title={routeHeaderContent["/experience"].title} description={summary} className="page-container--experience" introVariant="panel" motionEnabled={false}>
      <div className="experience-showcase__roles">
        {items.length === 0 ? <EmptyState message="Experience entries will appear here when content is available." /> : null}
        {items.map((item) => {
          const dateLabel = formatProfileOverviewDateRange(item.startDate, item.endDate);
          const initials = item.organization.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
          return (
            <article className="glass-surface glass-surface--default experience-card" key={item.id}>
              <header className="experience-card__header">
                <div className="experience-card__mark">
                  {item.organizationLogo ? (
                    <img alt="" aria-hidden="true" className="experience-card__logo" src={item.organizationLogo} width="64" height="64" />
                  ) : <span aria-hidden="true" className="experience-card__initials">{initials}</span>}
                </div>
                <div className="experience-card__identity">
                  <p className="experience-card__organization">{item.organization}</p>
                  <h2 className="experience-card__title">{item.title}</h2>
                  <div className="experience-card__metadata">
                    {dateLabel ? <p className="experience-card__metadata-line">{dateLabel}<ExperienceDuration startDate={item.startDate} endDate={item.endDate} /></p> : null}
                    {item.location ? <p className="experience-card__metadata-line">{item.location}</p> : null}
                  </div>
                </div>
              </header>
              <StaticNarrative title="Overview" content={getExperienceModeContent(item, "overview")} />
              <StaticNarrative title="Technical" content={getExperienceModeContent(item, "technical")} />
              {item.links.length ? (
                <div aria-label={`${item.title} resources`} className="experience-card__resources" role="group">
                  {item.links.map((link) => (
                    <SmartLink className="experience-card__resource" key={`${link.label}-${link.url}`} href={link.url}>{link.label}</SmartLink>
                  ))}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </PageContainer>
  );
}
