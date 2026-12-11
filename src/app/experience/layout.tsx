import type { ReactNode } from "react";
import { NativeRouteFallback } from "@/components/layout/NativeRouteFallback";
import { ExperienceNoScriptFallback } from "@/features/experience/components/ExperienceNoScriptFallback";
import { selectExperienceDetailContent } from "@/features/experience/content/selectExperienceDetailContent";
import { getPortfolioContent } from "@/lib/content/getPortfolioContent";
import { resolveRouteHeaderContent, routeHeaderContent } from "@/lib/content/routeHeaderContent";

export default function ExperienceLayout({ children }: Readonly<{ children: ReactNode }>) {
  const content = getPortfolioContent();
  const summary = resolveRouteHeaderContent("/experience", content)?.description ?? routeHeaderContent["/experience"].description;
  return <NativeRouteFallback fallback={<ExperienceNoScriptFallback items={selectExperienceDetailContent(content)} summary={summary} />}>{children}</NativeRouteFallback>;
}
