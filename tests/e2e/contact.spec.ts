import { expect, test, triggerContactChallenge, type Page } from "./browserTest";
import {
  allowBrowserConsoleMessage,
  captureBrowserConsole,
  expectNoBrowserConsoleIssues
} from "./browserConsole";
import { settleLayout, settlePageEntryMotion } from "./settleLayout";
import { selectThemeWithChooser } from "./themePreference";

async function expectCompletionGeometry(page: Page) {
  const success = page.locator(".contact-success");
  await expect(success.locator(".contact-email-fallback")).toHaveCount(0);
  const geometry = await success.evaluate((root) => {
    const rect = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
    const check = rect(".contact-success__check");
    const heading = rect("h2");
    const counter = rect(".contact-step__counter");
    const actionsElement = root.querySelector(".contact-success__actions")!;
    const actions = actionsElement.getBoundingClientRect();
    const button = rect(".contact-success__actions button");
    const headerStyle = getComputedStyle(root.querySelector("header")!);
    const actionsStyle = getComputedStyle(actionsElement);
    const rootStyle = getComputedStyle(root);
    return {
      checkRight: check.right, headingLeft: heading.left,
      checkCenter: check.y + check.height / 2, headingCenter: heading.y + heading.height / 2,
      counterBottom: counter.bottom, checkTop: check.top,
      actionsCenter: actions.x + actions.width / 2, buttonCenter: button.x + button.width / 2,
      aboveButton: button.top - actions.top, belowButton: actions.bottom - button.bottom,
      borders: [headerStyle.borderTopWidth, headerStyle.borderBottomWidth, actionsStyle.borderTopWidth,
        actionsStyle.borderBottomWidth, rootStyle.borderTopWidth, rootStyle.borderBottomWidth]
    };
  });
  expect(geometry.checkRight).toBeLessThanOrEqual(geometry.headingLeft);
  expect(Math.abs(geometry.checkCenter - geometry.headingCenter)).toBeLessThan(1);
  expect(geometry.checkTop - geometry.counterBottom).toBeGreaterThanOrEqual(16);
  expect(Math.abs(geometry.actionsCenter - geometry.buttonCenter)).toBeLessThan(1);
  expect(geometry.aboveButton).toBeGreaterThanOrEqual(20);
  expect(geometry.belowButton).toBeGreaterThanOrEqual(20);
  expect(geometry.borders).toEqual(["0px", "0px", "1px", "0px", "0px", "0px"]);
}

async function verifyEmail(page: Page) {
  await page.getByRole("button", { name: "Send verification code", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeFocused();
  const description = page.locator(".contact-step__heading > p");
  await expect.poll(() => description.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const segments = await page.locator(".contact-progress span").evaluateAll((elements) => elements.map((element) => {
    const box = element.getBoundingClientRect();
    return { top: box.top, width: box.width };
  }));
  expect(segments).toHaveLength(5);
  expect(new Set(segments.map((segment) => segment.top)).size).toBe(1);
  expect(Math.max(...segments.map((segment) => segment.width)) - Math.min(...segments.map((segment) => segment.width))).toBeLessThan(1);
  const code = page.getByLabel("Verification code");
  await expect(code).toHaveAttribute("inputmode", "numeric");
  await code.fill("1234-5678");
  await page.getByRole("button", { name: "Verify code" }).click();
  await expect(page.getByRole("heading", { name: "Your message" })).toBeFocused();
}

async function gateGeometry(page: Page) {
  return page.locator(".contact-wizard, .contact-verification-gate > .contact-step__heading, .contact-verification-well, .contact-verification-gate > .contact-step__actions, .contact-email-fallback").evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      return [box.x + scrollX, box.y + scrollY, box.width, box.height].map((value) => Math.round(value * 10) / 10);
    })
  );
}

for (const width of [1280, 390, 320]) {
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`keeps verification geometry at ${width}px with ${reducedMotion} motion`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion });
      let releaseResponse: (() => void) | undefined;
      let attempts = 0;
      await page.route("**/api/contact/verify", async (route) => {
        attempts += 1;
        await new Promise<void>((resolve) => { releaseResponse = resolve; });
        await route.fulfill({
          body: JSON.stringify(attempts === 1 ? { ok: false, error: "verification_unavailable" } : { ok: true }),
          contentType: "application/json", status: attempts === 1 ? 503 : 200
        });
      });
      await page.goto("/contact");
      await settleLayout(page);
      await settlePageEntryMotion(page);
      const challenge = page.getByRole("button", { name: "Complete test security check" });
      await expect(challenge).toBeVisible();
      const availableWidth = await page.locator(".contact-turnstile__measurement").evaluate((element) => element.clientWidth);
      await expect(challenge).toHaveAttribute("data-size", availableWidth < 300 ? "compact" : "normal");
      expect((await page.locator(".contact-turnstile__widget").boundingBox())?.height).toBe(availableWidth < 300 ? 140 : 65);
      const geometry = await gateGeometry(page);
      expect(geometry).toHaveLength(5);

      for (const theme of ["light", "dark", "navy"] as const) {
        await selectThemeWithChooser(page, theme);
        await expect(challenge).toHaveAttribute("data-theme", theme === "light" ? "light" : "dark");
        expect(await gateGeometry(page)).toEqual(geometry);
      }
      await triggerContactChallenge(page, "expired");
      await expect(page.getByRole("alert").filter({ hasText: "Contact error." })).toContainText("security check expired");
      expect(await gateGeometry(page)).toEqual(geometry);
      await triggerContactChallenge(page, "shrink");
      expect(await gateGeometry(page)).toEqual(geometry);
      await page.getByRole("button", { name: "Run check again" }).press("Enter");
      await expect(page.locator(".contact-turnstile__status-row [role=status]")).toBeFocused();
      expect(await gateGeometry(page)).toEqual(geometry);
      await triggerContactChallenge(page, "error");
      expect(await gateGeometry(page)).toEqual(geometry);
      await page.getByRole("button", { name: "Run check again" }).press("Enter");
      await expect(page.locator(".contact-turnstile__status-row [role=status]")).toBeFocused();

      await challenge.press("Enter");
      await expect(page.locator(".contact-gate-status")).toHaveAttribute("data-status", "verifying");
      expect(await gateGeometry(page)).toEqual(geometry);
      await expect.poll(() => Boolean(releaseResponse)).toBe(true);
      releaseResponse!();
      await expect(page.locator(".contact-gate-status")).toHaveAttribute("data-status", "failed");
      expect(await gateGeometry(page)).toEqual(geometry);
      await expect(page.locator(".contact-wizard .contact-notice")).toHaveCount(0);
      await page.getByRole("button", { name: "Try security check again" }).press("Enter");
      expect(await gateGeometry(page)).toEqual(geometry);
      // Hold only application timers so the verified state can be measured before auto-advance.
      await page.clock.install({ time: new Date("2026-09-12T12:00:00Z") });
      await page.clock.pauseAt(new Date("2026-09-12T13:00:00Z"));
      releaseResponse = undefined;
      const verifiedWidgetRenderId = await challenge.getAttribute("data-render-id");
      if (!verifiedWidgetRenderId) throw new Error("Expected the test Turnstile widget render ID.");
      await challenge.press("Enter");
      await expect.poll(() => Boolean(releaseResponse)).toBe(true);
      releaseResponse!();
      await expect(page.locator(".contact-gate-status")).toHaveAttribute("data-status", "verified");
      await expect(challenge).toHaveAttribute("data-render-id", verifiedWidgetRenderId);
      expect(await gateGeometry(page)).toEqual(geometry);
      await page.getByRole("button", { name: "Continue" }).press("Enter");
      await expect(page.getByRole("heading", { name: "Tell me your name" })).toBeFocused();
    });
  }
}

async function contactTransitionGeometry(page: Page) {
  return page.locator(".contact-wizard, .contact-email-fallback").evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { height: box.height, y: box.y + window.scrollY };
    })
  );
}

test("animates the live contact step and card geometry, then rebases rapid changes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/contact/verify", (route) =>
    route.fulfill({ body: JSON.stringify({ ok: true }), contentType: "application/json", status: 200 })
  );
  await page.goto("/contact");
  await settleLayout(page);
  await page.getByRole("button", { name: "Complete test security check" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Tell me your name" })).toBeFocused();

  const frame = page.locator(".contact-step-frame");
  const initialGeometry = await contactTransitionGeometry(page);
  await page.getByLabel("First name").fill("Avery");
  await page.getByLabel("Last name").fill("Nguyen");
  await page.getByRole("button", { exact: true, name: "Continue" }).click();

  const transition = await frame.evaluate((element) => {
    const step = element.querySelector<HTMLElement>(".contact-step");
    for (const animation of [...element.getAnimations(), ...step!.getAnimations()]) animation.pause();
    return {
      animations: step?.getAnimations().map((animation) => (animation as CSSAnimation).animationName),
      height: element.getAttribute("style"),
      opacity: step ? Number(window.getComputedStyle(step).opacity) : 1,
      overflow: window.getComputedStyle(element).overflow,
      transform: step ? window.getComputedStyle(step).transform : "none"
    };
  });
  expect(transition.height).toContain("height:");
  expect(["clip", "hidden"]).toContain(transition.overflow);
  expect(transition.animations).toContain("page-body-enter");
  expect(transition.opacity < 1 || transition.transform !== "none").toBe(true);
  await expect(page.getByRole("heading", { name: "How can I reach you?" })).toBeFocused();

  await frame.evaluate((element) => {
    for (const animation of [...element.getAnimations(), ...element.querySelector<HTMLElement>(".contact-step")!.getAnimations()]) {
      animation.pause();
      animation.currentTime = 140;
    }
  });
  const middleGeometry = await contactTransitionGeometry(page);
  await frame.evaluate((element) => {
    for (const animation of [...element.getAnimations(), ...element.querySelector<HTMLElement>(".contact-step")!.getAnimations()]) {
      animation.finish();
    }
  });
  const finalGeometry = await contactTransitionGeometry(page);
  expect(middleGeometry[0].height).toBeGreaterThan(initialGeometry[0].height);
  expect(middleGeometry[0].height).toBeLessThan(finalGeometry[0].height);
  expect(middleGeometry[1].y).toBeGreaterThan(initialGeometry[1].y);
  expect(middleGeometry[1].y).toBeLessThan(finalGeometry[1].y);
  expect(finalGeometry[0].height).toBeGreaterThan(initialGeometry[0].height);
  await expect.poll(() => frame.evaluate((element) => element.style.height === "" && element.style.overflow === "")).toBe(true);
  await expect(frame.locator(".contact-step")).toHaveCount(1);

  const detailsGeometry = await contactTransitionGeometry(page);
  await page.getByRole("button", { name: "Back" }).click();
  await frame.evaluate((element) => {
    for (const animation of [...element.getAnimations(), ...element.querySelector<HTMLElement>(".contact-step")!.getAnimations()]) {
      animation.pause();
      animation.currentTime = 140;
    }
  });
  const shrinkGeometry = await contactTransitionGeometry(page);
  const measuredShrinkHeight = await frame.evaluate((element) => element.getBoundingClientRect().height);
  const namePresentationHeight = await page.evaluate(() => {
    const frame = document.querySelector<HTMLElement>(".contact-step-frame");
    const next = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((button) => button.textContent === "Continue");
    if (!frame || !next) throw new Error("Expected the active name step and Continue button.");
    const height = frame.getBoundingClientRect().height;
    next.click();
    return height;
  });
  expect(namePresentationHeight).toBeCloseTo(measuredShrinkHeight, 1);
  const rapidGrowStartHeight = await frame.evaluate((element) => Number.parseFloat(element.style.height));
  expect(rapidGrowStartHeight).toBeCloseTo(measuredShrinkHeight, 1);
  const rapidGrowPresentationHeight = await page.evaluate(() => {
    const frame = document.querySelector<HTMLElement>(".contact-step-frame");
    const back = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((button) => button.textContent === "Back");
    if (!frame || !back) throw new Error("Expected the active details step and Back button.");
    const height = frame.getBoundingClientRect().height;
    back.click();
    return height;
  });
  const rapidShrinkStartHeight = await frame.evaluate((element) => Number.parseFloat(element.style.height));
  if (Number.isFinite(rapidShrinkStartHeight)) {
    expect(rapidShrinkStartHeight).toBeCloseTo(rapidGrowPresentationHeight, 1);
  } else {
    expect(Math.abs(await frame.evaluate((element) => element.getBoundingClientRect().height) - rapidGrowPresentationHeight)).toBeLessThan(1);
  }
  await frame.evaluate((element) => element.getAnimations().forEach((animation) => animation.finish()));
  const nameGeometry = await contactTransitionGeometry(page);
  expect(shrinkGeometry[0].height).toBeLessThan(detailsGeometry[0].height);
  expect(shrinkGeometry[0].height).toBeGreaterThan(nameGeometry[0].height);
  expect(shrinkGeometry[1].y).toBeLessThan(detailsGeometry[1].y);
  expect(shrinkGeometry[1].y).toBeGreaterThan(nameGeometry[1].y);

  await expect(page.getByRole("heading", { name: "Tell me your name" })).toBeFocused();
  await expect(frame.locator(".contact-step")).toHaveCount(1);
  await expect.poll(() => frame.evaluate((element) => element.style.height === "" && element.style.overflow === "")).toBe(true);
  expect(await page.getByLabel("First name").inputValue()).toBe("Avery");
});

test("keeps contact step changes immediate with reduced motion and visible after a narrow-screen Back", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/contact/verify", (route) =>
    route.fulfill({ body: JSON.stringify({ ok: true }), contentType: "application/json", status: 200 })
  );
  await page.goto("/contact");
  await page.getByRole("button", { name: "Complete test security check" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Tell me your name" })).toBeFocused();
  await page.getByLabel("First name").fill("Avery");
  await page.getByLabel("Last name").fill("Nguyen");
  await page.getByRole("button", { exact: true, name: "Continue" }).press("Enter");

  const frame = page.locator(".contact-step-frame");
  await expect(frame.locator(".contact-step")).toHaveCSS("animation-name", "none");
  await expect.poll(() => frame.evaluate((element) => element.style.height === "" && element.style.overflow === "")).toBe(true);
  await page.getByLabel("Email address").fill("avery@example.com");
  await verifyEmail(page);
  await page.getByRole("textbox", { name: /^Message/ }).fill("A contact request with enough detail to wrap naturally on a narrow screen.");
  await page.getByRole("button", { name: "Review" }).press("Enter");
  await page.getByRole("button", { name: "Back" }).press("Enter");
  await page.getByRole("button", { name: "Back" }).press("Enter");

  const heading = page.getByRole("heading", { name: "How can I reach you?" });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(frame.locator(".contact-step")).toHaveCount(1);
  await expect.poll(() => frame.evaluate((element) => element.style.height === "" && element.style.overflow === "")).toBe(true);
});

test("interpolates the contact card on a narrow normal-motion layout", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/api/contact/verify", (route) =>
    route.fulfill({ body: JSON.stringify({ ok: true }), contentType: "application/json", status: 200 })
  );
  await page.goto("/contact");
  await page.getByRole("button", { name: "Complete test security check" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Tell me your name" })).toBeFocused();
  const frame = page.locator(".contact-step-frame");
  const before = await contactTransitionGeometry(page);
  await page.getByLabel("First name").fill("Avery");
  await page.getByLabel("Last name").fill("Nguyen");
  await page.getByRole("button", { exact: true, name: "Continue" }).click();
  await frame.evaluate((element) => {
    for (const animation of [...element.getAnimations(), ...element.querySelector<HTMLElement>(".contact-step")!.getAnimations()]) {
      animation.pause();
      animation.currentTime = 140;
    }
  });
  const middle = await contactTransitionGeometry(page);
  await frame.evaluate((element) => element.getAnimations().forEach((animation) => animation.finish()));
  const after = await contactTransitionGeometry(page);
  expect(middle[0].height).toBeGreaterThan(before[0].height);
  expect(middle[0].height).toBeLessThan(after[0].height);
  expect(middle[1].y).toBeGreaterThan(before[1].y);
  expect(middle[1].y).toBeLessThan(after[1].y);
  await expect(page.getByRole("heading", { name: "How can I reach you?" })).toBeFocused();
});

for (const { height, label, width } of [
  { height: 900, label: "desktop", width: 1280 },
  { height: 568, label: "phone", width: 320 }
]) {
  test(`restores settled normal-motion Back focus and values on ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.route("**/api/contact/verify", (route) =>
      route.fulfill({ body: JSON.stringify({ ok: true }), contentType: "application/json", status: 200 })
    );
    await page.goto("/contact");
    await page.getByRole("button", { name: "Complete test security check" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Tell me your name" })).toBeFocused();
    await page.getByLabel("First name").fill("Avery");
    await page.getByLabel("Last name").fill("Nguyen");
    await page.getByRole("button", { exact: true, name: "Continue" }).click();
    await page.getByLabel("Email address").fill("avery@example.com");
    await verifyEmail(page);
  await page.getByRole("textbox", { name: /^Message/ }).fill("A normal-motion Back focus regression check.");
    await page.getByRole("button", { exact: true, name: "Review" }).click();

    const back = page.getByRole("button", { exact: true, name: "Back" });
    await back.scrollIntoViewIfNeeded();
    await back.click();
    await back.click();

    const heading = page.getByRole("heading", { name: "How can I reach you?" });
    const frame = page.locator(".contact-step-frame");
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    await expect.poll(() => frame.evaluate((element) => element.style.height === "" && element.style.overflow === "")).toBe(true);
    await expect.poll(() => frame.evaluate((element) => element.scrollTop)).toBe(0);
    expect(await page.getByLabel("Email address").inputValue()).toBe("avery@example.com");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Your message" })).toBeFocused();
    expect(await page.getByRole("textbox", { name: /^Message/ }).inputValue()).toBe(
      "A normal-motion Back focus regression check."
    );
  });
}

test("opens contact terms in a new tab without changing a reviewed contact request", async ({ page }) => {
  await page.route("**/api/contact/verify", (route) =>
    route.fulfill({ body: JSON.stringify({ ok: true }), contentType: "application/json", status: 200 })
  );
  await page.goto("/contact");
  await settleLayout(page);
  await page.getByRole("button", { name: "Complete test security check" }).press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "Tell me your name" })).toBeFocused();
  await page.getByLabel("First name").fill("Avery");
  await page.getByLabel("Last name").fill("Nguyen");
  await page.getByRole("button", { exact: true, name: "Continue" }).press("Enter");
  await page.getByLabel("Email address").fill("avery@example.com");
  await verifyEmail(page);
  await page.getByRole("textbox", { name: /^Message/ }).fill("Please contact me about a professional opportunity.");
  await page.getByRole("button", { name: "Review" }).press("Enter");

  const acknowledgments = page.getByRole("checkbox");
  await acknowledgments.nth(0).check();
  const termsLink = page.getByRole("link", { name: "Contact & Communication Terms (opens in a new tab)" });
  await expect(termsLink).toHaveAttribute("rel", "noopener noreferrer");
  const popupPromise = page.waitForEvent("popup");
  await termsLink.click();
  const popup = await popupPromise;
  await expect(popup).toHaveURL(/\/contact-terms$/);
  await expect(popup.getByRole("heading", { level: 1, name: "Contact & Communication Terms" })).toBeVisible();
  await popup.close();

  await expect(page.getByRole("heading", { level: 2, name: "Review your request" })).toBeVisible();
  await expect(acknowledgments.nth(0)).toBeChecked();
  await expect(acknowledgments.nth(1)).not.toBeChecked();
  await expect(page.getByText("avery@example.com", { exact: true })).toBeVisible();
  await expect(page.getByText("Please contact me about a professional opportunity.", { exact: true })).toBeVisible();
});

test("keeps stacked notifications readable, fixed, dismissible, and bounded on a short touch viewport", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 300 }, hasTouch: true });
  // Use the regular page fixture's provider helper in this touch-enabled context.
  const { installTurnstileMock } = await import("./browserTest");
  const page = await context.newPage();
  await installTurnstileMock(page);
  try {
    await page.route("**/api/contact/verify", (route) => route.fulfill({
      body: JSON.stringify({ ok: false, error: "verification_unavailable" }), contentType: "application/json", status: 503
    }));
    await page.goto("/contact");
    await settleLayout(page);
    await expect(page.getByRole("button", { name: "Complete test security check" })).toBeVisible();
    await triggerContactChallenge(page, "expired");
    await triggerContactChallenge(page, "error");
    await page.getByRole("button", { name: "Run check again" }).press("Enter");
    // Retry restores focus to this status on the next frame before keyboard activation can continue.
    await expect(page.locator(".contact-turnstile__status-row [role=status]")).toBeFocused();
    await page.getByRole("button", { name: "Complete test security check" }).press("Enter");
    const stack = page.getByRole("region", { name: "Contact notifications" });
    const cards = stack.locator(".contact-notice");
    await expect(cards).toHaveCount(3);
    await expect(stack).toHaveAttribute("data-expanded", "false");
    await expect(stack.getByRole("button", { name: /Dismiss notification/ })).toHaveCount(1);
    await expect.poll(async () => {
      const boxes = await stack.locator(".contact-notifications__item").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().bottom));
      return boxes.slice(1).map((bottom, i) => Math.round(bottom - boxes[i]));
    }).toEqual([10, 10]);
    const restingTop = (await stack.boundingBox())!.y;
    await page.mouse.wheel(0, 200);
    expect((await stack.boundingBox())!.y).toBe(restingTop);
    const stage = await stack.locator(".contact-notifications__stage").boundingBox();
    await page.touchscreen.tap(stage!.x + stage!.width / 2, stage!.y + stage!.height - 4);
    await expect(stack).toHaveAttribute("data-expanded", "true");
    await expect(stack.getByRole("button", { name: /Dismiss notification/ })).toHaveCount(3);
    expect(await stack.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    const bounds = (await stack.boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(16);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(284);
    await page.clock.install();
    await page.clock.fastForward(60_000);
    await expect(cards).toHaveCount(3);
    await stack.getByRole("button", { name: "Collapse notifications" }).tap();
    await expect(stack).toHaveAttribute("data-expanded", "false");
    // Pointer focus must not reverse the requested collapsed -> expanded toggle.
    await stack.getByRole("button", { name: "Show all 3 notifications" }).tap();
    await expect(stack).toHaveAttribute("data-expanded", "true");
    const closes = stack.getByRole("button", { name: /Dismiss notification/ });
    await closes.nth(1).focus();
    await page.keyboard.press("Escape");
    await expect(stack).toHaveAttribute("data-expanded", "false");
    await expect(stack.getByRole("button", { name: "Show all 3 notifications" })).toBeFocused();
    await closes.first().press("Enter");
    await expect(cards).toHaveCount(2);
    await expect(page.getByRole("heading", { name: "Verify before continuing" })).toBeFocused();
    await closes.first().focus();
    await page.keyboard.press("Escape");
    await closes.first().press("Enter");
    await expect(cards).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "Verify before continuing" })).toBeFocused();
    await expect(page.getByRole("button", { name: "Try security check again" })).toBeAttached();
  } finally { await context.close(); }
});

test("preserves semantic colors, hover reading, and long success messages in every theme", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/api/contact/verify", (route) => route.fulfill({
    body: JSON.stringify({ ok: true }), contentType: "application/json", status: 200
  }));
  await page.route("**/api/contact", (route) => route.fulfill({
    body: JSON.stringify({ ok: true }), contentType: "application/json", status: 200
  }));
  await page.goto("/contact");
  await settleLayout(page);
  const challenge = page.getByRole("button", { name: "Complete test security check" });
  await expect(challenge).toBeVisible();
  await triggerContactChallenge(page, "error");
  await page.getByRole("button", { name: "Run check again" }).press("Enter");
  // Retry restores focus to this status on the next frame before keyboard activation can continue.
  await expect(page.locator(".contact-turnstile__status-row [role=status]")).toBeFocused();
  await challenge.press("Enter");
  await expect(page.getByRole("heading", { name: "Tell me your name" })).toBeFocused();
  await page.getByLabel("First name").fill("Avery");
  await page.getByLabel("Last name").fill("Nguyen");
  await page.getByRole("button", { name: "Continue", exact: true }).press("Enter");
  const address = `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.dev`;
  expect(address.length).toBe(254);
  await page.getByLabel("Email address").fill(address);
  await verifyEmail(page);
  await page.getByRole("textbox", { name: /^Message/ }).fill("A professional inquiry.");
  await page.getByRole("button", { name: "Review", exact: true }).press("Enter");
  await page.getByRole("checkbox").nth(0).check();
  await page.getByRole("checkbox").nth(1).check();
  await page.getByRole("button", { name: "Send request", exact: true }).press("Enter");
  const completion = page.getByRole("heading", { name: "Thanks for reaching out" });
  await expect(completion).toBeFocused();
  await expect(page.locator(".contact-success__check")).toHaveAttribute("aria-hidden", "true");
  await expectCompletionGeometry(page);
  const stack = page.getByRole("region", { name: "Contact notifications" });
  await expect(stack.locator(".contact-notice")).toHaveCount(2);
  const success = stack.locator('[data-tone="success"]');
  await expect(success).toContainText(address);
  for (const theme of ["light", "dark", "navy"] as const) {
    await completion.focus();
    await selectThemeWithChooser(page, theme);
    await page.keyboard.press("Escape");
    await expectCompletionGeometry(page);
    const colors = await stack.locator(".contact-notice").evaluateAll((cards) => cards.map((card) => ({
      tone: (card as HTMLElement).dataset.tone,
      rgb: getComputedStyle(card).color.match(/\d+/g)!.map(Number)
    })));
    for (const { tone, rgb: [red, green, blue] } of colors) {
      if (tone === "error") expect(red).toBeGreaterThan(Math.max(green, blue));
      else expect(green).toBeGreaterThan(Math.max(red, blue));
    }
  }
  await page.mouse.move(310, 550);
  await expect(stack).toHaveAttribute("data-expanded", "false");
  const close = success.getByRole("button", { name: /Dismiss notification/ });
  await expect(close).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(close).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await close.hover();
  await expect(stack).toHaveAttribute("data-expanded", "true");
  await expect.poll(() => close.evaluate((element) => getComputedStyle(element, "::before").opacity)).toBe("1");
  await page.clock.install();
  await page.clock.fastForward(60_000);
  await expect(stack.locator(".contact-notice")).toHaveCount(2);
  await page.mouse.move(310, 550);
  await expect(stack).toHaveAttribute("data-expanded", "false");
  const bounds = (await stack.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(12);
  expect(bounds.width).toBeLessThanOrEqual(296);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(552);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.screenshot({ path: testInfo.outputPath("contact-long-success-mobile.png"), animations: "disabled" });
  const content = success.getByRole("group", { name: "Request submitted message" });
  await content.focus();
  expect(await content.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await content.press("End");
  await expect.poll(() => content.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(success).toHaveCSS("animation-name", "none");
  await expect(page.locator(".contact-success__check")).toHaveCSS("animation-name", "none");
  await close.press("Enter");
  await expect(success).toHaveCount(0);
  await expect(completion).toBeVisible();
});

test("keeps the contact gate, form validation, recovery, and delivery flow in the browser", async ({ page }) => {
  let verificationAttempts = 0;
  const deliveryPayloads: Record<string, unknown>[] = [];

  await page.route("**/api/contact/verify", async (route) => {
    verificationAttempts += 1;
    await route.fulfill({
      body: JSON.stringify(
        verificationAttempts === 1
          ? { error: "service_unavailable", ok: false }
          : { ok: true }
      ),
      contentType: "application/json",
      status: verificationAttempts === 1 ? 503 : 200
    });
  });
  await page.route("**/api/contact", async (route) => {
    deliveryPayloads.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ body: JSON.stringify({ ok: true }), contentType: "application/json", status: 200 });
  });

  allowBrowserConsoleMessage(
    page,
    /^Failed to load resource: the server responded with a status of 503 \(Service Unavailable\)$/
  );
  captureBrowserConsole(page);
  await page.goto("/contact");
  await settleLayout(page);

  await expect(page.getByRole("heading", { level: 2, name: "Verify before continuing" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();

  const challenge = page.getByRole("button", { name: "Complete test security check" });
  await challenge.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".contact-notice")).toContainText("Secure verification is temporarily unavailable");
  await expect(page.getByRole("button", { name: "Try security check again" })).toBeVisible();

  await page.getByRole("button", { name: "Try security check again" }).click();
  await page.getByRole("button", { name: "Complete test security check" }).press("Enter");
  const nameHeading = page.getByRole("heading", { level: 2, name: "Tell me your name" });
  await expect(nameHeading).toBeFocused();
  const firstName = page.getByLabel("First name");
  const lastName = page.getByLabel("Last name");
  const nextButton = page.getByRole("button", { exact: true, name: "Continue" });
  await nextButton.press("Enter");
  await expect(firstName).toHaveAttribute("aria-invalid", "true");
  await expect(firstName).toBeFocused();

  await firstName.fill("Avery");
  await lastName.fill("Nguyen");
  await nextButton.press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "How can I reach you?" })).toBeFocused();

  const email = page.getByLabel("Email address");
  for (const typo of ["nicolasmgioanni@gmail.con", "person@test.gomm"]) {
    await email.fill(typo);
    await email.press("Tab");
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#contact-email-error")).toHaveText("Check the email domain ending for a typo.");
    const previousShake = await page.locator(".contact-form").getAttribute("data-validation-shake");
    await page.getByRole("button", { name: "Send verification code", exact: true }).press("Enter");
    await expect(email).toBeFocused();
    expect(await page.locator(".contact-form").getAttribute("data-validation-shake")).not.toBe(previousShake);
    expect(deliveryPayloads).toHaveLength(0);
  }
  await email.fill("avery@example.com");
  await verifyEmail(page);
  await page.getByRole("textbox", { name: /^Message/ }).fill("I would like to discuss a professional opportunity.");
  await page.getByRole("button", { name: "Review" }).press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "Review your request" })).toBeFocused();

  const acknowledgments = page.getByRole("checkbox");
  await acknowledgments.nth(0).focus();
  await page.keyboard.press("Space");
  await acknowledgments.nth(1).focus();
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "Send request" }).press("Enter");

  await expect(page.getByRole("heading", { level: 2, name: "Thanks for reaching out" })).toBeVisible();
  await expectCompletionGeometry(page);
  await expect(page.getByRole("status")).toContainText("Form submitted successfully");
  await page.locator('.contact-notice[data-tone="success"] button').press("Enter");
  await expect(page.locator('.contact-notice[data-tone="success"]')).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Thanks for reaching out" })).toBeVisible();
  expect(verificationAttempts).toBe(4);
  expect(deliveryPayloads).toHaveLength(1);
  expect(deliveryPayloads[0]).toMatchObject({
    contactConsent: true,
    email: "avery@example.com",
    firstName: "Avery",
    lastName: "Nguyen",
    legalConsent: true,
    message: "I would like to discuss a professional opportunity."
  });
  await page.getByRole("heading", { name: "Thanks for reaching out" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Send another message" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Verify before continuing" })).toBeVisible();
  expectNoBrowserConsoleIssues(page);
});

test("resumes an outstanding email challenge and submits steps with Enter", async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "reduce" });
  let sends = 0;
  await page.route("**/api/contact/verify", async (route) => {
    const body = route.request().postDataJSON();
    if (body.operation === "send_email_code") sends += 1;
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "Retry-After": "60" }, body: JSON.stringify({ ok: true }) });
  });
  await page.goto("/contact");
  await page.getByRole("button", { name: "Complete test security check" }).click();
  await page.clock.fastForward(500);
  await page.getByLabel("First name").fill("Avery");
  await page.getByLabel("Last name").fill("Nguyen");
  await page.getByLabel("Last name").press("Enter");
  await page.getByLabel("Email address").fill("avery@example.com");
  await page.getByLabel("Email address").press("Enter");
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
  expect(sends).toBe(1);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Enter code" }).click();
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
  expect(sends).toBe(1);
  await expect(page.getByText(/You can request another code in \d+ seconds/)).toBeVisible();
  await page.clock.fastForward(61_000);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Enter code" }).click();
  expect(sends).toBe(1);
  await page.getByRole("button", { name: "Resend code" }).click();
  await expect.poll(() => sends).toBe(2);
  await expect(page.getByText(/You can request another code in \d+ seconds/)).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByLabel("Email address").fill("another@example.com");
  await page.getByLabel("Email address").press("Enter");
  await expect.poll(() => sends).toBe(3);
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeFocused();
  await expect(page.getByText(/You can request another code in \d+ seconds/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Resend code" })).toBeDisabled();
  await page.clock.fastForward(10 * 60_000);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Send verification code" }).click();
  await expect.poll(() => sends).toBe(4);
  await page.getByLabel("Verification code").fill("12345678");
  await page.getByRole("button", { name: "Verify code" }).click();
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await message.fill("First line");
  await message.press("Enter");
  await message.pressSequentially("Second line");
  await expect(message).toHaveValue("First line\nSecond line");
});

test("recovers from edge rate limits throughout contact without losing the draft", async ({ page }) => {
  const attempts: Record<string, number> = {};
  await page.route("**/api/contact/verify", async (route) => {
    const operation = route.request().postDataJSON().operation ?? "turnstile";
    attempts[operation] = (attempts[operation] ?? 0) + 1;
    if (attempts[operation] === 1) {
      await route.fulfill({ status: 429, headers: { "Retry-After": operation === "turnstile" ? "10" : operation === "send_email_code" ? "20" : "30" }, contentType: "text/html", body: "<html>untrusted edge response</html>" });
    } else {
      await route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
    }
  });
  const payloads: string[] = [];
  await page.route("**/api/contact", async (route) => {
    payloads.push(route.request().postData()!);
    await route.fulfill(payloads.length === 1
      ? { status: 503, body: "" }
      : payloads.length === 2 ? { status: 429, body: "" }
        : { status: 200, contentType: "application/json", body: '{"ok":true}' });
  });
  await page.goto("/contact");
  await page.getByRole("button", { name: "Complete test security check" }).press("Enter");
  await expect(page.locator(".contact-notice").filter({ hasText: "10 seconds" })).toBeVisible();
  await page.getByRole("button", { name: "Try security check again" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Verify before continuing" })).toBeFocused();
  await page.getByRole("button", { name: "Complete test security check" }).press("Enter");
  await page.getByLabel("First name").fill("Avery");
  await page.getByLabel("Last name").fill("Nguyen");
  await page.getByLabel("Last name").press("Enter");
  await page.getByLabel("Email address").fill("avery@example.com");
  await page.getByRole("button", { name: "Send verification code" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeFocused();
  await expect(page.locator(".contact-notice").filter({ hasText: "20 seconds" })).toBeVisible();
  await page.getByLabel("Verification code").fill("12345678");
  await page.getByRole("button", { name: "Verify code" }).press("Enter");
  await expect(page.locator(".contact-notice").filter({ hasText: "30 seconds" })).toBeVisible();
  await page.getByRole("button", { name: "Verify code" }).press("Enter");
  await page.getByRole("textbox", { name: /^Message/ }).fill("A preserved draft message.");
  await page.getByRole("button", { name: "Review" }).press("Enter");
  await page.getByRole("checkbox").nth(0).check();
  await page.getByRole("checkbox").nth(1).check();
  await page.getByRole("button", { name: "Send request" }).press("Enter");
  await expect(page.locator(".contact-notice").filter({ hasText: "could not confirm the delivery status" })).toBeVisible();
  await page.getByRole("button", { name: "Send request" }).press("Enter");
  await expect(page.locator(".contact-notice").filter({ hasText: "Too many requests. Please try again later. Your reviewed details remain locked for a safe retry." })).toBeVisible();
  await expect(page.getByText("A preserved draft message.")).toBeVisible();
  expect(payloads).toHaveLength(2);
  await page.getByRole("button", { name: "Send request" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Thanks for reaching out" })).toBeVisible();
  expect(payloads).toHaveLength(3);
  expect(new Set(payloads).size).toBe(1);
});
