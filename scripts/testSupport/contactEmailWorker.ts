import { onRequest as verify } from "../../functions/api/contact/verify";
import { onRequest as deliver } from "../../functions/api/contact";
import type { ContactEnv } from "../../functions/_shared/contact/contracts";

// Only this isolated test worker replaces network access. Captures never leave local workerd.
const requests: string[] = [];
let rejectOwnerOnce = false;
let invalidDomain = false;
const messages: Array<{ url: string; body: string; key: string | null }> = [];
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = String(input);
  requests.push(url);
  if (url.includes("siteverify")) {
    const body = JSON.parse(String(init?.body)) as { response: string };
    return Response.json({ success: true, hostname: "contact.test", action: "portfolio_contact", cdata: body.response });
  }
  if (url.includes("dns-query")) return Response.json(invalidDomain ? { Status: 3 } : { Status: 0, Answer: [{ type: 15, data: "10 mx.example.com." }] });
  if (url === "https://api.resend.com/emails") {
    messages.push({ url, body: String(init?.body), key: new Headers(init?.headers).get("Idempotency-Key") });
    const message = JSON.parse(String(init?.body)) as { subject?: string };
    if (rejectOwnerOnce && message.subject?.startsWith("New contact request")) { rejectOwnerOnce = false; return new Response(null, { status: 503 }); }
    return Response.json({ id: "fixture" });
  }
  throw new Error("Unexpected external request in contact fixture");
};

export default {
  async fetch(request: Request, env: ContactEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/fixture/requests") return Response.json(requests);
    if (url.pathname === "/fixture/config") {
      const config = await request.json() as { rejectOwnerOnce?: boolean; invalidDomain?: boolean };
      rejectOwnerOnce = config.rejectOwnerOnce ?? false;
      invalidDomain = config.invalidDomain ?? false;
      requests.length = 0;
      return Response.json({ ok: true });
    }
    if (url.pathname === "/fixture/messages") return Response.json(messages);
    if (url.pathname === "/fixture/reset") { messages.length = 0; requests.length = 0; rejectOwnerOnce = false; invalidDomain = false; return Response.json({ ok: true }); }
    if (url.pathname === "/api/contact/verify") return verify({ request, env });
    if (url.pathname === "/api/contact") return deliver({ request, env });
    return new Response(null, { status: 404 });
  }
};
