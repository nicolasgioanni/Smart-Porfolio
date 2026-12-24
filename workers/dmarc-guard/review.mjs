import { dmarc, observeDns } from "../../scripts/observability/dns.mjs";
import { completedUtcWeeks, reviewPostmark } from "../../scripts/observability/postmark.mjs";

const outcome = (status) => ({ status, cleanWeeks: 0 });

// This aggregate signal is not sufficient authority for a DNS write: the
// controller independently requires private sender/selector evidence.
export async function reviewReports({ record, token, now, fetcher = fetch, history, onObservation } = {}) {
  if (
    !Number.isSafeInteger(now) ||
    now < 0 ||
    !Number.isFinite(new Date(now).getTime()) ||
    typeof fetcher !== "function"
  )
    return outcome("unavailable");
  if (
    !record ||
    typeof record !== "object" ||
    Array.isArray(record) ||
    typeof record.content !== "string" ||
    record.content.length > 4096 ||
    !Number.isSafeInteger(record.modifiedAt) ||
    record.modifiedAt < 0 ||
    record.modifiedAt > now
  )
    return outcome("unavailable");
  const windows = completedUtcWeeks(new Date(now));
  if (!windows || windows.some((window) => window.some((point) => !Number.isFinite(point))))
    return outcome("unavailable");
  const content =
    record.content.startsWith('"') && record.content.endsWith('"') ? record.content.slice(1, -1) : record.content;
  const parsed = dmarc([content]);
  if (!parsed || parsed.policy !== record.policy || parsed.reportingUri !== record.reportingUri)
    return outcome("investigate");
  if (typeof token !== "string" || !token.trim() || token.length > 256 || /[\r\n]/.test(token))
    return outcome("unconfigured");
  try {
    // Fixed query sets use 12 DNS calls. The second cap includes subscription,
    // all list pages and details; a rejected excess cannot produce a partial pass.
    let calls = 0;
    const dnsFetcher = (...args) => {
      if (++calls > 12) throw Error();
      return fetcher(...args);
    };
    const dns = await observeDns({ fetcher: dnsFetcher });
    onObservation?.(dns);
    if (dns.findings.length !== 6 || dns.findings.some(({ status }) => status === "unavailable"))
      return outcome("unavailable");
    if (
      dns.findings.some(({ status }) => status !== "pass") ||
      dns.policy !== record.policy ||
      dns.reportingUri !== record.reportingUri
    )
      return outcome("investigate");
    let postmarkCalls = 0;
    const postmarkFetcher = (...args) => {
      if (++postmarkCalls > 18) throw Error();
      return fetcher(...args);
    };
    const review =
      history ??
      (await reviewPostmark({
        token,
        fetcher: postmarkFetcher,
        now: new Date(now),
        policy: record.policy,
        reportingUri: record.reportingUri,
        redirect: "manual"
      }));
    // Even clean aggregate reports cannot establish two weeks under a policy
    // whose Cloudflare record changed during the reviewed interval.
    if (
      review.status !== "investigate" &&
      record.modifiedAt > windows[0][0] &&
      (review.status === "review" || review.status === "insufficient")
    )
      return outcome("insufficient");
    return review;
  } catch {
    return outcome("unavailable");
  }
}
