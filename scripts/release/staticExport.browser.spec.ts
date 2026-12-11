import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { selectHomeContent } from "../../src/features/home/content/selectHomeContent";
import { selectProjectDetailContent } from "../../src/features/projects/content/selectProjectDetailContent";
import { getProjectVisual } from "../../src/features/projects/selectors/projectVisualRegistry";
import { selectExperienceDetailContent } from "../../src/features/experience/content/selectExperienceDetailContent";
import { selectRecommendationDetailContent } from "../../src/features/recommendations/content/selectRecommendationContent";
import type { DetailModeContent } from "../../src/lib/content/detailNarratives";
import { getExperienceModeContent } from "../../src/features/experience/content/experienceNarratives";
import { getResearchModeContent } from "../../src/features/research/content/researchNarratives";
import { selectResearchDetailContent } from "../../src/features/research/content/selectResearchDetailContent";
import { getResearchGraphicalAbstract } from "../../src/features/research/content/researchGraphicalAbstracts";
import { getResearchDisplayTitle } from "../../src/features/research/content/researchNarratives";
import { getResearchVideo } from "../../src/features/research/content/researchVideos";
import { resolveRouteHeaderContent } from "../../src/lib/content/routeHeaderContent";
import { siteRoutePaths, siteRoutes } from "../../src/lib/routing/siteRoutes";
import { readGeneratedPortfolioContent } from "../../tests/e2e/generatedContent";
import { installTurnstileMock } from "../../tests/e2e/browserTest";
import { openNativeFooter } from "../../tests/e2e/nativeFooter";
import { selectThemeWithChooser } from "../../tests/e2e/themePreference";
import { inlineScriptSources } from "./csp.mjs";
import { getRecommendationVerificationUrl } from "../../src/features/recommendations/content/recommendationVerification";
import { blockApplicationScripts, expectBlockedApplicationScripts, failFeatureChunk } from "./staticExportFaults";
import { getProjectDiagramAction } from "../../src/features/projects/selectors/projectActions";

function scriptSource(policy: string) {
  return policy.match(/(?:^|;)\s*script-src\s+([^;]+)/)?.[1] ?? "";
}

function scriptHash(content: string) {
  return `'sha256-${createHash("sha256").update(content, "utf8").digest("base64")}'`;
}

function policyForRoute(headers: string, route: string) {
  const escapedRoute = route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = headers.match(new RegExp(
    `^${escapedRoute}\\n  ! Content-Security-Policy\\n  Content-Security-Policy: (.+)$`,
    "m"
  ));
  if (!match?.[1]) throw new Error(`Expected a generated CSP replacement rule for ${route}.`);
  return match[1];
}

test("serves the sealed Pages export with the generated route CSP", async ({ page }) => {
  const response = await page.goto("/");
  expect(response).not.toBeNull();
  expect((await response!.headersArray()).filter((header) => header.name.toLowerCase() === "content-security-policy")).toHaveLength(1);
  expect(response!.headers()["content-security-policy"]).toContain("script-src 'self'");
  expect(response!.headers()["content-security-policy"]).not.toContain("script-src 'self' 'unsafe-inline'");
  await expect(page.getByRole("heading", { level: 1, name: /^Hi, I’m/ })).toBeVisible();
});

async function expectStaticProjects(page: Page) {
  const projects = selectProjectDetailContent(readGeneratedPortfolioContent());
  const cards = page.locator("main article.project-card--showcase:visible");
  await expect(cards).toHaveCount(projects.length);
  if (!projects.length) {
    await expect(page.getByRole("status")).toHaveText("Project entries will appear here when content is available.");
  }
  for (const [index, project] of projects.entries()) {
    const card = cards.nth(index);
    await expect(card.getByRole("heading", { level: 2, name: project.title, exact: true })).toBeVisible();
    if (getProjectVisual(project.id)) {
      await expect(card.locator(".project-visual-static__preview")).toBeVisible();
      const details = card.locator("details.project-visual-static__details");
      await expect(details).toHaveCount(1);
      await expect(details).not.toHaveAttribute("open", "");
      await details.locator("summary").press("Enter");
      await expect(details).toHaveAttribute("open", "");
      await expect(details.locator(".project-diagram")).toBeVisible();
      const source = getProjectDiagramAction(project.links);
      if (source) await expect(details.locator("a.project-visual-switcher__media-link")).toHaveAttribute("href", source.link.url);
      await details.locator("summary").press("Enter");
      await expect(details).not.toHaveAttribute("open", "");
    }
  }
}

async function expectStaticNarrative(page: Page, depth: Locator, narrative: DetailModeContent) {
  if (narrative.summary) await expect(depth.getByText(narrative.summary, { exact: true }).first()).toBeVisible();
  for (const section of narrative.sections) {
    const disclosure = depth.locator("details").filter({ has: page.getByText(section.title, { exact: true }) }).first();
    const summary = disclosure.locator("summary");
    await expect(summary).toBeVisible();
    if (section.signal) await expect(summary).toContainText(section.signal);
    if (section.lead) await expect(disclosure.getByText(section.lead, { exact: true })).toBeHidden();
    await summary.focus();
    await page.keyboard.press("Enter");
    if (section.lead) await expect(disclosure.getByText(section.lead, { exact: true })).toBeVisible();
    for (const detail of section.details) await expect(disclosure.getByText(detail, { exact: true })).toBeVisible();
    if (section.tools?.length) await expect(disclosure.getByText(`Tools: ${section.tools.join(", ")}`, { exact: true })).toBeVisible();
    await page.keyboard.press("Enter");
    if (section.lead) await expect(disclosure.getByText(section.lead, { exact: true })).toBeHidden();
  }
}

async function expectStaticHome(page: Page) {
  const home = selectHomeContent(readGeneratedPortfolioContent());
  const main = page.locator("main");
  await expect(main.getByRole("heading", { level: 1, name: /^Hi, I’m/ })).toBeVisible();
  await expect(main.locator(".home-overview-grid .home-section__header").getByRole("heading", { name: "Education", exact: true })).toBeVisible();
  const cards = main.locator(".home-education-item:visible");
  await expect(cards).toHaveCount(home.education.length);
  if (!home.education.length) await expect(main.getByText("Education rows will appear here when content is available.", { exact: true }).filter({ visible: true })).toBeVisible();
  for (const [index, item] of home.education.entries()) {
    await expect(cards.nth(index).getByRole("heading", { name: item.institution, exact: true })).toBeVisible();
    if (!item.bullets.length) continue;
    const disclosure = cards.nth(index).locator("details");
    await disclosure.locator("summary").click();
    await expect(disclosure.getByText(item.bullets[0]!, { exact: true })).toBeVisible();
    await disclosure.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(disclosure).not.toHaveAttribute("open", "");
  }
  for (const project of home.projects) {
    const card = page.locator("main article.home-project-card:visible").filter({ has: page.getByRole("heading", { name: project.title, exact: true }) });
    for (const skill of project.homeSkills.slice(0, 3)) {
      if (!skill.summary?.trim() || !skill.details?.trim()) continue;
      const disclosure = card.locator("details").filter({ has: page.getByText(skill.name, { exact: true }) });
      await disclosure.locator("summary").click();
      await expect(disclosure.getByText(skill.details, { exact: true })).toBeVisible();
      await disclosure.locator("summary").click();
      await expect(disclosure).not.toHaveAttribute("open", "");
    }
  }
  for (const group of home.skillGroups) for (const skill of group.skills) {
    if (!skill.summary?.trim() || !skill.proficiency?.trim() || !skill.whereUsed?.trim()) continue;
    const disclosure = page.locator("main .skills-group:visible details").filter({ has: page.getByText(skill.name, { exact: true }) });
    await disclosure.locator("summary").click();
    await expect(disclosure.getByText(skill.whereUsed, { exact: true })).toBeVisible();
    await disclosure.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(disclosure).not.toHaveAttribute("open", "");
  }
}

async function expectStaticResearch(page: Page) {
  const research = selectResearchDetailContent(readGeneratedPortfolioContent());
  const cards = page.locator("main article.research-project:visible");
  await expect(cards).toHaveCount(research.length);
  if (!research.length) {
    await expect(page.getByRole("status")).toHaveText("Research entries will appear here when content is available.");
  }
  for (const [index, item] of research.entries()) {
    const card = cards.nth(index);
    await expect(card.getByRole("heading", { level: 2, name: getResearchDisplayTitle(item), exact: true })).toBeVisible();
    for (const mode of ["overview", "technical"] as const) {
      const narrative = getResearchModeContent(item, mode);
      const depth = card.locator("section").filter({ has: page.getByRole("heading", { name: mode === "overview" ? "Overview" : "Technical", exact: true }) });
      if (narrative.summary) await expect(depth.getByText(narrative.summary, { exact: true }).first()).toBeVisible();
    }
    const abstract = getResearchGraphicalAbstract(item);
    const video = getResearchVideo(item);
    if (abstract) {
      const image = card.locator(".research-abstract__thumbnail");
      await expect(image).toBeVisible();
      await expect(image).toHaveAttribute("src", abstract.src);
      await image.evaluate((element) => element.scrollIntoView({ behavior: "instant", block: "center" }));
      await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
    }
    if (video) {
      const player = card.locator("video.research-video-player__media");
      await expect(player).toBeVisible();
      await expect(player).toHaveAttribute("controls", "");
      await expect(player.locator("source")).toHaveAttribute("src", video.src);
      await expect(player.locator('track[kind="captions"]')).toHaveAttribute("src", video.captionsSrc);
      const videoResponse = await page.request.get(video.src, { headers: { Range: "bytes=0-0" } });
      expect(videoResponse.ok()).toBe(true);
      expect(videoResponse.headers()["content-type"]).toContain(video.mimeType);
      const captions = await page.request.get(video.captionsSrc);
      expect(captions.ok()).toBe(true);
      expect(await captions.text()).toMatch(/^\uFEFF?WEBVTT/);
      const transcript = await page.request.get(video.transcriptSrc);
      expect(transcript.ok()).toBe(true);
      expect((await transcript.text()).trim().length).toBeGreaterThan(0);
    }
  }
}

test("serves every published static route without JavaScript", async ({ browser }) => {
  const content = readGeneratedPortfolioContent();
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    for (const route of siteRoutePaths) {
      const response = await page.goto(route);
      expect(response?.ok()).toBe(true);
      const main = page.locator("main");
      await expect(main).toHaveCount(1);
      expect(await page.title()).toContain("Nicolas Gioanni");
      const header = resolveRouteHeaderContent(route, content);
      if (header) {
        await expect(main.getByRole("heading", { level: 1, name: header.title, exact: true })).toBeVisible();
        await expect(main.getByText(header.description, { exact: true }).filter({ visible: true })).toBeVisible();
      } else {
        await expectStaticHome(page);
      }
      if (route === siteRoutes.experience) {
        for (const [index, item] of selectExperienceDetailContent(content).entries()) {
          const card = main.locator("article.experience-card").nth(index);
          await expect(card.getByRole("heading", { name: item.title, exact: true })).toBeVisible();
          for (const mode of ["overview", "technical"] as const) {
            const narrative = getExperienceModeContent(item, mode);
            const depth = card.locator("section").filter({ has: page.getByRole("heading", { name: mode === "overview" ? "Overview" : "Technical", exact: true }) });
            if (narrative.summary) await expect(depth.getByText(narrative.summary, { exact: true }).first()).toBeVisible();
          }
        }
      }
      if (route === siteRoutes.recommendations) {
        for (const item of selectRecommendationDetailContent(content)) {
          const card = main.locator("article.recommendation-card").filter({ has: page.getByRole("heading", { name: item.recommenderName, exact: true }) });
          await expect(card.locator("blockquote")).toHaveText(item.fullQuote);
          await expect(card.locator("button:not(:disabled)")).toHaveCount(0);
        }
      }
      if (route === siteRoutes.projects) await expectStaticProjects(page);
      if (route === siteRoutes.research) await expectStaticResearch(page);
      await openNativeFooter(page);
      for (const label of ["Notices", "Resources"]) {
        const navigation = page.getByRole("navigation", { name: label });
        await expect(navigation).toBeVisible();
        expect(await navigation.getByRole("link").count()).toBeGreaterThan(0);
        await expect(navigation.getByRole("link").first()).toBeVisible();
      }
    }
  } finally { await context.close(); }
});

for (const route of [siteRoutes.experience, siteRoutes.research]) {
  test(`exposes every ${route} narrative section without JavaScript`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "no-preference" });
    const page = await context.newPage();
    try {
      await page.goto(route);
      await expectRouteNarratives(page, route);
    } finally { await context.close(); }
  });
}

test("keeps native disclosures usable on narrow screens", async ({ browser }) => {
  for (const width of [320, 390]) {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width, height: 844 }, reducedMotion: "no-preference" });
    const page = await context.newPage();
    try {
      for (const route of ["/", "/experience", "/research"]) {
        await page.goto(route);
        if (route === "/") {
          const footer = page.getByRole("contentinfo");
          const nativeButton = await footer.locator("summary").boundingBox();
          const copyright = await footer.locator(".blob-footer__copyright").boundingBox();
          expect(nativeButton!.height).toBeGreaterThanOrEqual(44);
          expect(nativeButton!.x).toBeGreaterThan(copyright!.x + copyright!.width);
          expect(nativeButton!.y).toBeLessThan(copyright!.y + copyright!.height);
          const home = selectHomeContent(readGeneratedPortfolioContent());
          const projectDetails = home.projects.flatMap((project) => project.homeSkills.slice(0, 3))
            .filter((skill) => skill.summary?.trim() && skill.details?.trim()).length;
          const skillDetails = home.skillGroups.flatMap((group) => group.skills)
            .filter((skill) => skill.summary?.trim() && skill.proficiency?.trim() && skill.whereUsed?.trim()).length;
          await expect(page.locator(".home-project-card__skills--static details")).toHaveCount(projectDetails);
          await expect(page.locator(".skills-group--static details")).toHaveCount(skillDetails);
        }
        const disclosures = page.locator("main details");
        const summaries = disclosures.locator("summary");
        const geometry = await summaries.evaluateAll((elements) => elements.map((element) => {
          const bounds = element.getBoundingClientRect();
          return { text: element.textContent, width: bounds.width, height: bounds.height };
        }));
        for (const target of geometry) {
          expect(target.width, `${route} ${target.text} visible`).toBeGreaterThan(0);
          expect(target.height, `${route} ${target.text} target height`).toBeGreaterThanOrEqual(44);
        }
        const samples = route === "/"
          ? [disclosures.first(), page.locator(".home-project-card__skills--static details").first(), page.locator(".skills-group--static details").first()]
          : [disclosures.first(), disclosures.last()];
        for (const disclosure of samples) {
          if (!await disclosure.count()) continue;
          const summary = disclosure.locator("summary").first();
          await summary.focus();
          await page.keyboard.press("Enter");
          await expect(disclosure).toHaveAttribute("open", "");
          const content = disclosure.locator("p, li").first();
          if (await content.count()) await expect(content).toBeVisible();
          expect(await disclosure.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            for (let parent = element.parentElement; parent; parent = parent.parentElement) {
              const style = getComputedStyle(parent);
              const parentBounds = parent.getBoundingClientRect();
              if (["hidden", "clip"].includes(style.overflowY) && bounds.bottom > parentBounds.bottom + 1) return false;
              if (["hidden", "clip"].includes(style.overflowX) && (bounds.left < parentBounds.left - 1 || bounds.right > parentBounds.right + 1)) return false;
            }
            return true;
          }), `${route} ${await summary.innerText()} is not clipped`).toBe(true);
          await page.keyboard.press("Enter");
          await expect(disclosure).not.toHaveAttribute("open", "");
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
    } finally { await context.close(); }
  }
});

test("retains compact hydrated Home project cards on phones", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  try {
    await page.goto("/");
    await expect(page.locator(".home-project-card__skills--static:visible")).toHaveCount(0);
    for (const skills of await page.locator(".home-project-card__skills").all()) await expect(skills).toBeHidden();
  } finally { await context.close(); }
});

test("exposes project architecture disclosures without JavaScript", async ({ browser }) => {
  const projects = selectProjectDetailContent(readGeneratedPortfolioContent());
  const knownProjects = projects.filter((project) => getProjectVisual(project.id));
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 844 } });
  const page = await context.newPage();
  try {
    await page.goto("/projects");
    await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
    await expect(page.locator(".project-visual-static__details")).toHaveCount(knownProjects.length);
    for (const project of knownProjects) {
      const visual = getProjectVisual(project.id)!;
      const disclosure = page.locator(".project-visual-static__details").filter({ has: page.locator(`.project-diagram--${project.id}`) });
      const diagram = disclosure.locator(".project-diagram");
      await disclosure.locator("summary").click();
      await expect(disclosure).toHaveAttribute("open", "");
      await expect(diagram).toBeVisible();
      for (const node of visual.diagram.nodes) {
        const item = diagram.locator(`.project-diagram__node--${node.slot}`);
        await expect(item.locator(".project-diagram__label")).toHaveText(node.label);
        await expect(item.locator(".project-diagram__role")).toHaveText(node.role);
        await expect(item).toBeVisible();
        expect(await item.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return Array.from(element.children).every((child) => {
            const text = child as HTMLElement;
            const bounds = text.getBoundingClientRect();
            return bounds.top >= box.top - 1 && bounds.bottom <= box.bottom + 1 &&
              bounds.left >= box.left - 1 && bounds.right <= box.right + 1 &&
              text.scrollWidth <= text.clientWidth + 1;
          });
        }), `${project.id} ${node.label} is contained`).toBe(true);
      }
      const source = getProjectDiagramAction(project.links);
      if (source) await expect(disclosure.locator("a.project-visual-switcher__media-link")).toHaveAttribute("href", source.link.url);
    }
  } finally { await context.close(); }
});

test("keeps exported Projects architecture usable when application scripts fail", async ({ page }) => {
  const blocked = await blockApplicationScripts(page);
  await page.goto("/projects");
  await expectBlockedApplicationScripts(page, blocked);
  await expectStaticProjects(page);
});

test("keeps exported Home disclosures usable when application scripts fail", async ({ page }) => {
  const blocked = await blockApplicationScripts(page);
  await page.goto("/");
  await expectBlockedApplicationScripts(page, blocked);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
  await expectStaticHome(page);
});

for (const route of [siteRoutes.experience, siteRoutes.research]) {
  test(`keeps exported ${route} evidence usable when application scripts fail`, async ({ page }) => {
    const blocked = await blockApplicationScripts(page);
    await page.goto(route);
    await expectBlockedApplicationScripts(page, blocked);
    if (route === siteRoutes.research) await expectStaticResearch(page);
    await expectRouteNarratives(page, route);
  });
}

test("keeps exported recommendations, footer links and contact email usable when application scripts fail", async ({ page }) => {
  const blocked = await blockApplicationScripts(page);
  const content = readGeneratedPortfolioContent();
  await page.goto("/recommendations");
  await expectBlockedApplicationScripts(page, blocked);
  const recommendations = selectRecommendationDetailContent(content);
  const cards = page.locator("main article.recommendation-card:visible");
  await expect(cards).toHaveCount(recommendations.length);
  for (const item of recommendations) {
    const card = cards.filter({ has: page.getByRole("heading", { name: item.recommenderName, exact: true }) });
    const disclosure = card.locator("details");
    if (await disclosure.count()) {
      if (await disclosure.evaluate((element: HTMLDetailsElement) => element.open)) {
        await disclosure.locator("summary").click();
        await expect(disclosure).not.toHaveAttribute("open", "");
      }
      await disclosure.locator("summary").click();
      await expect(disclosure).toHaveAttribute("open", "");
    }
    const quote = card.locator("blockquote:visible");
    await expect(quote).toHaveText(item.fullQuote);
    expect(await quote.evaluate((element) => {
      for (let current: Element | null = element; current && current !== element.closest("article"); current = current.parentElement) {
        const style = getComputedStyle(current);
        if (["hidden", "clip"].includes(style.overflowY) && current.scrollHeight > current.clientHeight + 1) return false;
      }
      return true;
    })).toBe(true);
    if (item.linkedinUrl) await expect(card.getByRole("link", { name: `View ${item.recommenderName}'s LinkedIn profile` })).toHaveAttribute("href", item.linkedinUrl);
    const source = getRecommendationVerificationUrl(item);
    if (source) await expect(card.getByRole("link", { name: `View ${item.recommenderName}'s recommendation on LinkedIn` })).toHaveAttribute("href", source);
  }
  await openNativeFooter(page);
  const notices = page.getByRole("navigation", { name: "Notices" }).filter({ visible: true });
  const resources = page.getByRole("navigation", { name: "Resources" }).filter({ visible: true });
  for (const [label, href] of [["Contact & Communication Terms", siteRoutes.contactTerms], ["Site Terms & Accuracy", "/terms"], ["Privacy Notice", "/privacy"], ["Security & Responsible Disclosure", "/security"]]) {
    await expect(notices.getByRole("link", { name: label, exact: true })).toHaveAttribute("href", href);
  }
  await expect(resources.getByRole("link", { name: "Contact Form", exact: true })).toHaveAttribute("href", siteRoutes.contact);
  for (const link of content.links.filter((entry) => entry.showInFooter && ["github", "linkedin"].includes(entry.kind.toLowerCase()))) {
    await expect(resources.getByRole("link", { name: link.label, exact: true })).toHaveAttribute("href", link.url);
  }
  const setting = (value: string | number | boolean | undefined) => typeof value === "string" && value.trim() ? value.trim() : undefined;
  const repository = setting(content.siteSettings.repositoryUrl) ?? content.links.find((link) => ["repository", "source", "github_repository"].includes(link.kind.toLowerCase()))?.url;
  if (repository) await expect(resources.getByRole("link", { name: "Source Code", exact: true })).toHaveAttribute("href", repository);
  const licenseName = setting(content.siteSettings.licenseName);
  const licenseUrl = setting(content.siteSettings.licenseUrl);
  if (licenseName && licenseUrl) {
    await expect(resources.getByRole("link", { name: /license$/i.test(licenseName) ? licenseName : `${licenseName} License`, exact: true })).toHaveAttribute("href", licenseUrl);
  }
  const contactEmail = setting(content.siteSettings.legalContactEmail) ?? content.profile.email;
  if (contactEmail) await expect(resources.getByRole("link", { name: contactEmail, exact: true })).toHaveAttribute("href", `mailto:${contactEmail}`);
  const previouslyBlocked = blocked.length;
  await page.goto("/contact");
  await expect.poll(() => blocked.length).toBeGreaterThan(previouslyBlocked);
  await expectBlockedApplicationScripts(page, blocked);
  const header = resolveRouteHeaderContent(siteRoutes.contact, content);
  if (!header) throw new Error("Expected an authored Contact header.");
  await expect(page.locator("main").getByRole("heading", { level: 1, name: header.title, exact: true })).toBeVisible();
  if (contactEmail) {
    const mail = page.locator("main a[href^='mailto:']").filter({ visible: true });
    await expect(mail.first()).toBeVisible();
    await expect(mail.first()).toHaveAttribute("href", new RegExp(`^mailto:${contactEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\?|$)`));
  }
});

async function expectRouteNarratives(page: Page, route: typeof siteRoutes.experience | typeof siteRoutes.research) {
  const content = readGeneratedPortfolioContent();
  if (route === siteRoutes.research) {
    const items = selectResearchDetailContent(content);
    const cards = page.locator("main article.research-project:visible");
    await expect(cards).toHaveCount(items.length);
    for (const [index, item] of items.entries()) {
      const card = cards.nth(index);
      await expect(card.getByRole("heading", { name: getResearchDisplayTitle(item), exact: true })).toBeVisible();
      for (const mode of ["overview", "technical"] as const) {
        const depth = card.locator("section").filter({ has: page.getByRole("heading", { name: mode === "overview" ? "Overview" : "Technical", exact: true }) });
        await expectStaticNarrative(page, depth, getResearchModeContent(item, mode));
      }
    }
  } else {
    const items = selectExperienceDetailContent(content);
    const cards = page.locator("main article.experience-card:visible");
    await expect(cards).toHaveCount(items.length);
    for (const [index, item] of items.entries()) {
      const card = cards.nth(index);
      await expect(card.getByRole("heading", { name: item.title, exact: true })).toBeVisible();
      for (const mode of ["overview", "technical"] as const) {
        const depth = card.locator("section").filter({ has: page.getByRole("heading", { name: mode === "overview" ? "Overview" : "Technical", exact: true }) });
        await expectStaticNarrative(page, depth, getExperienceModeContent(item, mode));
      }
    }
  }
}

for (const entry of ["direct request", "link from hydrated Home"]) {
  test(`keeps Projects usable after a failed feature script on a ${entry}`, async ({ page }) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "document") requests.push(new URL(request.url()).pathname);
    });
    await failFeatureChunk(page, "projects", "project-visual-switcher", async () => {
      if (entry === "direct request") {
        await page.goto(siteRoutes.projects);
      } else {
        await page.goto(siteRoutes.home);
        await expect(page.locator(".blob-footer__toggle")).toBeVisible();
        await page.getByRole("link", { name: "View Projects", exact: true }).click();
      }
    });
    await expect(page).toHaveURL(/\/projects\/?$/);
    await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
    const known = selectProjectDetailContent(readGeneratedPortfolioContent()).filter((project) => getProjectVisual(project.id));
    const disclosures = page.locator("main details.project-visual-static__details:visible");
    await expect(disclosures).toHaveCount(known.length);
    if (known.length) {
      const summary = disclosures.first().locator("summary");
      await summary.focus();
      await summary.press("Enter");
      await expect(disclosures.first().locator(".project-diagram")).toBeVisible();
      await summary.press("Space");
      await expect(disclosures.first()).not.toHaveAttribute("open", "");
    }
    expect(requests.filter((path) => path.replace(/\/$/, "") === siteRoutes.projects).length).toBeLessThanOrEqual(1);
  });
}

test("keeps Research evidence and native media usable when its feature chunk fails", async ({ page }) => {
  await failFeatureChunk(page, "research", "research-video-player");
  // The footer toggle is rendered by a mounted effect, not by the server HTML.
  await expect(page.locator(".blob-footer__toggle")).toBeVisible();
  await expect(page.locator("main .research-skeleton:visible, main .skeleton-page:visible")).toHaveCount(0);
  await expectStaticResearch(page);
  await expectRouteNarratives(page, siteRoutes.research);
});

test("preserves an open Home disclosure when delayed application scripts hydrate", async ({ page }) => {
  let releaseScripts!: () => void;
  const gate = new Promise<void>((resolve) => { releaseScripts = resolve; });
  const delayed: string[] = [];
  await page.route("**/_next/static/**/*.js", async (route) => {
    delayed.push(route.request().url());
    await gate;
    await route.continue();
  });
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect.poll(() => delayed.length).toBeGreaterThan(0);
    const disclosure = page.locator("main details.home-education-item__disclosure:visible").first();
    await expect(disclosure).toBeVisible();
    await disclosure.locator("summary").click();
    await expect(disclosure).toHaveAttribute("open", "");
    const skill = selectHomeContent(readGeneratedPortfolioContent()).projects.flatMap((project) => project.homeSkills.slice(0, 3)).find((item) => item.summary?.trim() && item.details?.trim());
    const nativeSkill = page.locator(".home-project-card__skills--static details").filter({ has: page.getByText(skill?.name ?? "", { exact: true }) }).first();
    if (skill) {
      await nativeSkill.locator("summary").click();
      await expect(nativeSkill.getByText(skill.details!, { exact: true })).toBeVisible();
    }
    releaseScripts();
    await expect(page.locator(".blob-footer__toggle")).toBeVisible();
    if (skill) {
      await expect(nativeSkill).toHaveAttribute("open", "");
      await expect(nativeSkill.getByText(skill.details!, { exact: true })).toBeVisible();
    }
    await expect(disclosure).not.toHaveAttribute("data-enhanced", "true");
    await expect(disclosure).toHaveAttribute("open", "");
    await disclosure.locator("summary").click();
    await expect(disclosure).not.toHaveAttribute("open", "");
    if (skill) {
      await nativeSkill.locator("summary").click();
      await expect(nativeSkill).not.toHaveAttribute("open", "");
    }
    await page.locator("main h1").click();
    await expect(disclosure).toHaveAttribute("data-enhanced", "true");
    await expect(disclosure.locator("summary")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator(".home-project-card__skills--static:visible")).toHaveCount(0);
    await expect(page.locator("main .home-education-item:visible")).toHaveCount(selectHomeContent(readGeneratedPortfolioContent()).education.length);
  } finally { releaseScripts(); }
});

test("hydrates and navigates the sealed export without CSP violations", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    (window as Window & { cspViolations?: string[] }).cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => (window as Window & { cspViolations?: string[] }).cspViolations?.push(event.violatedDirective));
  });
  await page.goto("/");
  await selectThemeWithChooser(page, "dark");
  await page.evaluate(() => { (window as Window & { exportDocumentMarker?: Document }).exportDocumentMarker = document; });
  await page.getByRole("link", { name: "View Projects", exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/?$/);
  await expect(page.locator("main").getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => (window as Window & { exportDocumentMarker?: Document }).exportDocumentMarker === document)).toBe(true);
  expect(await page.evaluate(() => (window as Window & { cspViolations?: string[] }).cspViolations ?? [])).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("blocks an unauthorized inline script under the sealed route policy", async ({ page }) => {
  await page.goto("/");
  await page.addScriptTag({ content: "window.__portfolioUnapprovedInlineScript = true;" }).catch(() => undefined);
  await expect.poll(() => page.evaluate(() => "__portfolioUnapprovedInlineScript" in window)).toBe(false);
});

test("blocks an inline script that belongs only to another route", async ({ page }) => {
  const outputDirectory = path.resolve(process.env.PLAYWRIGHT_RELEASE_OUT ?? "out");
  const [headers, homeHtml, contactHtml] = await Promise.all([
    readFile(path.join(outputDirectory, "_headers"), "utf8"),
    readFile(path.join(outputDirectory, "index.html"), "utf8"),
    readFile(path.join(outputDirectory, "contact.html"), "utf8")
  ]);
  const homeHashes = new Set(inlineScriptSources(homeHtml).map(scriptHash));
  const contactOnlyScript = inlineScriptSources(contactHtml).find((script: string) =>
    script.includes("self.__next_f.push") && !homeHashes.has(scriptHash(script))
  );
  if (!contactOnlyScript) throw new Error("Expected final contact HTML to contain a contact-only executable script.");

  const contactOnlyHash = scriptHash(contactOnlyScript);
  expect(policyForRoute(headers, "/")).not.toContain(contactOnlyHash);

  await page.goto("/");
  await page.evaluate(() => {
    const target = window as typeof window & { cspViolations?: string[] };
    target.cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => target.cspViolations?.push(event.violatedDirective));
  });
  await page.addScriptTag({ content: contactOnlyScript }).catch(() => undefined);
  await expect.poll(() => page.evaluate(() => (
    (window as typeof window & { cspViolations?: string[] }).cspViolations?.some(
      (directive) => directive.startsWith("script-src")
    ) ?? false
  ))).toBe(true);
});

test("keeps CSP hashes on explicit HTML aliases and missing-route 404 responses", async ({ page }) => {
  const aliasResponse = await page.goto("/index.html");
  const aliasPolicy = aliasResponse?.headers()["content-security-policy"];
  if (!aliasPolicy) throw new Error("Expected the Pages HTML alias response to include a CSP header.");
  expect(scriptSource(aliasPolicy)).toContain("'sha256-");
  expect(scriptSource(aliasPolicy)).not.toContain("'unsafe-inline'");

  const missingResponse = await page.goto("/a-route-that-is-not-exported");
  expect(missingResponse?.status()).toBe(404);
  const missingPolicy = missingResponse?.headers()["content-security-policy"];
  if (!missingPolicy) throw new Error("Expected the Pages 404 response to include a CSP header.");
  expect(scriptSource(missingPolicy)).toContain("'sha256-");
  expect(scriptSource(missingPolicy)).not.toContain("'unsafe-inline'");
  await expect(page.getByRole("button", { name: /choose color theme/i })).toBeVisible();
  await selectThemeWithChooser(page, "dark");
});

test("checks the sealed candidate Turnstile configuration and verification gate", async ({ page }) => {
  const configured = process.env.PLAYWRIGHT_RELEASE_TURNSTILE_ENABLED ?? "true";
  if (configured !== "true" && configured !== "false") throw new Error("Invalid sealed Turnstile expectation.");
  await installTurnstileMock(page, "provider-script");
  await page.route("**/api/contact/verify", (route) =>
    route.fulfill({ body: JSON.stringify({ ok: true }), contentType: "application/json", status: 200 })
  );

  const response = await page.goto("/contact");
  const policy = response?.headers()["content-security-policy"];
  if (!policy) throw new Error("Expected the Pages contact response to include a CSP header.");
  expect(scriptSource(policy)).toContain("https://challenges.cloudflare.com");
  if (configured === "false") {
    await expect(page.locator(".contact-turnstile")).toHaveAttribute("data-status", "unavailable");
    await expect(page.locator(".contact-turnstile [role=status]")).toHaveText("Verification is temporarily unavailable.");
    await expect(page.locator('script[src^="https://challenges.cloudflare.com/turnstile/"]')).toHaveCount(0);
    expect(await page.evaluate(() => Boolean(window.turnstile))).toBe(false);
    return;
  }
  await expect.poll(() => page.evaluate(() => Boolean(window.turnstile))).toBe(true);

  const challenge = page.getByRole("button", { name: "Complete test security check" });
  await expect(challenge).toBeVisible();
  await challenge.press("Enter");
  await expect(page.getByRole("heading", { name: "Tell me your name" })).toBeFocused();
});
