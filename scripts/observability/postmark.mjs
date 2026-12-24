import { getJson } from "./http.mjs";

// Postmark Free DMARC JSON omits the DKIM selector and published policy history.
// A review result is only an aggregate signal for a human, never an instruction
// to change DNS or proof that all legitimate sending paths have been observed.
const ORIGIN = "https://dmarc.postmarkapp.com";
const DOMAIN = "mail.nicolasmgioanni.dev";
const WEEK = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 1024 * 1024;
const MAX_PAGES = 10;
const MAX_REPORTS = 200;
const DEADLINE = 5000;
const outcome = (status, cleanWeeks = 0) => ({ status, cleanWeeks });
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const id = (value) => Number.isSafeInteger(value) && value > 0;
function date(value) {
  // Date.parse normalizes impossible dates (for example February 30).
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.000)?Z$/.test(value)) return NaN;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 19) !== value.slice(0, 19)) return NaN;
  return timestamp;
}

export function getPostmarkJson(path, token, fetcher, redirect) {
  return getJson({
    url: `${ORIGIN}${path}`,
    fetcher,
    headers: { Accept: "application/json", "X-Api-Token": token },
    redirect,
    maxBytes: MAX_BYTES,
    timeout: DEADLINE,
    contentType: /^application\/json(?:\s*;|\s*$)/i,
    acceptResponse: (response) => response.status >= 200 && response.status < 300 && (!response.url || response.url.startsWith(`${ORIGIN}/`))
  });
}

export function reportPeriod(report) {
  const begin = date(report.date_range_begin);
  const end = date(report.date_range_end);
  // DMARC ends are inclusive to the second. Reject excessive or inverted spans.
  if (!Number.isFinite(begin) || !Number.isFinite(end) || end < begin || end - begin > WEEK) return null;
  return [begin, end + 1000];
}

export function inspectRow(row) {
  if (
    !object(row) ||
    !Number.isSafeInteger(row.count) ||
    row.count <= 0 ||
    typeof row.header_from !== "string" ||
    !["pass", "fail"].includes(row.policy_evaluated_dkim) ||
    !["pass", "fail"].includes(row.policy_evaluated_spf) ||
    !["none", "quarantine", "reject"].includes(row.policy_evaluated_disposition)
  )
    return "unknown";
  // The API can omit raw DKIM/SPF fields on a policy failure. The evaluated
  // failure or adverse disposition is itself a signal for investigation.
  if (
    row.header_from.toLowerCase() !== DOMAIN ||
    row.policy_evaluated_dkim === "fail" ||
    row.policy_evaluated_spf === "fail" ||
    row.policy_evaluated_disposition !== "none"
  )
    return "suspect";
  if (
    typeof row.dkim_result !== "string" ||
    typeof row.dkim_domain !== "string" ||
    typeof row.spf_result !== "string" ||
    typeof row.spf_domain !== "string" ||
    ("dkim_selector" in row && typeof row.dkim_selector !== "string")
  )
    return "unknown";
  if (
    row.dkim_result !== "pass" ||
    row.dkim_domain.toLowerCase() !== DOMAIN ||
    row.spf_result !== "pass" ||
    row.spf_domain.toLowerCase() !== `send.${DOMAIN}` ||
    ("dkim_selector" in row && row.dkim_selector !== "resend")
  )
    return "suspect";
  return "clean";
}

export function covered(intervals, start, end) {
  let cursor = start;
  for (const [begin, finish] of intervals.sort((a, b) => a[0] - b[0])) {
    if (begin > cursor) return false;
    cursor = Math.max(cursor, finish);
    if (cursor >= end) return true;
  }
  return false;
}

// Completed Monday-to-Monday UTC windows, with exclusive end boundaries.
export function completedUtcWeeks(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const end = monday.getTime();
  return [
    [end - 2 * WEEK, end - WEEK],
    [end - WEEK, end]
  ];
}

export async function reviewPostmark({ token, fetcher = fetch, now = new Date(), policy, reportingUri, redirect = "error" } = {}) {
  if (
    typeof token !== "string" ||
    !token.trim() ||
    token.length > 256 ||
    /[\r\n]/.test(token) ||
    !["none", "quarantine", "reject"].includes(policy) ||
    typeof reportingUri !== "string" ||
    !/^mailto:re\+[A-Za-z0-9_-]+@dmarc\.postmarkapp\.com$/i.test(reportingUri)
  )
    return outcome("unconfigured");
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || typeof fetcher !== "function" ||
      !["error", "manual"].includes(redirect)) return outcome("unavailable");
  const windows = completedUtcWeeks(now);
  const start = windows[0][0];
  const end = windows[1][1];
  try {
    const subscription = await getPostmarkJson("/records/my", token, fetcher, redirect);
    if (
      !object(subscription) ||
      typeof subscription.domain !== "string" ||
      subscription.domain.toLowerCase() !== DOMAIN ||
      subscription.reporting_uri !== reportingUri
    )
      return outcome("unconfigured");
    const entries = [];
    const ids = new Set();
    const reportKeys = new Set();
    let after;
    let total;
    for (let page = 0; page < MAX_PAGES; page++) {
      const query = new URLSearchParams({ from_date: new Date(start).toISOString().slice(0, 10), limit: "50" });
      if (after !== undefined) query.set("after", String(after));
      const result = await getPostmarkJson(`/records/my/reports?${query}`, token, fetcher, redirect);
      if (
        !object(result) ||
        !object(result.meta) ||
        !Array.isArray(result.entries) ||
        result.entries.length > 50 ||
        !Number.isSafeInteger(result.meta.total) ||
        result.meta.total < 0 ||
        result.meta.total > MAX_REPORTS ||
        (total !== undefined && result.meta.total !== total)
      )
        return outcome("insufficient");
      total = result.meta.total;
      for (const entry of result.entries) {
        if (
          !object(entry) ||
          !id(entry.id) ||
          ids.has(entry.id) ||
          typeof entry.external_id !== "string" ||
          !entry.external_id ||
          entry.external_id.length > 512 ||
          typeof entry.organization_name !== "string" ||
          !entry.organization_name ||
          entry.organization_name.length > 512
        )
          return outcome("insufficient");
        const key = JSON.stringify([entry.organization_name.toLowerCase(), entry.external_id]);
        if (reportKeys.has(key)) return outcome("insufficient");
        ids.add(entry.id);
        reportKeys.add(key);
        entries.push(entry);
      }
      if (entries.length > total || entries.length > MAX_REPORTS) return outcome("insufficient");
      if (result.meta.next == null) {
        if (entries.length !== total) return outcome("insufficient");
        break;
      }
      if (
        !id(result.meta.next) ||
        (after !== undefined && result.meta.next <= after) ||
        result.entries.length === 0 ||
        page === MAX_PAGES - 1
      )
        return outcome("insufficient");
      after = result.meta.next;
    }
    const weeks = [
      { intervals: [], traffic: false, unknown: false },
      { intervals: [], traffic: false, unknown: false }
    ];
    let suspect = false;
    const periodsByOrganization = new Map();
    for (const entry of entries) {
      if (entry.domain !== DOMAIN) return outcome("insufficient");
      const period = reportPeriod(entry);
      if (!period) return outcome("insufficient");
      if (period[1] <= start || period[0] >= end) continue;
      const report = await getPostmarkJson(`/records/my/reports/${entry.id}`, token, fetcher, redirect);
      if (
        !object(report) ||
        report.id !== entry.id ||
        report.domain !== DOMAIN ||
        report.date_range_begin !== entry.date_range_begin ||
        report.date_range_end !== entry.date_range_end ||
        report.external_id !== entry.external_id ||
        report.organization_name !== entry.organization_name ||
        !Array.isArray(report.records) ||
        report.records.length > 10000
      )
        return outcome("insufficient");
      const affected = weeks.filter((_, i) => period[0] < start + (i + 1) * WEEK && period[1] > start + i * WEEK);
      const organization = entry.organization_name.toLowerCase();
      const previousPeriods = periodsByOrganization.get(organization) ?? [];
      for (const previous of previousPeriods) {
        const overlapStart = Math.max(period[0], previous[0]);
        const overlapEnd = Math.min(period[1], previous[1]);
        if (overlapStart < overlapEnd) {
          for (let i = 0; i < weeks.length; i++) {
            if (overlapStart < start + (i + 1) * WEEK && overlapEnd > start + i * WEEK) weeks[i].unknown = true;
          }
        }
      }
      previousPeriods.push(period);
      periodsByOrganization.set(organization, previousPeriods);
      // A report spanning a week boundary cannot attribute traffic to either week,
      // but suspicious rows still need investigation.
      const weekIndex = weeks.indexOf(affected[0]);
      const whollyInside =
        affected.length === 1 && period[0] >= start + weekIndex * WEEK && period[1] <= start + (weekIndex + 1) * WEEK;
      if (!whollyInside || report.records.length === 0) for (const week of affected) week.unknown = true;
      else affected[0].intervals.push(period);
      for (const row of report.records) {
        const state = inspectRow(row);
        if (state === "suspect") suspect = true;
        if (state === "unknown") for (const week of affected) week.unknown = true;
        if (state === "clean" && whollyInside) affected[0].traffic = true;
      }
    }
    const cleanWeeks = weeks.filter(
      (week, i) => !week.unknown && week.traffic && covered(week.intervals, start + i * WEEK, start + (i + 1) * WEEK)
    ).length;
    if (suspect) return outcome("investigate", 0);
    return outcome(cleanWeeks === 2 ? "review" : "insufficient", cleanWeeks);
  } catch {
    return outcome("unavailable");
  }
}
