import { coverage } from "./coverage.mjs";
import { readWeekly } from "./weekly.mjs";

// Only a private service binding. No deployment routes, DNS tokens or recipient data.
export default {
  async fetch(request, env) {
    const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
    const weekly = request.url === "https://guard.internal/v1/weekly";
    const detail = request.url === "https://guard.internal/v1/coverage";
    if (
      (!detail && !weekly && request.url !== "https://guard.internal/v1/status") ||
      request.method !== "GET" ||
      request.body
    )
      return new Response(null, { status: 404, headers });
    try {
      const now = Date.now();
      if (detail) return Response.json(await coverage(env, now), { headers });
      if (weekly) {
        const snapshot = await readWeekly(env.GUARD_DB, now);
        return snapshot ? Response.json(snapshot, { headers }) : new Response(null, { status: 503, headers });
      }
      const row = await env.GUARD_DB.prepare(
        "SELECT summary FROM guard_status WHERE singleton=1 AND observed_at BETWEEN ? AND ?"
      )
        .bind(now - 2700000, now)
        .first();
      if (row?.summary && row.summary.length <= 2048)
        return new Response(row.summary, { headers: { ...headers, "Content-Type": "application/json" } });
    } catch {
      /* Consumer hides unavailable or stale values. */
    }
    return new Response(null, { status: 503, headers });
  }
};
