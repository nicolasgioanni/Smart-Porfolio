import { dmarc } from "../../scripts/observability/dns.mjs";
import {
  completedUtcWeeks,
  covered,
  getPostmarkJson,
  inspectRow,
  reportPeriod
} from "../../scripts/observability/postmark.mjs";
import { hashRecord } from "./identity.mjs";

const DAY = 86400000;
const WEEK = 7 * DAY;
const INTERVAL = 6 * 60 * 60 * 1000;
// A completed sweep must be at most 24 hours old; a longer collection gap
// discards history, since Postmark Free may have already expired reports.
const FRESH = DAY;
const LEASE = 5 * 60 * 1000;
const MAX_REPORTS = 200;
const MAX_STORED = 400;
const DETAILS = 8;
const DOMAIN = "mail.nicolasmgioanni.dev";
const result = (status, cleanWeeks = 0) => ({ status, cleanWeeks });
const obj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const positiveId = (v) => Number.isSafeInteger(v) && v > 0;
const validNow = (now) => Number.isSafeInteger(now) && now >= 0 && Number.isFinite(new Date(now).getTime());
async function digest(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), (v) =>
    v.toString(16).padStart(2, "0")
  ).join("");
}
function validRecord(record, now) {
  if (
    !obj(record) ||
    typeof record.content !== "string" ||
    record.content.length > 4096 ||
    !Number.isSafeInteger(record.modifiedAt) ||
    record.modifiedAt < 0 ||
    record.modifiedAt > now
  )
    return "unavailable";
  const content =
    record.content.startsWith('"') && record.content.endsWith('"') ? record.content.slice(1, -1) : record.content;
  const parsed = dmarc([content]);
  if (!parsed || parsed.policy !== record.policy || parsed.reportingUri !== record.reportingUri) return "investigate";
  return null;
}
function validData(data) {
  return (
    obj(data) &&
    data.version === 1 &&
    typeof data.record === "string" &&
    Number.isSafeInteger(data.modifiedAt) &&
    Number.isSafeInteger(data.completed) &&
    data.completed >= 0 &&
    Number.isSafeInteger(data.since) &&
    data.since >= 0 &&
    Array.isArray(data.reports) &&
    data.reports.length <= MAX_STORED &&
    data.reports.every(
      (r) =>
        obj(r) &&
        /^[a-f0-9]{64}$/.test(r.key) &&
        /^[a-f0-9]{64}$/.test(r.org) &&
        /^[a-f0-9]{64}$/.test(r.entry) &&
        /^[a-f0-9]{64}$/.test(r.provider) &&
        Number.isSafeInteger(r.begin) &&
        Number.isSafeInteger(r.end) &&
        r.end > r.begin &&
        r.end - r.begin <= WEEK + 1000 &&
        ["clean", "unknown", "suspect"].includes(r.state)
    ) &&
    (data.pending === null ||
      (obj(data.pending) &&
        /^[a-f0-9]{64}$/.test(data.pending.list) &&
        Number.isSafeInteger(data.pending.offset) &&
        data.pending.offset >= 0 &&
        data.pending.offset <= MAX_REPORTS &&
        Number.isSafeInteger(data.pending.started) &&
        data.pending.started >= 0 &&
        Number.isSafeInteger(data.pending.start)))
  );
}
function parseData(text) {
  try {
    const data = JSON.parse(text);
    return validData(data) ? data : null;
  } catch {
    return null;
  }
}
function blank(recordHash, modifiedAt, now) {
  return { version: 1, record: recordHash, modifiedAt, completed: 0, since: now, reports: [], pending: null };
}
function tokenValid(token) {
  return typeof token === "string" && !!token.trim() && token.length <= 256 && !/[\r\n]/.test(token);
}

// Caller schedules every 15 minutes. A sweep starts at most every six hours;
// unfinished sweeps continue every invocation, at no more than 22 external
// calls and three D1 calls per invocation. Never log errors or provider data.
export async function collectHistory({ db, record, now, token, fetcher = fetch, weekly = false } = {}) {
  if (!validNow(now)) return "unavailable";
  const invalid = validRecord(record, now);
  if (invalid || typeof fetcher !== "function" || !tokenValid(token)) {
    // Revoke any concurrent claim too: an invalid scheduled observation cannot
    // leave a previously complete sweep eligible for promotion.
    try {
      await db
        .prepare("UPDATE guard_report_history SET data = '{}', lease = NULL, lease_until = 0 WHERE singleton = 1")
        .run();
    } catch {
      /* unavailable */
    }
    return invalid || "unavailable";
  }
  let lease;
  try {
    const hash = await hashRecord(record);
    lease = crypto.randomUUID();
    await db
      .prepare(
        "INSERT INTO guard_report_history (singleton, data, lease_until) VALUES (1, '{}', 0) ON CONFLICT(singleton) DO NOTHING"
      )
      .run();
    const row = await db
      .prepare(
        "UPDATE guard_report_history SET lease = ?, lease_until = ? WHERE singleton = 1 AND lease_until <= ? RETURNING data"
      )
      .bind(lease, now + LEASE, now)
      .first();
    if (!row) return "busy";
    let data = parseData(row.data);
    if (
      !data ||
      data.record !== hash ||
      data.modifiedAt !== record.modifiedAt ||
      data.completed > now ||
      (data.completed && now - data.completed > FRESH) ||
      (data.pending && (data.pending.started > now || now - data.pending.started > FRESH))
    )
      data = blank(hash, record.modifiedAt, now);
    if (!weekly && !data.pending && data.completed && now - data.completed < INTERVAL) {
      await db
        .prepare("UPDATE guard_report_history SET lease = NULL, lease_until = 0 WHERE singleton = 1 AND lease = ?")
        .bind(lease)
        .run();
      return "throttled";
    }
    const weeks = completedUtcWeeks(new Date(now));
    const start = data.pending?.start ?? weeks[0][0] - DAY;
    const subscription = await getPostmarkJson("/records/my", token, fetcher, "manual");
    if (
      !obj(subscription) ||
      typeof subscription.domain !== "string" ||
      subscription.domain.toLowerCase() !== DOMAIN ||
      subscription.reporting_uri !== record.reportingUri
    )
      throw Error();
    const entries = [],
      ids = new Set(),
      keys = new Set();
    let after, total;
    for (let page = 0; page < 10; page++) {
      const query = new URLSearchParams({ from_date: new Date(start).toISOString().slice(0, 10), limit: "50" });
      if (after !== undefined) query.set("after", String(after));
      const list = await getPostmarkJson(`/records/my/reports?${query}`, token, fetcher, "manual");
      if (
        !obj(list) ||
        !obj(list.meta) ||
        !Array.isArray(list.entries) ||
        list.entries.length > 50 ||
        !Number.isSafeInteger(list.meta.total) ||
        list.meta.total < 0 ||
        list.meta.total > MAX_REPORTS ||
        (total !== undefined && total !== list.meta.total)
      )
        throw Error();
      total = list.meta.total;
      for (const entry of list.entries) {
        if (
          !obj(entry) ||
          !positiveId(entry.id) ||
          ids.has(entry.id) ||
          entry.domain !== DOMAIN ||
          typeof entry.external_id !== "string" ||
          !entry.external_id ||
          entry.external_id.length > 512 ||
          typeof entry.organization_name !== "string" ||
          !entry.organization_name ||
          entry.organization_name.length > 512 ||
          !reportPeriod(entry) ||
          reportPeriod(entry)[1] > now + 1000
        )
          throw Error();
        const key = JSON.stringify([entry.organization_name.toLowerCase(), entry.external_id]);
        if (keys.has(key)) throw Error();
        ids.add(entry.id);
        keys.add(key);
        entries.push(entry);
      }
      if (entries.length > total) throw Error();
      if (list.meta.next == null) {
        if (entries.length !== total) throw Error();
        break;
      }
      if (
        !positiveId(list.meta.next) ||
        (after !== undefined && list.meta.next <= after) ||
        !list.entries.length ||
        page === 9
      )
        throw Error();
      after = list.meta.next;
    }
    const listHash = await digest(
      JSON.stringify(
        entries.map((e) => [e.id, e.domain, e.external_id, e.organization_name, e.date_range_begin, e.date_range_end])
      )
    );
    if (data.pending && data.pending.list !== listHash) data = blank(hash, record.modifiedAt, now);
    if (!data.pending) data.pending = { list: listHash, offset: 0, started: now, start };
    const end = Math.min(entries.length, data.pending.offset + DETAILS);
    for (let i = data.pending.offset; i < end; i++) {
      const entry = entries[i],
        period = reportPeriod(entry);
      const report = await getPostmarkJson(`/records/my/reports/${entry.id}`, token, fetcher, "manual");
      if (
        !obj(report) ||
        report.id !== entry.id ||
        report.domain !== DOMAIN ||
        report.date_range_begin !== entry.date_range_begin ||
        report.date_range_end !== entry.date_range_end ||
        report.external_id !== entry.external_id ||
        report.organization_name !== entry.organization_name ||
        !Array.isArray(report.records) ||
        report.records.length > 10000
      )
        throw Error();
      let state = report.records.length ? "clean" : "unknown";
      for (const item of report.records) {
        const rowState = inspectRow(item);
        if (rowState === "suspect") state = "suspect";
        else if (rowState === "unknown" && state === "clean") state = "unknown";
      }
      const key = await digest(JSON.stringify([entry.organization_name.toLowerCase(), entry.external_id]));
      const org = await digest(entry.organization_name.toLowerCase());
      const provider = await digest(String(entry.id));
      const entryHash = await digest(
        JSON.stringify([
          entry.id,
          entry.domain,
          entry.external_id,
          entry.organization_name,
          entry.date_range_begin,
          entry.date_range_end
        ])
      );
      const previous = data.reports.find((r) => r.key === key);
      if (data.reports.some((r) => r.provider === provider && r.key !== key)) throw Error();
      if (
        previous &&
        (previous.entry !== entryHash ||
          previous.begin !== period[0] ||
          previous.end !== period[1] ||
          previous.org !== org ||
          previous.provider !== provider)
      )
        throw Error();
      if (previous) {
        if (previous.state === "suspect" || state === "suspect") previous.state = "suspect";
        else if (previous.state === "unknown" || state === "unknown") previous.state = "unknown";
      } else data.reports.push({ key, org, provider, entry: entryHash, begin: period[0], end: period[1], state });
      if (data.reports.length > MAX_STORED) throw Error();
    }
    data.pending.offset = end;
    if (end === entries.length) {
      data.completed = now;
      data.pending = null;
      data.reports = data.reports.filter((r) => r.end > weeks[0][0] - DAY);
    }
    const saved = await db
      .prepare(
        "UPDATE guard_report_history SET data = ?, lease = NULL, lease_until = 0 WHERE singleton = 1 AND lease = ? RETURNING singleton"
      )
      .bind(JSON.stringify(data), lease)
      .first();
    return saved ? (data.pending ? "collecting" : "complete") : "unavailable";
  } catch {
    // Invalidate partial and previously complete evidence on every failed sweep.
    try {
      if (lease)
        await db
          .prepare(
            "UPDATE guard_report_history SET data = '{}', lease = NULL, lease_until = 0 WHERE singleton = 1 AND lease = ?"
          )
          .bind(lease)
          .run();
    } catch {
      /* lease expires; review fails closed */
    }
    return "unavailable";
  }
}

// At most one D1 read. A live or interrupted sweep is never promotion evidence.
export async function historyReview(options) {
  const { status, cleanWeeks } = await completedHistoryReview(options);
  return result(status, cleanWeeks);
}

// Only attach the source time when the entire collection has been verified.
export async function completedHistoryReview({ db, record, now } = {}) {
  if (!validNow(now)) return result("unavailable");
  const invalid = validRecord(record, now);
  if (invalid) return result(invalid);
  try {
    const hash = await hashRecord(record);
    const row = await db
      .prepare("SELECT data, lease, lease_until FROM guard_report_history WHERE singleton = 1")
      .first();
    const data = row && parseData(row.data);
    if (!data || data.record !== hash || data.modifiedAt !== record.modifiedAt || data.completed > now)
      return result("insufficient");
    if (row.lease || data.pending || !data.completed || now - data.completed > FRESH) return result("insufficient");
    const windows = completedUtcWeeks(new Date(now));
    const since = Math.max(record.modifiedAt + 1, data.since);
    const relevant = data.reports.filter((r) => r.begin < windows[1][1] && r.end > Math.max(windows[0][0], since));
    if (relevant.some((r) => r.state === "suspect")) return { ...result("investigate"), completedAt: data.completed };
    let cleanWeeks = 0;
    for (const [start, end] of windows) {
      if (start < since) continue;
      const items = relevant.filter((r) => r.begin < end && r.end > start);
      if (!items.length || items.some((r) => r.state !== "clean" || r.begin < start || r.end > end)) continue;
      let overlap = false;
      for (let i = 0; i < items.length; i++)
        for (let j = i + 1; j < items.length; j++) {
          if (
            items[i].org === items[j].org &&
            Math.max(items[i].begin, items[j].begin) < Math.min(items[i].end, items[j].end)
          )
            overlap = true;
        }
      if (
        !overlap &&
        covered(
          items.map((r) => [r.begin, r.end]),
          start,
          end
        )
      )
        cleanWeeks++;
    }
    return { ...result(cleanWeeks === 2 ? "review" : "insufficient", cleanWeeks), completedAt: data.completed };
  } catch {
    return result("unavailable");
  }
}
