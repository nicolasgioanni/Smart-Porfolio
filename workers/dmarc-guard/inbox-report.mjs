import { SaxesParser } from "saxes";

const domains = ["nicolasmgioanni.dev", "lab.nicolasmgioanni.dev", "notify.lab.nicolasmgioanni.dev"];
const maxXml = 131072;

function invalid() {
  throw Error("Invalid aggregate report");
}

export async function boundedBytes(stream, limit) {
  const reader = stream.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return bytes.subarray(0, size);
      if (!(value instanceof Uint8Array) || size + value.length > limit) invalid();
      bytes.set(value, size);
      size += value.length;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

// Only a single unencrypted ZIP member, never materialized as a file. Validate
// the directory and use its CRC and size as a gzip trailer for native inflate.
function zipMember(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (at) => view.getUint32(at, true);
  const u16 = (at) => view.getUint16(at, true);
  const end = bytes.length - 22;
  if (end < 76 || u32(0) !== 0x04034b50 || u32(end) !== 0x06054b50 ||
    u32(end + 4) !== 0 || u32(end + 8) !== 0x00010001 || u16(end + 20) !== 0) invalid();
  const directory = u32(end + 16);
  if (directory + u32(end + 12) !== end || u32(directory) !== 0x02014b50 ||
    directory + 46 + u16(directory + 28) + u16(directory + 30) + u16(directory + 32) !== end ||
    u32(directory + 42) !== 0 || u16(directory + 34) !== 0) invalid();
  const flags = u16(6);
  const method = u16(8);
  const length = u32(directory + 24);
  const size = u32(directory + 20);
  const start = 30 + u16(26) + u16(28);
  const gap = directory - start - size;
  if ((flags & ~0x80e) || flags !== u16(directory + 8) || method !== u16(directory + 10) ||
    length < 1 || length > maxXml || size < 1 || (flags & 8 ? ![12, 16].includes(gap) : gap !== 0)) invalid();
  const payload = bytes.subarray(start, start + size);
  if (method === 0 && size === length) return { xml: payload };
  if (method !== 8) invalid();
  const gzip = new Uint8Array(size + 18);
  gzip.set([31, 139, 8]);
  gzip.set(payload, 10);
  gzip.set(bytes.subarray(directory + 16, directory + 20), 10 + size);
  gzip.set(bytes.subarray(directory + 24, directory + 28), 14 + size);
  return { gzip };
}

export async function unpack(bytes) {
  let gzip;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const member = zipMember(bytes);
    if (member.xml) return member.xml;
    gzip = member.gzip;
  } else if (bytes[0] === 31 && bytes[1] === 139) {
    gzip = bytes;
  } else {
    if (bytes.length > maxXml) invalid();
    return bytes;
  }
  // Bound both input chunks and actual inflated bytes, even for forged sizes.
  if (gzip.length > 49152) invalid();
  let offset = 0;
  const source = new ReadableStream({
    pull(controller) {
      if (offset >= gzip.length) return controller.close();
      controller.enqueue(gzip.subarray(offset, offset + 512));
      offset += 512;
    }
  });
  return boundedBytes(source.pipeThrough(new DecompressionStream("gzip")), maxXml);
}

const metadata = new Map([
  ["feedback/report_metadata/report_id", "id"],
  ["feedback/report_metadata/date_range/begin", "begin"],
  ["feedback/report_metadata/date_range/end", "end"],
  ["feedback/policy_published/domain", "domain"]
]);
const values = new Map([
  ["feedback/record/row/count", "count"],
  ["feedback/record/row/policy_evaluated/dkim", "dkim"],
  ["feedback/record/row/policy_evaluated/spf", "spf"]
]);

// Streaming XML reader. Keep only exact paths in the DMARC namespace, never
// message identifiers, raw rows, provider names, addresses or source IPs in D1.
export function summarize(bytes, now) {
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (xml.length > maxXml || /<!DOCTYPE|<!ENTITY/i.test(xml)) invalid();
  const parser = new SaxesParser({ xmlns: true });
  const stack = [];
  const report = {};
  let row, namespace, nodes = 0, messages = 0, failures = 0;
  parser.on("doctype", invalid);
  parser.on("processinginstruction", invalid);
  parser.on("opentag", (tag) => {
    if (++nodes > 4096 || stack.length >= 16 || tag.local.length > 64 || stack.at(-1)?.key) invalid();
    if (!stack.length) {
      namespace = tag.uri;
      if (tag.local !== "feedback" || !["", "urn:ietf:params:xml:ns:dmarc-2.0", "urn:ietf:params:xml:ns:dmarc-1.0"].includes(namespace))
        invalid();
    }
    if (tag.uri !== namespace || Object.values(tag.attributes).some((a) => a.uri !== "http://www.w3.org/2000/xmlns/"))
      invalid();
    const path = stack.length ? stack.at(-1).path + "/" + tag.local : tag.local;
    if (path === "feedback/record") row = {};
    const key = metadata.get(path) ?? values.get(path);
    stack.push({ path, key, text: "" });
  });
  function text(value) {
    const entry = stack.at(-1);
    if (entry?.key) {
      entry.text += value;
      if (entry.text.length > 512) invalid();
    }
  }
  parser.on("text", text);
  parser.on("cdata", text);
  parser.on("closetag", () => {
    const { path, key, text } = stack.pop();
    if (key) {
      const target = metadata.has(path) ? report : row;
      if (Object.hasOwn(target, key) || !text.trim()) invalid();
      target[key] = text.trim();
    }
    if (path !== "feedback/record") return;
    if (!/^[1-9]\d{0,6}$/.test(row.count) ||
      ![row.dkim, row.spf].every((result) => result === "pass" || result === "fail")) invalid();
    const count = Number(row.count);
    messages += count;
    if (messages > 1000000) invalid();
    // DMARC requires one aligned method. This statistic never changes the
    // portfolio guard's stricter rule requiring both authentication methods.
    if (row.dkim === "fail" && row.spf === "fail") failures += count;
    row = null;
  });
  parser.write(xml).close();
  const domain = report.domain?.toLowerCase();
  const begin = Number(report.begin);
  const end = Number(report.end);
  if (!domains.includes(domain) || !messages || !report.id ||
    ![report.begin, report.end].every((s) => /^\d{10}$/.test(s)) ||
    end < begin || end - begin > 7 * 86400 || end * 1000 > now + 300000 ||
    end * 1000 < now - 30 * 86400000) invalid();
  return { domain, id: report.id, messages, failures, begin, end };
}
