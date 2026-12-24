// Bind controller claims and samples to the same exact DNS before-image.
export async function hashRecord(record) {
  const bytes = new TextEncoder().encode(JSON.stringify([record.content, record.reportingUri]));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}
