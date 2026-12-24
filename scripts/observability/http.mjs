// A single deadline covers headers and body, even if a fetcher ignores abort.
function cancel(stream) {
  try {
    void Promise.resolve(stream?.cancel()).catch(() => {});
  } catch {
    /* best effort */
  }
}

export async function getJson({ url, fetcher, headers, redirect, maxBytes, timeout, contentType, acceptResponse }) {
  const controller = new AbortController();
  let timer,
    response,
    reader,
    expired = false;
  const work = (async () => {
    response = await fetcher(url, { method: "GET", redirect, signal: controller.signal, headers });
    if (expired) {
      cancel(response.body);
      throw Error();
    }
    if (
      !acceptResponse(response) ||
      response.redirected ||
      !response.body ||
      !contentType.test(response.headers.get("content-type") ?? "")
    )
      throw Error();
    const length = response.headers.get("content-length");
    if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) throw Error();
    reader = response.body.getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (expired) throw Error();
      if (done) break;
      if (Object.prototype.toString.call(value) !== "[object Uint8Array]" || (size += value.byteLength) > maxBytes) throw Error();
      parts.push(value);
    }
    // Use the same bounded body reader in Node and in the scheduled Worker.
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of parts) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  })();
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      controller.abort();
      cancel(reader);
      cancel(response?.body);
      reject(Error());
    }, timeout);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
    controller.abort();
    cancel(reader);
    cancel(response?.body);
    void work.catch(() => {});
  }
}
