import { assessHeaders, runChecks } from "../posture/check.mjs";
import { parseContentVersion } from "../writeContentVersion.mjs";

// Kept in sync with src/lib/routing/siteRoutes.ts by the focused test.
const routes = Object.freeze({
  home: "/",
  experience: "/experience",
  research: "/research",
  projects: "/projects",
  recommendations: "/recommendations",
  resume: "/resume",
  contact: "/contact",
  "contact-terms": "/contact-terms",
  terms: "/terms",
  privacy: "/privacy",
  security: "/security"
});
const deadline = 8000;
const statuses = new Set(["pass", "fail", "unavailable"]);
const publicChecks = ["apex", "production-pages", "develop-preview"]
  .flatMap((label) => [
    `${label}-static`,
    `${label}-static-headers`,
    `${label}-identity`,
    `${label}-schema-v2`,
    `${label}-identity-cache`,
    ...["contact", "contact-verify"].flatMap((endpoint) =>
      ["get", "head"].flatMap((method) => [`${label}-${endpoint}-${method}`, `${label}-${endpoint}-${method}-headers`])
    )
  ])
  .concat(["www-redirect", "www-redirect-hsts"]);
const identityCheck = "production-identity-consistency";
export const siteNames = Object.freeze([
  ...publicChecks,
  identityCheck,
  ...Object.keys(routes).flatMap((route) => ["status", "content-type", "headers"].map((kind) => `route-${route}-${kind}`))
]);

async function observeRoute(name, pathname, fetcher) {
  const start = performance.now();
  const controller = new AbortController();
  let timer;
  let response;
  let expired = false;
  const request = (async () => {
    response = await fetcher(`https://nicolasmgioanni.dev${pathname}`, {
      method: "HEAD",
      redirect: "manual",
      signal: controller.signal,
      headers: { "User-Agent": "smart-portfolio-posture-check", "Cache-Control": "no-cache", Pragma: "no-cache" }
    });
    if (expired) {
      void response.body?.cancel().catch(() => {});
      throw new Error("Deadline");
    }
    return response;
  })();
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      controller.abort();
      reject(new Error("Deadline"));
    }, deadline);
  });
  let status = "unavailable",
    contentType = "unavailable",
    headers = "unavailable";
  try {
    const result = await Promise.race([request, limit]);
    status = result.status === 200 ? "pass" : "fail";
    contentType = /^text\/html\b/i.test(result.headers.get("content-type") ?? "") ? "pass" : "fail";
    headers = assessHeaders(Object.fromEntries(result.headers));
  } catch {
    // A malformed response is unavailable, never partial evidence of a pass.
    status = "unavailable";
    contentType = "unavailable";
    headers = "unavailable";
  } finally {
    clearTimeout(timer);
    try {
      void response?.body?.cancel().catch(() => {});
    } catch {
      /* best effort */
    }
    void request.catch(() => {});
  }
  return [
    { check: `route-${name}-status`, status, durationMs: Math.max(0, Math.round(performance.now() - start)) },
    { check: `route-${name}-content-type`, status: contentType },
    { check: `route-${name}-headers`, status: headers }
  ];
}

function compareProductionIdentities(evidence) {
  try {
    const values = ["apex-identity", "production-pages-identity"].map((check) => {
      const response = evidence.find((entry) => entry.check === check)?.response;
      if (response?.status !== 200 || !/^application\/json\b/i.test(response.headers["content-type"] ?? "")) throw Error();
      const value = parseContentVersion(JSON.parse(response.body));
      if (value.schemaVersion !== 2 || value.target !== "production") throw Error();
      return value;
    });
    const [apex, production] = values;
    const keys = ["commitSha", "contentHash", "publicBuildInputDigest"];
    return keys.every((key) => apex[key] === production[key]) &&
      ["kind", "runId", "runNumber", "attempt"].every((key) => apex.producer[key] === production.producer[key])
      ? "pass"
      : "fail";
  } catch {
    return "unavailable";
  }
}

/** Public observations only: fixed targets, no credentials, response data or errors in output. */
export async function observeSite({ fetcher = fetch } = {}) {
  const [posture, routeResults] = await Promise.all([
    runChecks({ fetcher, publicOnly: true }).catch(() => ({ findings: [] })),
    Promise.all(Object.entries(routes).map(([name, pathname]) => observeRoute(name, pathname, fetcher)))
  ]);
  const findings = new Map(posture.findings.map(({ check, status }) => [check, status]));
  return [
    ...publicChecks.map((check) => ({ check, status: statuses.has(findings.get(check)) ? findings.get(check) : "unavailable" })),
    { check: identityCheck, status: compareProductionIdentities(posture.evidence) },
    ...routeResults.flat()
  ];
}
