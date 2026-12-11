import type { HomePortfolioContent } from "@/content/types";
import { HomeOverview } from "@/features/home/components/HomeOverview";
import { HomeFeaturedProjects } from "@/features/home/components/HomeFeaturedProjects";

export function HomeNoScriptFallback({ content }: { content: HomePortfolioContent }) {
  return <HomeOverview content={content} projectHighlights={<HomeFeaturedProjects items={content.projects} staticContent />} staticContent />;
}
