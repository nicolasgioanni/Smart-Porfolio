import type { ReactNode } from "react";
import { NativeRouteFallback } from "@/components/layout/NativeRouteFallback";
import { HomepageStructuredData } from "@/components/seo/HomepageStructuredData";
import { HomeNoScriptFallback } from "@/features/home/components/HomeNoScriptFallback";
import { selectHomeContent } from "@/features/home/content/selectHomeContent";
import { getPortfolioContent } from "@/lib/content/getPortfolioContent";

export default function HomeLayout({ children }: Readonly<{ children: ReactNode }>) {
  const content = getPortfolioContent();
  return (
    <>
      <HomepageStructuredData content={content} />
      <NativeRouteFallback fallback={<HomeNoScriptFallback content={selectHomeContent(content)} />}>
        {children}
      </NativeRouteFallback>
    </>
  );
}
