// @vitest-environment node
import { readFile, readdir } from "node:fs/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

let runtime: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const origin = "https://contact.test";
const email = "Avery+work@example.com";
const id = "4e57585c-9638-4c1e-8f2f-7bd4c5a7c6e9";
const otherId = "92d8fa8c-93dd-4b65-821b-33b9867b389f";

beforeAll(async () => {
  const bundle = await build({ entryPoints: ["scripts/testSupport/contactEmailWorker.ts"], bundle: true, write: false, format: "esm", platform: "browser", target: "es2022" });
  runtime = new Miniflare(convertV4MiniflareOptions({ cf: false, port: 0, workers: [{
    name: "contact-email", modules: true, compatibilityDate: "2026-08-27", script: bundle.outputFiles[0].text,
    d1Databases: ["CONTACT_RATE_LIMIT_DB"], bindings: {
      CONTACT_ALLOWED_ORIGINS: origin, TURNSTILE_ALLOWED_HOSTNAMES: "contact.test", TURNSTILE_SECRET_KEY: "fixture-secret",
      RESEND_API_KEY: "fixture-resend", CONTACT_FROM_EMAIL: "noreply@example.com", CONTACT_REPLY_TO_EMAIL: "reply@example.com",
      CONTACT_RECIPIENT_EMAIL: "owner@example.net"
    }
  }] }));
  await runtime.ready;
  db = await runtime.getD1Database("CONTACT_RATE_LIMIT_DB");
  const migrations = (await readdir(new URL("../migrations", import.meta.url))).filter((name) => name.endsWith(".sql")).sort();
  for (const name of migrations) {
    const sql = await readFile(new URL(`../migrations/${name}`, import.meta.url), "utf8");
    for (const statement of sql.replace(/^--.*$/gm, "").split(";").map((part) => part.trim()).filter(Boolean)) await db.prepare(statement).run();
  }
}, 20_000);
beforeEach(async () => {
  for (const table of ["contact_rate_reservations", "contact_email_challenges", "contact_email_code_events"]) await db.prepare(`DELETE FROM ${table}`).run();
  await runtime.dispatchFetch(`${origin}/fixture/reset`);
});
afterAll(async () => { await runtime?.dispose(); });

type Mail = { body: string; key: string | null };
async function config(value: { rejectOwnerOnce?: boolean; invalidDomain?: boolean } = {}) {
  await runtime.dispatchFetch(`${origin}/fixture/config`, { method: "POST", body: JSON.stringify(value) });
}
async function requests(): Promise<string[]> { return await (await runtime.dispatchFetch(`${origin}/fixture/requests`)).json() as string[]; }
async function messages(): Promise<Mail[]> { return await (await runtime.dispatchFetch(`${origin}/fixture/messages`)).json() as Mail[]; }
async function post(path: string, body: unknown, cookie = "", headers: Record<string, string> = {}) {
  return runtime.dispatchFetch(`${origin}${path}`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.10", Cookie: cookie, ...headers }, body: JSON.stringify(body) });
}
async function ticket(submissionId = id): Promise<string> {
  const response = await post("/api/contact/verify", { submissionId, turnstileToken: submissionId });
  expect(response.status).toBe(200);
  return response.headers.get("Set-Cookie")!.split(";", 1)[0];
}
function sendBody(submissionId = id, address = email) { return { operation: "send_email_code", submissionId, email: address }; }
function verifyBody(code: string, submissionId = id, address = email) { return { operation: "verify_email_code", submissionId, email: address, code }; }
async function send(cookie: string, submissionId = id, address = email) { return post("/api/contact/verify", sendBody(submissionId, address), cookie); }
async function latestCode(): Promise<string> {
  const all = await messages();
  const body = JSON.parse(all.at(-1)!.body) as { text: string; html: string };
  const code = body.text.match(/\b[0-9]{4}-[0-9]{4}\b/)?.[0].replace("-", "");
  expect(code).toMatch(/^[0-9]{8}$/);
  return code!;
}
function delivery(submissionId = id, address = email) {
  return { submissionId, firstName: "Avery", lastName: "Nguyen", email: address, phone: "", message: "Hello from a local fixture.", contactConsent: true, legalConsent: true, startedAt: Date.now() - 5000, website: "" };
}

describe("email verification in workerd with local D1", () => {
  it("requires a matching ticket and rejects non-exact operation schemas before network access", async () => {
    const signed = await ticket();
    for (const body of [
      { ...sendBody(), extra: true }, { ...verifyBody("12345678"), extra: true },
      { ...sendBody(), operation: "unknown" }, { ...sendBody(), email: "bad" },
      ...["1234567", "123456789", "12345678\n", "１２３４５６７８", "1234 678", 12345678].map((code) => ({ ...verifyBody("12345678"), code }))
    ]) {
      const response = await post("/api/contact/verify", body, signed);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ ok: false, error: "invalid_request" });
    }
    expect((await send("")).status).toBe(401);
    expect((await send(signed, otherId)).status).toBe(401);
    expect(await messages()).toHaveLength(0);
  });

  it("sends only the intended verification mail and persists keyed data before verification", async () => {
    const signed = await ticket();
    const response = await send(signed);
    expect(response.status).toBe(200);
    const responseBody = await response.text();
    expect(JSON.parse(responseBody)).toEqual({ ok: true });
    const sent = await messages();
    expect(sent).toHaveLength(1);
    const message = JSON.parse(sent[0].body) as { from: string; to: string[]; reply_to: string; subject: string; text: string; html: string };
    expect(message).toMatchObject({ from: "noreply@example.com", to: [email], reply_to: "reply@example.com", subject: "Your contact verification code" });
    const formatted = message.text.match(/\b[0-9]{4}-[0-9]{4}\b/)?.[0];
    expect(formatted).toBeDefined();
    const code = formatted!.replace("-", "");
    expect(message.html).toContain(formatted);
    for (const content of [message.text, message.html]) {
      expect(content).toContain("expires in 10 minutes");
      expect(content).toContain("If you did not request it, you can ignore this email.");
    }
    expect(message.subject).not.toContain(code);
    expect(message.subject).not.toContain(formatted);
    expect(responseBody).not.toContain(code);
    expect(responseBody).not.toContain(formatted);
    const challenge = await db.prepare("SELECT * FROM contact_email_challenges WHERE submission_id = ?").bind(id).first();
    const events = await db.prepare("SELECT * FROM contact_email_code_events").all();
    expect(challenge?.code_hash).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge?.email_hash).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge?.proof_hash).toBeNull();
    const persisted = JSON.stringify({ challenge, events });
    for (const raw of [email, "203.0.113.10", code, formatted]) expect(persisted).not.toContain(raw);
  });

  it("binds proof to the submission and exact mailbox, stores only keyed opaque data, and clears it on delivery", async () => {
    const signed = await ticket();
    expect((await send(signed)).status).toBe(200);
    const code = await latestCode();
    const wrong = await post("/api/contact/verify", verifyBody(code === "00000000" ? "00000001" : "00000000"), signed);
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ ok: false, error: "invalid_email_code" });
    const checked = await post("/api/contact/verify", verifyBody(code), signed);
    expect(checked.status).toBe(200);
    const proofHeader = checked.headers.get("Set-Cookie")!;
    expect(proofHeader).toContain("HttpOnly");
    expect(proofHeader).toContain("Secure");
    const proof = proofHeader.split(";", 1)[0];
    const cookies = `${signed}; ${proof}`;
    for (const address of ["avery+work@example.com", "Avery@example.com", "Avery+other@example.com"]) {
      const response = await post("/api/contact", delivery(id, address), cookies);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ ok: false, error: "email_verification_required" });
    }
    expect((await post("/api/contact", delivery(otherId), cookies)).status).toBe(401);
    expect((await post("/api/contact", delivery(), signed)).status).toBe(401);
    const rows = await db.prepare("SELECT * FROM contact_email_challenges").all();
    const events = await db.prepare("SELECT * FROM contact_email_code_events").all();
    const persisted = JSON.stringify({ rows, events });
    expect(persisted).not.toContain("203.0.113.10");
    expect(persisted).not.toContain(email);
    expect(persisted).not.toContain(code);
    expect(persisted).not.toContain(proof.split("=")[1]);
    const response = await post("/api/contact", delivery(), cookies);
    expect(response.status).toBe(200);
    const cleared = response.headers.getSetCookie();
    expect(cleared).toHaveLength(2);
    expect(cleared.every((value) => value.includes("Max-Age=0"))).toBe(true);
    expect(cleared.some((value) => value.startsWith("__Host-portfolio_contact_email_proof="))).toBe(true);
    expect(await messages()).toHaveLength(3);
  });

  it("admits only one concurrent send for one mailbox across distinct tickets", async () => {
    const tickets = await Promise.all([ticket(id), ticket(otherId)]);
    const results = await Promise.all([send(tickets[0], id), send(tickets[1], otherId)]);
    expect(results.map((response) => response.status).sort()).toEqual([200, 429]);
    expect(await messages()).toHaveLength(1);
    expect(results.every((response) => Number(response.headers.get("Retry-After")) > 0)).toBe(true);
    expect((await db.prepare("SELECT COUNT(*) AS count FROM contact_email_code_events").first())?.count).toBe(1);
  });

  it("accepts the correct code after two incorrect guesses", async () => {
    const signed = await ticket();
    await send(signed);
    const code = await latestCode();
    const wrongCode = code === "00000000" ? "00000001" : "00000000";
    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await post("/api/contact/verify", verifyBody(wrongCode), signed)).status).toBe(400);
    }
    expect((await post("/api/contact/verify", verifyBody(code), signed)).status).toBe(200);
  });

  it("expires codes, exhausts three incorrect attempts, and consumes a successful code only once", async () => {
    const signed = await ticket();
    await send(signed);
    const code = await latestCode();
    const wrongCode = code === "00000000" ? "00000001" : "00000000";
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await post("/api/contact/verify", verifyBody(wrongCode), signed);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ ok: false, error: "invalid_email_code" });
    }
    expect((await post("/api/contact/verify", verifyBody(code), signed)).status).toBe(400);
    await db.prepare("UPDATE contact_email_code_events SET sent_at = sent_at - 61").run();
    await send(signed);
    const freshCode = await latestCode();
    await db.prepare("UPDATE contact_email_challenges SET expires_at = ?").bind(Math.floor(Date.now() / 1000) - 1).run();
    expect((await post("/api/contact/verify", verifyBody(freshCode), signed)).status).toBe(400);
    await db.prepare("UPDATE contact_email_code_events SET sent_at = sent_at - 61").run();
    await send(signed);
    const finalCode = await latestCode();
    expect((await post("/api/contact/verify", verifyBody(finalCode), signed)).status).toBe(200);
    expect((await post("/api/contact/verify", verifyBody(finalCode), signed)).status).toBe(400);
  });

  it("atomically caps concurrent incorrect guesses at three", async () => {
    const signed = await ticket();
    await send(signed);
    const code = await latestCode();
    const wrongCode = code === "00000000" ? "00000001" : "00000000";
    const responses = await Promise.all(Array.from({ length: 8 }, () => post("/api/contact/verify", verifyBody(wrongCode), signed)));
    expect(responses.every((response) => response.status === 400)).toBe(true);
    expect((await db.prepare("SELECT attempts FROM contact_email_challenges WHERE submission_id = ?").bind(id).first())?.attempts).toBe(3);
    expect((await post("/api/contact/verify", verifyBody(code), signed)).status).toBe(400);
  });

  it("invalidates the previous code on resend and fails closed for expired or tampered proof", async () => {
    const signed = await ticket();
    await send(signed);
    const oldCode = await latestCode();
    await db.prepare("UPDATE contact_email_code_events SET sent_at = sent_at - 61").run();
    await send(signed);
    const newCode = await latestCode();
    // An accidental collision is possible but vanishingly unlikely; a collision still represents the new code.
    if (oldCode !== newCode) expect((await post("/api/contact/verify", verifyBody(oldCode), signed)).status).toBe(400);
    const verified = await post("/api/contact/verify", verifyBody(newCode), signed);
    const proof = verified.headers.get("Set-Cookie")!.split(";", 1)[0];
    const altered = `${proof.slice(0, -1)}${proof.endsWith("A") ? "B" : "A"}`;
    for (const cookie of [signed, `${signed}; ${altered}`, `${signed}; ${proof}; ${proof}`]) {
      const rejected = await post("/api/contact", delivery(), cookie);
      expect(rejected.status).toBe(401);
      expect(await rejected.json()).toEqual({ ok: false, error: "email_verification_required" });
    }
    await db.prepare("UPDATE contact_email_challenges SET proof_expires_at = ?").bind(Math.floor(Date.now() / 1000) - 1).run();
    expect((await post("/api/contact", delivery(), `${signed}; ${proof}`)).status).toBe(401);
    expect(await messages()).toHaveLength(2);
  });

  it("invalidates an issued proof on resend and accepts only the new proof", async () => {
    const signed = await ticket();
    expect((await send(signed)).status).toBe(200);
    const checked = await post("/api/contact/verify", verifyBody(await latestCode()), signed);
    const oldProof = checked.headers.get("Set-Cookie")!.split(";", 1)[0];
    await db.prepare("UPDATE contact_email_code_events SET sent_at = sent_at - 61").run();
    expect((await send(signed)).status).toBe(200);
    expect((await post("/api/contact", delivery(), `${signed}; ${oldProof}`)).status).toBe(401);
    const refreshed = await post("/api/contact/verify", verifyBody(await latestCode()), signed);
    expect(refreshed.status).toBe(200);
    const proof = refreshed.headers.get("Set-Cookie")!.split(";", 1)[0];
    expect((await post("/api/contact", delivery(), `${signed}; ${proof}`)).status).toBe(200);
  });

  it("enforces the rolling email cap even when the cooldown has elapsed", async () => {
    const signed = await ticket();
    for (let count = 0; count < 5; count++) {
      const response = await send(signed);
      expect(response.status).toBe(200);
      expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
      await db.prepare("UPDATE contact_email_code_events SET sent_at = sent_at - 61").run();
    }
    const limited = await send(signed);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await messages()).toHaveLength(5);
  });

  it("enforces the IP budget atomically for concurrent distinct mailboxes", async () => {
    const ids = Array.from({ length: 13 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`);
    const tickets = await Promise.all(ids.map((value) => ticket(value)));
    const responses = await Promise.all(ids.map((value, index) => send(tickets[index], value, `person${index}@example.com`)));
    expect(responses.filter((response) => response.status === 200)).toHaveLength(10);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(3);
    expect(responses.every((response) => Number(response.headers.get("Retry-After")) > 0)).toBe(true);
    expect(await messages()).toHaveLength(10);
    expect((await db.prepare("SELECT COUNT(*) AS count FROM contact_email_code_events").first())?.count).toBe(10);
  }, 30_000);

  it("checks origin and ticket before DNS, then rejects invalid domains before storage or provider delivery", async () => {
    const signed = await ticket();
    await config();
    expect((await post("/api/contact/verify", sendBody(), signed, { Origin: "https://other.example" })).status).toBe(403);
    expect((await send("", id)).status).toBe(401);
    expect(await requests()).toEqual([]);
    await config({ invalidDomain: true });
    const response = await send(signed);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ ok: false, error: "invalid_email" });
    expect((await requests()).every((url) => url.includes("dns-query"))).toBe(true);
    expect((await requests()).length).toBeGreaterThan(0);
    expect(await messages()).toHaveLength(0);
    expect((await db.prepare("SELECT COUNT(*) AS count FROM contact_email_code_events").first())?.count).toBe(0);
  });

  it("retains proof and identical provider keys and bodies across a partial failure and refreshed ticket", async () => {
    const signed = await ticket();
    await send(signed);
    const checked = await post("/api/contact/verify", verifyBody(await latestCode()), signed);
    const proof = checked.headers.get("Set-Cookie")!.split(";", 1)[0];
    const payload = delivery();
    await config({ rejectOwnerOnce: true });
    const failed = await post("/api/contact", payload, `${signed}; ${proof}`);
    expect(failed.status).toBe(502);
    expect(failed.headers.get("Set-Cookie")).toBeNull();
    const refreshed = await ticket();
    const retried = await post("/api/contact", payload, `${refreshed}; ${proof}`);
    expect(retried.status).toBe(200);
    const calls = (await messages()).slice(1);
    expect(calls).toHaveLength(4);
    expect(calls[0]).toEqual(calls[2]);
    expect(calls[1]).toEqual(calls[3]);
    expect(calls[0].key).not.toEqual(calls[1].key);
    expect((await db.prepare("SELECT COUNT(*) AS count FROM contact_rate_reservations").first())?.count).toBe(1);
  });

  it("keeps duplicate submissions on the same provider idempotency keys", async () => {
    const signed = await ticket();
    await send(signed);
    const checked = await post("/api/contact/verify", verifyBody(await latestCode()), signed);
    const proof = checked.headers.get("Set-Cookie")!.split(";", 1)[0];
    const payload = delivery();
    const responses = await Promise.all([post("/api/contact", payload, `${signed}; ${proof}`), post("/api/contact", payload, `${signed}; ${proof}`)]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const calls = (await messages()).slice(1);
    expect(calls).toHaveLength(4);
    const keys = new Set(calls.map((call) => call.key));
    expect(keys.size).toBe(2);
    for (const key of keys) {
      const matching = calls.filter((call) => call.key === key);
      expect(matching).toHaveLength(2);
      expect(matching[0]).toEqual(matching[1]);
    }
    expect((await db.prepare("SELECT COUNT(*) AS count FROM contact_rate_reservations").first())?.count).toBe(1);
  });

  it("fails closed when proof storage is unavailable before DNS or provider calls", async () => {
    const signed = await ticket();
    await send(signed);
    const checked = await post("/api/contact/verify", verifyBody(await latestCode()), signed);
    const proof = checked.headers.get("Set-Cookie")!.split(";", 1)[0];
    await config();
    await db.prepare("ALTER TABLE contact_email_challenges RENAME TO fixture_hidden_challenges").run();
    try {
      const rejected = await post("/api/contact", delivery(), `${signed}; ${proof}`);
      expect(rejected.status).toBe(503);
      expect(await rejected.json()).toEqual({ ok: false, error: "service_unavailable" });
      expect(await requests()).toEqual([]);
    } finally {
      await db.prepare("ALTER TABLE fixture_hidden_challenges RENAME TO contact_email_challenges").run();
    }
  });


  it("allows only one concurrent use of a valid code", async () => {
    const signed = await ticket();
    await send(signed);
    const code = await latestCode();
    const results = await Promise.all(Array.from({ length: 8 }, () => post("/api/contact/verify", verifyBody(code), signed)));
    expect(results.filter((response) => response.status === 200)).toHaveLength(1);
    expect(results.filter((response) => response.status === 400)).toHaveLength(7);
  });

  it("admits only the last global slot across concurrent requests", async () => {
    const now = Math.floor(Date.now() / 1000);
    for (let index = 0; index < 99; index++) {
      await db.prepare("INSERT INTO contact_email_code_events (event_id,email_hash,ip_hash,sent_at,expires_at) VALUES (?,?,?,?,?)")
        .bind(`fixture-${index}`, `email-${index}`, `ip-${index}`, now, now + 3600).run();
    }
    const ids = Array.from({ length: 5 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`);
    const tickets = await Promise.all(ids.map((value) => ticket(value)));
    const responses = await Promise.all(ids.map((value, index) => send(tickets[index], value, `person${index}@example.com`)));
    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(4);
    expect(await messages()).toHaveLength(1);
    expect((await db.prepare("SELECT COUNT(*) AS count FROM contact_email_code_events").first())?.count).toBe(100);
  }, 30_000);

});
