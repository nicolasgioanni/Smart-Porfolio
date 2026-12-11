import type { ReactNode } from "react";
import { NativeRouteFallback } from "@/components/layout/NativeRouteFallback";
import { ResearchNoScriptFallback } from "@/features/research/components/ResearchNoScriptFallback";
import { selectResearchDetailContent } from "@/features/research/content/selectResearchDetailContent";
import { getPortfolioContent } from "@/lib/content/getPortfolioContent";

export default function ResearchLayout({ children }: Readonly<{ children: ReactNode }>) {
  const content = getPortfolioContent();

  return (
    <NativeRouteFallback fallback={<ResearchNoScriptFallback items={selectResearchDetailContent(content)} />}>
      {children}
    </NativeRouteFallback>
  );
}
