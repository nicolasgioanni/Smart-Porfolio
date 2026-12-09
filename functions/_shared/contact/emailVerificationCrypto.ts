import { encodeBase64Url } from "./base64url";

// Each digest uses a domain-separated key derived from the server-only secret.
export async function digest(secret: string, domain: string, value: string): Promise<string> {
  const encoder = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode("portfolio-contact-email-verification:v1"),
      info: encoder.encode(domain)
    },
    material,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return encodeBase64Url(new Uint8Array(signature));
}

export function randomCode(): string {
  const bytes = new Uint32Array(1);
  // Reject the incomplete tail to avoid modulo bias.
  do {
    crypto.getRandomValues(bytes);
  } while (bytes[0] >= 4_200_000_000);
  return String(bytes[0] % 100_000_000).padStart(8, "0");
}

export function randomProof(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export function normalizedEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Preserve the local part when binding proof; only the domain is case-insensitive.
export function mailbox(email: string): string {
  const address = email.trim();
  const at = address.lastIndexOf("@");
  return `${address.slice(0, at)}@${address.slice(at + 1).toLowerCase()}`;
}
