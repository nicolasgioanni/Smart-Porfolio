"use client";

import { useEffect } from "react";
import { claimChunkRecovery, isChunkLoadError } from "@/components/layout/chunkRecovery";

export default function RouteError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    const documentUrl = performance.getEntriesByType("navigation")[0]?.name;
    if (documentUrl && claimChunkRecovery(error, location.pathname, documentUrl)) {
      location.replace(location.href);
    }
  }, [error]);

  if (!isChunkLoadError(error)) throw error;

  return <p>Unable to load this page. <a href={typeof location === "undefined" ? "/" : location.href}>Open the page again</a>.</p>;
}
