import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

// Keep JavaScript enabled while failing the real application bundles. Inline Next
// payloads and unrelated resources still execute/load as they do on the export.
export async function blockApplicationScripts(page: Page) {
  const blocked: string[] = [];
  await page.addInitScript(() => { (window as Window & { jsEnabledProbe?: boolean }).jsEnabledProbe = true; });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const documentOrigin = new URL(page.url() === "about:blank" ? request.url() : page.url()).origin;
    if (request.resourceType() === "script" && url.origin === documentOrigin &&
        url.pathname.startsWith("/_next/static/") && url.pathname.endsWith(".js")) {
      blocked.push(url.pathname);
      await route.abort("failed");
    } else {
      await route.continue();
    }
  });
  return blocked;
}

export async function expectBlockedApplicationScripts(page: Page, blocked: string[]) {
  await expect.poll(() => blocked.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as Window & { jsEnabledProbe?: boolean }).jsEnabledProbe)).toBe(true);
  // This queue is populated by executable inline scripts in the exported HTML.
  expect(await page.evaluate(() => Array.isArray((self as typeof self & { __next_f?: unknown }).__next_f))).toBe(true);
}

export async function failFeatureChunk(
  page: Page,
  route: "projects" | "research",
  marker: string,
  navigate: () => Promise<unknown> = () => page.goto(`/${route}`)
) {
  const outputDirectory = path.resolve(process.env.PLAYWRIGHT_RELEASE_OUT ?? "out");
  const [routeHtml, homeHtml] = await Promise.all([
    readFile(path.join(outputDirectory, `${route}.html`), "utf8"),
    readFile(path.join(outputDirectory, "index.html"), "utf8")
  ]);
  const scripts = (html: string) => [...html.matchAll(/<script[^>]+src="(\/_next\/static\/[^"?]+\.js)"/g)].map((match) => match[1]!);
  const shared = new Set(scripts(homeHtml));
  const routeOnly = scripts(routeHtml).filter((scriptPath) => !shared.has(scriptPath));
  const contents = await Promise.all(routeOnly.map((scriptPath) => readFile(path.join(outputDirectory, scriptPath.slice(1)), "utf8")));
  const featureChunk = routeOnly[contents.findIndex((content) => content.includes(marker))];
  if (!featureChunk) throw new Error(`Expected a ${route}-only exported chunk containing ${marker}.`);
  const blocked: string[] = [];
  const loaded: string[] = [];
  page.on("response", (response) => {
    const pathname = new URL(response.url()).pathname;
    if (shared.has(pathname) && response.ok()) loaded.push(pathname);
  });
  await page.route("**/*", async (intercepted) => {
    if (new URL(intercepted.request().url()).pathname === featureChunk && intercepted.request().resourceType() === "script") {
      blocked.push(featureChunk);
      await intercepted.abort("failed");
    } else await intercepted.continue();
  });
  await navigate();
  await expect.poll(() => blocked.length).toBeGreaterThan(0);
  await expect.poll(() => loaded.some((pathname) => pathname.includes("turbopack-"))).toBe(true);
  await expect.poll(() => loaded.some((pathname) => !pathname.includes("turbopack-"))).toBe(true);
}
