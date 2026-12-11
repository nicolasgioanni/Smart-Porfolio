const recoverablePaths = new Set(["/", "/projects", "/experience", "/research", "/recommendations"]);
let recoveryClaimed = false;

export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "ChunkLoadError" || /^(?:Failed to load chunk|Loading chunk \S+ failed|Failed to fetch dynamically imported module|Failed to load module script)/i.test(error.message);
}

/** Claim one recovery only for a destination reached within this document. */
export function claimChunkRecovery(error: unknown, pathname: string, documentUrl: string): boolean {
  if (!isChunkLoadError(error) || recoveryClaimed) return false;
  try {
    const path = pathname.replace(/\/$/, "") || "/";
    const initialPath = new URL(documentUrl).pathname.replace(/\/$/, "") || "/";
    if (!recoverablePaths.has(path) || initialPath === path) return false;
    recoveryClaimed = true;
    return true;
  } catch {
    return false;
  }
}
