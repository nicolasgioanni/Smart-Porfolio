import type { ReactNode } from "react";
import { ResearchNoScriptRouteGate } from "@/components/layout/ResearchNoScriptRouteGate";
import { ResearchNoScriptFallback } from "@/features/research/components/ResearchNoScriptFallback";
import { selectResearchDetailContent } from "@/features/research/content/selectResearchDetailContent";
import { getPortfolioContent } from "@/lib/content/getPortfolioContent";

export default function ResearchLayout({ children }: Readonly<{ children: ReactNode }>) {
  const content = getPortfolioContent();

  return (
    <ResearchNoScriptRouteGate fallback={<ResearchNoScriptFallback items={selectResearchDetailContent(content)} />}>
      {children}
    </ResearchNoScriptRouteGate>
  );
}
