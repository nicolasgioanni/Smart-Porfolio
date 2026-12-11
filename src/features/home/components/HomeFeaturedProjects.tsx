import type { ProjectItem } from "@/content/types";
import { EmptyState } from "@/components/portfolio/shared/EmptyState";
import { FeaturedGrid } from "@/components/portfolio/shared/FeaturedGrid";
import { HomeProjectCard } from "@/features/home/components/HomeProjectCard";

export function HomeFeaturedProjects({ items, staticContent = false }: { items: ProjectItem[]; staticContent?: boolean }) {
  if (items.length === 0) {
    return <EmptyState message="Project highlights will appear here when content is available." />;
  }

  return (
    <FeaturedGrid columns="three" itemCount={items.length}>
      {items.map((item) => (
        <HomeProjectCard item={item} key={item.id} staticContent={staticContent} />
      ))}
    </FeaturedGrid>
  );
}
