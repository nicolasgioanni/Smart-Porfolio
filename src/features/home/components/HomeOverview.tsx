import type { HomePortfolioContent } from "@/content/types";
import type { ReactNode } from "react";
import { HomeEducationSummary } from "@/features/home/components/HomeEducationSummary";
import { HomeFeaturedExperience } from "@/features/home/components/HomeFeaturedExperience";
import { HomeFeaturedResearch } from "@/features/home/components/HomeFeaturedResearch";
import { HomeOverviewSection } from "@/features/home/components/HomeOverviewSection";
import { HomeRecommendations } from "@/features/home/components/HomeRecommendations";
import { HomeSkillsSnapshot } from "@/features/home/components/HomeSkillsSnapshot";
import { RecommendationCard } from "@/features/recommendations/components/RecommendationCard";
import { EmptyState } from "@/components/portfolio/shared/EmptyState";
import { PortfolioHero } from "@/features/home/components/PortfolioHero";

type HomeOverviewProps = {
  content: HomePortfolioContent;
  projectHighlights: ReactNode;
  staticContent?: boolean;
};

export function HomeOverview({ content, projectHighlights, staticContent = false }: HomeOverviewProps) {
  const motionEnabled = !staticContent && content.siteSettings.enableScrollMotion;
  const showRecommendations =
    content.siteSettings.enableRecommendations !== false &&
    (content.recommendations.length > 0 || content.siteSettings.showEmptyRecommendations === true);

  return (
    <div className="page-container page-container--home">
      <PortfolioHero
        links={content.links}
        motionEnabled={motionEnabled}
        overview={content.profileOverview}
        profile={content.profile}
      />

      <div className="home-overview-grid" aria-label="Portfolio overview">
        <HomeOverviewSection
          actionAriaLabel="View Experience"
          actionVariant="button"
          href="/experience"
          linkLabel="View"
          motionEnabled={motionEnabled}
          title="Experience"
        >
          <HomeFeaturedExperience items={content.experience} />
        </HomeOverviewSection>

        <HomeOverviewSection
          motionEnabled={motionEnabled}
          title="Education"
        >
          <HomeEducationSummary items={content.education} staticContent={staticContent} />
        </HomeOverviewSection>

        <HomeOverviewSection
          actionAriaLabel="View Research"
          actionVariant="button"
          href="/research"
          linkLabel="View"
          motionEnabled={motionEnabled}
          title="Research"
          wide
        >
          <HomeFeaturedResearch items={content.research} />
        </HomeOverviewSection>

        <HomeOverviewSection
          actionAriaLabel="View Projects"
          actionVariant="button"
          href="/projects"
          linkLabel="View"
          motionEnabled={motionEnabled}
          title="Projects"
          wide
        >
          {projectHighlights}
        </HomeOverviewSection>

        <HomeOverviewSection
          className="home-section--skills"
          motionEnabled={motionEnabled}
          title="Skills"
          wide
        >
          <HomeSkillsSnapshot skillGroups={content.skillGroups} staticContent={staticContent} />
        </HomeOverviewSection>

        {showRecommendations ? (
          <HomeOverviewSection
            actionAriaLabel="View Recommendations"
            actionVariant="button"
            className="home-section--recommendations"
            href="/recommendations"
            linkLabel="View"
            motionEnabled={motionEnabled}
            title="Recommendations"
            wide
          >
            {staticContent ? (
              content.recommendations.length ? (
                <div className="home-recommendations">
                  <div className="home-recommendations__grid">
                    {content.recommendations.map((item) => (
                      <RecommendationCard key={item.id} item={item} variant="summary" staticContent />
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyState message="Professional recommendations will appear here when content is available." title="No recommendations yet" />
              )
            ) : <HomeRecommendations items={content.recommendations} showAction={false} />}
          </HomeOverviewSection>
        ) : null}
      </div>
    </div>
  );
}
