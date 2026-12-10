import type { ReactNode } from "react";
import { RouteNoScriptFallback } from "@/components/layout/RouteNoScriptFallback";
import { EmptyState } from "@/components/portfolio/shared/EmptyState";
import { FeaturedGrid } from "@/components/portfolio/shared/FeaturedGrid";
import { PageContainer } from "@/components/layout/PageContainer";
import { RecommendationCard } from "@/features/recommendations/components/RecommendationCard";
import { selectRecommendationDetailContent } from "@/features/recommendations/content/selectRecommendationContent";
import { getPortfolioContent } from "@/lib/content/getPortfolioContent";
import { routeHeaderContent } from "@/lib/content/routeHeaderContent";

export default function RecommendationsLayout({ children }: Readonly<{ children: ReactNode }>) {
  const header = routeHeaderContent["/recommendations"];
  const items = selectRecommendationDetailContent(getPortfolioContent());
  const fallback = (
    <PageContainer title={header.title} description={header.description} introVariant="panel" className="page-container--recommendations" motionEnabled={false}>
      {items.length ? (
        <FeaturedGrid columns="two" itemCount={items.length}>
          {items.map((item) => <RecommendationCard key={item.id} item={item} staticContent />)}
        </FeaturedGrid>
      ) : <EmptyState message="Professional recommendations will appear here when content is available." title="No recommendations yet" />}
    </PageContainer>
  );
  return <RouteNoScriptFallback fallback={fallback}>{children}</RouteNoScriptFallback>;
}
