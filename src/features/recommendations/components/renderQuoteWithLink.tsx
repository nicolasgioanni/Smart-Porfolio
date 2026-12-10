import type { ReactNode } from "react";
import { SmartLink } from "@/components/navigation/SmartLink";
import type { PortfolioContentLink } from "@/content/types";

export function renderQuoteWithLink(quote: string, link: PortfolioContentLink | undefined, start = 0, end = quote.length): ReactNode {
  const visibleText = quote.slice(start, end);
  if (!link?.label) return visibleText;

  const linkStart = quote.indexOf(link.label);

  const linkEnd = linkStart + link.label.length;
  if (linkStart < 0 || linkStart !== quote.lastIndexOf(link.label) || linkEnd <= start || linkStart >= end) return visibleText;
  const visibleLinkStart = Math.max(start, linkStart);
  const visibleLinkEnd = Math.min(end, linkEnd);

  return (
    <>
      {quote.slice(start, visibleLinkStart)}
      <SmartLink className="recommendation-expandable__inline-link" href={link.url}>
        {quote.slice(visibleLinkStart, visibleLinkEnd)}
      </SmartLink>
      {quote.slice(visibleLinkEnd, end)}
    </>
  );
}
