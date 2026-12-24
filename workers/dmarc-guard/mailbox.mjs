// This Worker has an Email Routing address only. Never bind the policy database
// or an outbound mail key here. Never forward or reply to received messages.
export const mailbox = "dmarc-probe@check.nicolasmgioanni.dev";
export const senderDomain = "mail.nicolasmgioanni.dev";
export const validSender = (address) =>
  typeof address === "string" && /^[a-z0-9._+-]{1,64}@mail\.nicolasmgioanni\.dev$/i.test(address);
// The production Contact sender includes a display name. Resend and the
// receiving MTA may normalize it to the bare address or quote the name.
export const contactFrom = (address) => `Nicolas Gioanni <${address}>`;
export function matchesSender(value, address) {
  if (!validSender(address) || typeof value !== "string" || value.length > 128) return false;
  const expected = address.toLowerCase();
  return [expected, contactFrom(expected).toLowerCase(), `"nicolas gioanni" <${expected}>`, `<${expected}>`].includes(
    value.toLowerCase()
  );
}

export async function fingerprint(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// The Headers API joins repeated fields. Preserve wire order and examine the
// first Authentication-Results prepended by Cloudflare MX only. Fail closed on
// syntax outside the subset needed for our own outbound messages.
async function headers(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let raw = "";
  try {
    while (raw.length < 32768) {
      const { value, done } = await reader.read();
      if (done) break;
      raw += decoder.decode(value.subarray(0, 32768 - raw.length), { stream: true });
      const end = raw.indexOf("\r\n\r\n");
      if (end < 0) continue;
      const lines = raw
        .slice(0, end)
        .replace(/\r\n[ \t]+/g, " ")
        .split("\r\n");
      const fields = new Map();
      for (const line of lines) {
        const match = /^([!-9;-~]+):[ \t]*([^\r\n\0]*)$/.exec(line);
        if (!match || line.length > 8192) return null;
        const key = match[1].toLowerCase();
        if (fields.has(key)) {
          if (["from", "x-portfolio-probe"].includes(key)) return null;
          continue;
        }
        fields.set(key, match[2].trim().toLowerCase());
      }
      return fields;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  return null;
}

function authenticated(field) {
  if (!field || /[^\x20-\x7e\t]|["\\]/.test(field)) return false;
  // Strip simple RFC 8601 comments before reading the method clauses.
  const clean = field.replace(/\([^()]*\)/g, " ");
  if (/[()]/.test(clean)) return false;
  const [mx, ...clauses] = clean.split(";").map((s) => s.trim());
  if (mx !== "mx.cloudflare.net") return false;
  if (clauses.at(-1) === "") clauses.pop();
  if (
    clauses.some((c) => !/^[a-z][a-z0-9_-]*=[a-z]+(?:\s+[a-z][a-z0-9_.-]*=[^\s;,]+)*$/.test(c)) ||
    clauses.filter((c) => c.startsWith("dmarc=")).length !== 1
  )
    return false;
  const passes = (method, property, domain) =>
    clauses.some((clause) => {
      const [result, ...parts] = clause.split(/\s+/);
      if (result !== method + "=pass") return false;
      const names = parts.filter((part) => part.startsWith(property + "="));
      if (names.length !== 1) return false;
      const value = names[0].slice(property.length + 1);
      return (
        value === domain ||
        (property === "smtp.mailfrom" && value.split("@").length === 2 && value.endsWith("@" + domain))
      );
    });
  const aligned = clauses.some((c) => {
    const [result, ...parts] = c.split(/\s+/);
    const domain = parts.filter((p) => p.startsWith("header.d="));
    const selector = parts.filter((p) => p.startsWith("header.s="));
    return (
      result === "dkim=pass" &&
      domain.length === 1 &&
      domain[0] === "header.d=" + senderDomain &&
      selector.length === 1 &&
      selector[0] === "header.s=resend"
    );
  });
  return (
    aligned && passes("dmarc", "header.from", senderDomain) && passes("spf", "smtp.mailfrom", "send." + senderDomain)
  );
}

export async function acceptProbe(message, env, now = Date.now()) {
  if (
    message.to !== mailbox ||
    !validSender(env.GUARD_FROM) ||
    !Number.isSafeInteger(message.rawSize) ||
    message.rawSize <= 0 ||
    message.rawSize > 131072 ||
    !/^[^@\s]+@send\.mail\.nicolasmgioanni\.dev$/i.test(message.from)
  )
    return false;
  const fields = await headers(message.raw);
  const nonce = fields?.get("x-portfolio-probe");
  if (
    !nonce ||
    !/^[a-f0-9]{64}$/.test(nonce) ||
    !matchesSender(fields.get("from"), env.GUARD_FROM) ||
    !authenticated(fields.get("authentication-results"))
  )
    return false;
  const result = await env.EVIDENCE_DB.prepare(
    "UPDATE guard_probes SET received=? WHERE challenge=? AND received IS NULL AND created BETWEEN ? AND ?"
  )
    .bind(now, await fingerprint(nonce), now - 3600000, now)
    .run();
  return result.meta?.changes === 1;
}
export default {
  async email(message, env) {
    try {
      await acceptProbe(message, env);
    } catch {
      throw new Error("Probe receipt unavailable");
    }
  }
};
