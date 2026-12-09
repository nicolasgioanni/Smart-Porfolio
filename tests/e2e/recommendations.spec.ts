import { expect, test, type Locator, type Page } from "./browserTest";
import { captureBrowserConsole, expectNoBrowserConsoleIssues } from "./browserConsole";
import { readGeneratedPortfolioContent } from "./generatedContent";
import { settleLayout } from "./settleLayout";
import { selectThemeWithChooser } from "./themePreference";
import { selectHomeContent } from "../../src/features/home/content/selectHomeContent";
import { selectRecommendationDetailContent } from "../../src/features/recommendations/content/selectRecommendationContent";
import { getRecommendationVerificationUrl } from "../../src/features/recommendations/content/recommendationVerification";

type RecommendationGeometry = {
  bottom: number;
  left: number;
  right: number;
  top: number;
};

type RecommendationLayoutSample = {
  cardPositions: string[];
  collapsedHeights: string[];
  slotOffsets: number[];
};

test.beforeEach(async ({ page }) => {
  captureBrowserConsole(page);
});

test.afterEach(async ({ page }) => {
  expectNoBrowserConsoleIssues(page);
});

async function waitForStableHeight(locator: Locator) {
  await locator.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        let previousHeight = -1;
        let stableFrames = 0;

        const sample = () => {
          const nextHeight = element.getBoundingClientRect().height;
          stableFrames = Math.abs(nextHeight - previousHeight) <= 0.25 ? stableFrames + 1 : 0;
          previousHeight = nextHeight;

          if (stableFrames >= 4) {
            resolve();
            return;
          }

          window.requestAnimationFrame(sample);
        };

        window.requestAnimationFrame(sample);
      })
  );
}

async function getDocumentTop(locator: Locator): Promise<number> {
  return locator.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
}

async function getDesktopLayoutSnapshot(list: Locator) {
  return list.evaluate((element) => {
    const slots = Array.from(element.querySelectorAll<HTMLElement>(".recommendations-list__item"));
    const listTop = element.getBoundingClientRect().top;

    return {
      collapsedHeights: slots.map((slot) =>
        slot.style.getPropertyValue("--recommendation-detail-collapsed-height")
      ),
      slotOffsets: slots.map((slot) => slot.getBoundingClientRect().top - listTop)
    };
  });
}

async function sampleDesktopLayout(list: Locator, durationMs = 620): Promise<RecommendationLayoutSample[]> {
  return list.evaluate(
    (element, sampleDuration) =>
      new Promise<RecommendationLayoutSample[]>((resolve) => {
        const samples: RecommendationLayoutSample[] = [];
        const startedAt = performance.now();

        const sample = () => {
          const slots = Array.from(element.querySelectorAll<HTMLElement>(".recommendations-list__item"));
          const listTop = element.getBoundingClientRect().top;

          samples.push({
            cardPositions: slots.map((slot) => {
              const card = slot.querySelector<HTMLElement>(".recommendation-card--detail");
              return card ? getComputedStyle(card).position : "missing";
            }),
            collapsedHeights: slots.map((slot) =>
              slot.style.getPropertyValue("--recommendation-detail-collapsed-height")
            ),
            slotOffsets: slots.map((slot) => slot.getBoundingClientRect().top - listTop)
          });

          if (performance.now() - startedAt >= sampleDuration) {
            resolve(samples);
            return;
          }

          window.requestAnimationFrame(sample);
        };

        window.requestAnimationFrame(sample);
      }),
    durationMs
  );
}

function expectStableDesktopLayout(
  samples: RecommendationLayoutSample[],
  expectedSlotOffsets: number[],
  expectedCollapsedHeights: string[]
) {
  expect(samples.length).toBeGreaterThan(2);

  for (const sample of samples) {
    expect(sample.cardPositions).toEqual(expectedSlotOffsets.map(() => "absolute"));

    for (let index = 0; index < expectedSlotOffsets.length; index += 1) {
      expect(Math.abs(sample.slotOffsets[index]! - expectedSlotOffsets[index]!)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(
          Number.parseFloat(sample.collapsedHeights[index]!) -
            Number.parseFloat(expectedCollapsedHeights[index]!)
        )
      ).toBeLessThanOrEqual(1);
    }
  }
}

async function expectDesktopOverlayCleared(list: Locator) {
  const slotCount = await list.locator(".recommendations-list__item").count();

  await expect
    .poll(() =>
      list.locator(".recommendations-list__item").evaluateAll((slots) =>
        slots.map((slot) => ({
          expanded: slot.dataset.expanded,
          opacity: Number.parseFloat(getComputedStyle(slot).opacity),
          overlapped: slot.dataset.overlapped
        }))
      )
    )
    .toEqual(
      Array.from({ length: slotCount }, () => ({
        expanded: "false",
        opacity: 1,
        overlapped: "false"
      }))
    );
  await expect
    .poll(() =>
      list.evaluate((element) => ({
        paddingBottom: Number.parseFloat(getComputedStyle(element).paddingBottom),
        reserve: element.style.getPropertyValue("--recommendations-overlay-reserve")
      }))
    )
    .toEqual({ paddingBottom: 0, reserve: "0px" });
}

function geometriesOverlap(active: RecommendationGeometry, candidate: RecommendationGeometry): boolean {
  return (
    active.left < candidate.right - 1 &&
    active.right > candidate.left + 1 &&
    active.top < candidate.bottom - 1 &&
    active.bottom > candidate.top + 1
  );
}

async function getExpandableSlotIndexes(slots: Locator): Promise<number[]> {
  return slots.evaluateAll((elements) =>
    elements.flatMap((element, index) =>
      element.querySelector('[data-can-expand="true"] .recommendation-expandable__toggle') ? [index] : []
    )
  );
}

async function getFocusableSlotIndex(slots: Locator, excludedIndex: number): Promise<number> {
  return slots.evaluateAll(
    (elements, excluded) =>
      elements.findIndex(
        (element, index) =>
          index !== excluded &&
          Boolean(element.querySelector('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      ),
    excludedIndex
  );
}

const verificationPaletteColors = {
  dark: { default: "rgb(121, 188, 255)", interaction: "rgb(101, 178, 255)" },
  light: { default: "rgb(9, 94, 177)", interaction: "rgb(8, 79, 150)" },
  navy: { default: "rgb(121, 188, 255)", interaction: "rgb(101, 178, 255)" }
} as const;

async function expectRenderedVerificationLinks(
  page: Page,
  selector: string,
  items: ReturnType<typeof selectRecommendationDetailContent>
) {
  await expect(page.locator(selector)).toHaveCount(items.length);

  for (const item of items) {
    const card = page.locator(`${selector}[data-recommendation-id="${item.id}"]`);
    const verificationUrl = getRecommendationVerificationUrl(item);

    await expect(card).toHaveCount(1);
    const profileLink = card.getByRole("link", {
      name: `View ${item.recommenderName}'s LinkedIn profile`,
      exact: true
    });
    if (item.linkedinUrl) {
      await expect(profileLink).toHaveCount(1);
      await expect(profileLink).toHaveAttribute("href", item.linkedinUrl);
    } else {
      await expect(profileLink).toHaveCount(0);
    }

    const verificationLink = card.getByRole("link", {
      name: `View ${item.recommenderName}'s verified recommendation on LinkedIn`,
      exact: true
    });
    const recommendationAction = card.getByRole("link", {
      name: `View ${item.recommenderName}'s recommendation on LinkedIn`,
      exact: true
    });

    if (verificationUrl) {
      await expect(verificationLink).toHaveCount(1);
      await expect(verificationLink).toHaveAttribute("href", verificationUrl);
      await expect(verificationLink).toHaveAttribute("target", "_blank");
      await expect(verificationLink).toHaveAttribute("rel", "noopener noreferrer");
      await expect(recommendationAction).toHaveCount(1);
      await expect(recommendationAction).toHaveAttribute("href", verificationUrl);
    } else {
      await expect(verificationLink).toHaveCount(0);
      await expect(recommendationAction).toHaveCount(0);
    }
  }
}

async function getVerificationGeometry(link: Locator) {
  return link.evaluate((element) => {
    const card = element.closest<HTMLElement>(".recommendation-card");

    if (!card) throw new Error("Expected verification link to belong to a recommendation card");

    const linkRect = element.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();

    return {
      card: { height: cardRect.height, width: cardRect.width },
      link: {
        height: linkRect.height,
        width: linkRect.width,
        x: linkRect.left - cardRect.left,
        y: linkRect.top - cardRect.top
      }
    };
  });
}

async function getVerificationAlignment(card: Locator) {
  return card.evaluate((element) => {
    const row = element.querySelector<HTMLElement>(".recommendation-card__identity-row")!;
    const name = row.querySelector<HTMLElement>(".recommendation-card__name")!;
    const label = row.querySelector<HTMLElement>(".recommendation-verification-link__text")!;
    const icon = row.querySelector<SVGElement>(".recommendation-verification-link__icon")!;
    const nameRange = document.createRange();
    nameRange.selectNodeContents(name);
    const lines = Array.from(nameRange.getClientRects());
    const labelRange = document.createRange();
    labelRange.selectNodeContents(label);
    const labelRect = labelRange.getBoundingClientRect();
    const iconRect = icon.getBoundingClientRect();
    const firstLine = lines[0]!;

    return {
      iconCenter: (iconRect.top + iconRect.bottom) / 2,
      labelCenter: (labelRect.top + labelRect.bottom) / 2,
      labelRight: labelRect.right,
      lineCount: lines.length,
      nameCenter: (firstLine.top + firstLine.bottom) / 2,
      nameRight: firstLine.right,
      rowRight: row.getBoundingClientRect().right,
      iconLeft: iconRect.left
    };
  });
}

async function expectVerificationAlignment(card: Locator, wrapped = false) {
  const geometry = await getVerificationAlignment(card);
  if (wrapped) expect(geometry.lineCount).toBeGreaterThan(1);
  expect(Math.abs(geometry.nameCenter - geometry.labelCenter)).toBeLessThanOrEqual(3);
  expect(Math.abs(geometry.nameCenter - geometry.iconCenter)).toBeLessThanOrEqual(3);
  expect(geometry.nameRight).toBeLessThanOrEqual(geometry.iconLeft + 1);
  expect(geometry.rowRight - geometry.labelRight).toBeGreaterThanOrEqual(-1);
  expect(geometry.rowRight - geometry.labelRight).toBeLessThanOrEqual(10);
}

test.describe("recommendation cards", () => {
  test("renders generated verification destinations with stable interaction geometry across Home and detail palettes", async ({ page }) => {
    const generatedContent = readGeneratedPortfolioContent();
    const homeItems = selectHomeContent(generatedContent).recommendations;
    const detailItems = selectRecommendationDetailContent(generatedContent);

    for (const [path, selector, items] of [
      ["/", ".home-recommendations__item", homeItems],
      ["/recommendations", ".recommendations-list__item", detailItems]
    ] as const) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(path);
      await settleLayout(page, { waitForNetworkIdle: true });

      for (const [theme, colors] of Object.entries(verificationPaletteColors)) {
        await selectThemeWithChooser(page, theme as keyof typeof verificationPaletteColors);
        await expectRenderedVerificationLinks(page, selector, items);

        const firstVerifiedItem = items.find((item) => Boolean(getRecommendationVerificationUrl(item)));
        if (firstVerifiedItem) {
          const firstVerificationLink = page
            .locator(`${selector}[data-recommendation-id="${firstVerifiedItem.id}"]`)
            .getByRole("link", {
              name: `View ${firstVerifiedItem.recommenderName}'s verified recommendation on LinkedIn`,
              exact: true
            });
          const icon = firstVerificationLink.locator(".recommendation-verification-link__icon");

          await firstVerificationLink.scrollIntoViewIfNeeded();
          const before = await getVerificationGeometry(firstVerificationLink);
          await expect(firstVerificationLink).toHaveCSS("color", colors.default);
          await expect(icon).toHaveCSS("color", colors.default);

          await firstVerificationLink.hover();
          await expect(firstVerificationLink).toHaveCSS("color", colors.interaction);
          await expect(icon).toHaveCSS("color", colors.interaction);
          expect(await getVerificationGeometry(firstVerificationLink)).toEqual(before);

          await page.mouse.move(0, 0);
          await firstVerificationLink.focus();
          await expect(firstVerificationLink).toHaveCSS("color", colors.interaction);
          await expect(icon).toHaveCSS("color", colors.interaction);
          expect(await getVerificationGeometry(firstVerificationLink)).toEqual(before);
        }
      }
    }
  });

  test("wraps generated verification links within phone recommendation cards", async ({ page }) => {
    const generatedContent = readGeneratedPortfolioContent();

    for (const [path, selector, items] of [
      ["/", ".home-recommendations__item", selectHomeContent(generatedContent).recommendations],
      ["/recommendations", ".recommendations-list__item", selectRecommendationDetailContent(generatedContent)]
    ] as const) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path);
      await settleLayout(page, { waitForNetworkIdle: true });
      await expectRenderedVerificationLinks(page, selector, items);

      for (const item of items) {
        const card = page.locator(`${selector}[data-recommendation-id="${item.id}"]`);
        const verificationLink = card.getByRole("link", { name: /verified recommendation on linkedin/i });
        const verificationUrl = getRecommendationVerificationUrl(item);

        if (!verificationUrl) {
          await expect(verificationLink).toHaveCount(0);
          continue;
        }

        await verificationLink.scrollIntoViewIfNeeded();
        const [cardBox, linkBox] = await Promise.all([card.boundingBox(), verificationLink.boundingBox()]);

        expect(cardBox).not.toBeNull();
        expect(linkBox).not.toBeNull();
        expect(linkBox!.x).toBeGreaterThanOrEqual(cardBox!.x - 1);
        expect(linkBox!.x + linkBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 1);
        expect(await verificationLink.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      }

      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
      ).toBe(true);
    }
  });

  for (const hasTouch of [false, true]) {
    test.describe(`verification alignment with ${hasTouch ? "coarse" : "fine"} pointer`, () => {
      test.use({ hasTouch });

      test("aligns verification with the first name line on Home and detail cards", async ({ page }) => {
        for (const width of [390, 1280]) {
          await page.setViewportSize({ width, height: 900 });

          for (const [path, selector] of [
            ["/", ".home-recommendations__item"],
            ["/recommendations", ".recommendations-list__item"]
          ] as const) {
            await page.goto(path);
            await settleLayout(page, { waitForNetworkIdle: true });
            const verifiedCards = page.locator(selector).filter({ has: page.locator(".recommendation-verification-link") });
            const verifiedCount = await verifiedCards.count();

            for (let index = 0; index < verifiedCount; index += 1) {
              await expectVerificationAlignment(verifiedCards.nth(index));
            }

            if (verifiedCount > 0) {
              const wrappedCard = verifiedCards.first();
              await wrappedCard.locator(".recommendation-card__name").evaluate((name) => {
                name.textContent = "Alexandria Very Long Recommender Name For Wrapping";
              });
              await expectVerificationAlignment(wrappedCard, true);
            }
          }
        }
      });
    });
  }

  test("keeps desktop rows fixed and dims exactly the cards covered by the active overlay", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/recommendations");
    await settleLayout(page, { waitForNetworkIdle: true });

    const list = page.locator(".recommendations-list");
    const slots = list.locator(".recommendations-list__item");
    await expect(list).toHaveAttribute("data-layout-mode", "overlay");
    const expandableIndexes = await getExpandableSlotIndexes(slots);
    const initialSlotTops = await slots.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().top + window.scrollY)
    );
    const activeIndex = expandableIndexes.find((index) =>
      initialSlotTops.some((top) => top > initialSlotTops[index]! + 1)
    );
    test.skip(activeIndex === undefined, "Desktop overlay regression requires an expandable card with a later row");

    const activeSlot = slots.nth(activeIndex!);
    const activeCard = activeSlot.locator(".recommendation-card--detail");
    const followingRowIndex = initialSlotTops.findIndex((top) => top > initialSlotTops[activeIndex!]! + 1);
    const followingRowTopBefore = await getDocumentTop(slots.nth(followingRowIndex));
    const collapsedHeight = (await activeCard.boundingBox())?.height ?? 0;

    await expect(list).toHaveAttribute("data-overlay-ready", "true");
    const collapsedLayout = await getDesktopLayoutSnapshot(list);
    await activeSlot.getByRole("button", { name: /show more recommendation/i }).click();
    await expect(activeSlot).toHaveAttribute("data-expanded", "true");
    expectStableDesktopLayout(
      await sampleDesktopLayout(list),
      collapsedLayout.slotOffsets,
      collapsedLayout.collapsedHeights
    );

    expect((await activeCard.boundingBox())?.height ?? 0).toBeGreaterThan(collapsedHeight);
    expect(Math.abs((await getDocumentTop(slots.nth(followingRowIndex))) - followingRowTopBefore)).toBeLessThanOrEqual(
      1
    );

    const cards = slots.locator(".recommendation-card--detail");
    const geometries = await cards.evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { bottom: rect.bottom, left: rect.left, right: rect.right, top: rect.top };
      })
    );
    const expectedOverlap = geometries.map((geometry, index) =>
      index === activeIndex ? false : geometriesOverlap(geometries[activeIndex!]!, geometry)
    );

    await expect
      .poll(() => slots.evaluateAll((elements) => elements.map((element) => element.dataset.overlapped === "true")))
      .toEqual(expectedOverlap);

    for (let index = 0; index < expectedOverlap.length; index += 1) {
      const expectedOpacity = expectedOverlap[index] ? 0.58 : 1;
      await expect
        .poll(() => slots.nth(index).evaluate((element) => Number.parseFloat(getComputedStyle(element).opacity)))
        .toBeCloseTo(expectedOpacity, 2);
    }

    await activeSlot.getByRole("button", { name: /show less recommendation/i }).click();
    await expect(activeSlot).toHaveAttribute("data-expanded", "false");
    expectStableDesktopLayout(
      await sampleDesktopLayout(list),
      collapsedLayout.slotOffsets,
      collapsedLayout.collapsedHeights
    );
    await expectDesktopOverlayCleared(list);

    const expectedThemeSurfaces = {
      dark: "rgb(35, 38, 45)",
      light: "rgb(229, 236, 240)",
      navy: "rgb(17, 43, 69)"
    } as const;

    for (const [theme, expectedBackground] of Object.entries(expectedThemeSurfaces)) {
      await selectThemeWithChooser(page, theme as keyof typeof expectedThemeSurfaces);
      const paletteCollapsedLayout = await getDesktopLayoutSnapshot(list);
      await activeSlot.getByRole("button", { name: /show more recommendation/i }).click();
      await expect(activeSlot).toHaveAttribute("data-expanded", "true");
      await expect.poll(() => activeCard.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
        expectedBackground
      );
      expectStableDesktopLayout(
        await sampleDesktopLayout(list),
        paletteCollapsedLayout.slotOffsets,
        paletteCollapsedLayout.collapsedHeights
      );
      await activeSlot.getByRole("button", { name: /show less recommendation/i }).click();
      await expect(activeSlot).toHaveAttribute("data-expanded", "false");
      expectStableDesktopLayout(
        await sampleDesktopLayout(list),
        paletteCollapsedLayout.slotOffsets,
        paletteCollapsedLayout.collapsedHeights
      );
      await expectDesktopOverlayCleared(list);
    }

    const focusableSlotIndex = await getFocusableSlotIndex(slots, activeIndex!);
    if (focusableSlotIndex >= 0) {
      await activeSlot.getByRole("button", { name: /show more recommendation/i }).click();
      await expect(activeSlot).toHaveAttribute("data-expanded", "true");
      await waitForStableHeight(activeCard);

      await slots
        .nth(focusableSlotIndex)
        .locator('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
        .first()
        .focus();
      await expect(activeSlot).toHaveAttribute("data-expanded", "false");
      expectStableDesktopLayout(
        await sampleDesktopLayout(list),
        collapsedLayout.slotOffsets,
        collapsedLayout.collapsedHeights
      );
      await expectDesktopOverlayCleared(list);
    }

    await activeSlot.getByRole("button", { name: /show more recommendation/i }).click();
    await expect(activeSlot).toHaveAttribute("data-expanded", "true");
    await waitForStableHeight(activeCard);

    await page.getByRole("heading", { level: 1, name: "Recommendations" }).click();
    await expect(activeSlot).toHaveAttribute("data-expanded", "false");
    expectStableDesktopLayout(
      await sampleDesktopLayout(list),
      collapsedLayout.slotOffsets,
      collapsedLayout.collapsedHeights
    );
    await expectDesktopOverlayCleared(list);

    const switchIndex = expandableIndexes.find((index) => index !== activeIndex);
    if (switchIndex !== undefined) {
      const switchSlot = slots.nth(switchIndex);

      await activeSlot.getByRole("button", { name: /show more recommendation/i }).click();
      await expect(activeSlot).toHaveAttribute("data-expanded", "true");
      await waitForStableHeight(activeCard);

      await switchSlot.getByRole("button", { name: /show more recommendation/i }).click();
      await expect(switchSlot).toHaveAttribute("data-expanded", "true");
      expectStableDesktopLayout(
        await sampleDesktopLayout(list),
        collapsedLayout.slotOffsets,
        collapsedLayout.collapsedHeights
      );

      await switchSlot.getByRole("button", { name: /show less recommendation/i }).click();
      await expect(switchSlot).toHaveAttribute("data-expanded", "false");
      await waitForStableHeight(switchSlot.locator(".recommendation-card--detail"));
    }

    const lastRowTop = Math.max(...initialSlotTops);
    const bottomExpandableIndex = expandableIndexes.find(
      (index) => Math.abs(initialSlotTops[index]! - lastRowTop) <= 1
    );
    if (bottomExpandableIndex !== undefined) {
      const bottomSlot = slots.nth(bottomExpandableIndex);

      await bottomSlot.getByRole("button", { name: /show more recommendation/i }).click();
      await expect(bottomSlot).toHaveAttribute("data-expanded", "true");
      await waitForStableHeight(bottomSlot.locator(".recommendation-card--detail"));

      const footerClearance = await page.evaluate(() => {
        const expandedCard = document.querySelector<HTMLElement>(
          '.recommendations-list__item[data-expanded="true"] .recommendation-card--detail'
        );
        const footer = document.querySelector<HTMLElement>(".blob-footer");
        if (!expandedCard || !footer) return Number.NEGATIVE_INFINITY;

        return footer.getBoundingClientRect().top - expandedCard.getBoundingClientRect().bottom;
      });
      expect(footerClearance).toBeGreaterThanOrEqual(-1);
    }
  });

  test("uses natural flow without dimming or horizontal overflow at responsive widths", async ({ page }) => {
    for (const width of [980, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/recommendations");
      await settleLayout(page, { waitForNetworkIdle: true });

      const list = page.locator(".recommendations-list");
      const slots = list.locator(".recommendations-list__item");
      const slotCount = await slots.count();
      if (slotCount === 0) {
        await expect(page.getByRole("heading", { name: "No recommendations yet" })).toBeVisible();
      }
      test.skip(slotCount === 0, "Responsive disclosure regression requires recommendation content");

      const expandableIndexes = await getExpandableSlotIndexes(slots);
      const expandableIndex = expandableIndexes.find((index) => index < slotCount - 1);
      test.skip(
        expandableIndex === undefined,
        "Responsive flow regression requires an expandable recommendation followed by another card"
      );

      const expandableSlot = slots.nth(expandableIndex!);
      const followingSlot = slots.nth(expandableIndex! + 1);
      const followingTopBefore = await getDocumentTop(followingSlot);

      await expect(list).toHaveAttribute("data-layout-mode", "natural");
      await expandableSlot.getByRole("button", { name: /show more recommendation/i }).click();
      await expect(expandableSlot).toHaveAttribute("data-expanded", "true");
      await waitForStableHeight(expandableSlot.locator(".recommendation-card--detail"));

      expect(await getDocumentTop(followingSlot)).toBeGreaterThan(followingTopBefore);
      await expect(slots).toHaveCount(slotCount);
      expect(await slots.evaluateAll((elements) => elements.map((element) => element.dataset.overlapped))).toEqual(
        Array.from({ length: slotCount }, () => "false")
      );

      const switchIndex = expandableIndexes.find((index) => index !== expandableIndex);
      if (switchIndex !== undefined) {
        const switchSlot = slots.nth(switchIndex);
        const switchToggle = switchSlot.getByRole("button", { name: /show more recommendation/i });

        await switchToggle.scrollIntoViewIfNeeded();
        const switchTopBeforePress = await getDocumentTop(switchSlot);
        const switchBox = await switchToggle.boundingBox();
        expect(switchBox).not.toBeNull();

        await page.mouse.move(switchBox!.x + switchBox!.width / 2, switchBox!.y + switchBox!.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(120);

        await expect(expandableSlot).toHaveAttribute("data-expanded", "true");
        expect(Math.abs((await getDocumentTop(switchSlot)) - switchTopBeforePress)).toBeLessThanOrEqual(1);

        await page.mouse.up();
        await expect(expandableSlot).toHaveAttribute("data-expanded", "false");
        await expect(switchSlot).toHaveAttribute("data-expanded", "true");
      }

      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
      ).toBe(true);
    }
  });

  test("supports Escape, cross-card focus collapse, and reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/recommendations");
    await settleLayout(page, { waitForNetworkIdle: true });

    const list = page.locator(".recommendations-list");
    const slots = list.locator(".recommendations-list__item");
    const slotCount = await slots.count();
    if (slotCount === 0) {
      await expect(page.getByRole("heading", { name: "No recommendations yet" })).toBeVisible();
    }
    test.skip(slotCount === 0, "Keyboard disclosure regression requires recommendation content");

    const expandableIndexes = await getExpandableSlotIndexes(slots);
    const activeIndex = expandableIndexes[0];
    test.skip(activeIndex === undefined, "Keyboard disclosure regression requires an expandable recommendation");

    const activeSlot = slots.nth(activeIndex!);
    const activeToggle = activeSlot.getByRole("button", { name: /show more recommendation/i });

    await activeToggle.focus();
    await page.keyboard.press("Enter");
    await expect(activeSlot).toHaveAttribute("data-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(activeSlot).toHaveAttribute("data-expanded", "false");
    await expect(activeToggle).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(activeSlot).toHaveAttribute("data-expanded", "true");
    const focusableSlotIndex = await getFocusableSlotIndex(slots, activeIndex!);
    if (focusableSlotIndex >= 0) {
      await slots
        .nth(focusableSlotIndex)
        .locator('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
        .first()
        .focus();
    } else {
      await page.getByRole("heading", { level: 1, name: "Recommendations" }).click();
    }
    await expect(activeSlot).toHaveAttribute("data-expanded", "false");

    expect(
      await activeSlot.evaluate((element) => ({
        list: getComputedStyle(element.closest<HTMLElement>(".recommendations-list")!).transitionDuration,
        slot: getComputedStyle(element).transitionDuration,
        viewport: getComputedStyle(element.querySelector<HTMLElement>(".recommendation-expandable__viewport")!)
          .transitionDuration
      }))
    ).toEqual({ list: "0s", slot: "0s", viewport: "0s" });
  });
});
