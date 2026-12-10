import type { ReactNode } from "react";
import { RouteNoScriptFallback } from "@/components/layout/RouteNoScriptFallback";
import { HomeNoScriptFallback } from "@/features/home/components/HomeNoScriptFallback";
import { selectHomeContent } from "@/features/home/content/selectHomeContent";
import { getPortfolioContent } from "@/lib/content/getPortfolioContent";

export default function HomeLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <RouteNoScriptFallback fallback={<HomeNoScriptFallback content={selectHomeContent(getPortfolioContent())} />}>{children}</RouteNoScriptFallback>;
}
