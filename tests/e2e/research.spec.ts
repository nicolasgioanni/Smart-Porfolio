import { expect, test, type Locator, type Page } from "./browserTest";
import {
  expectDisclosureFocusToKeepRestingElevation,
  findFirstExpandableCard
} from "./cardFocusElevation";
import { captureBrowserConsole, expectNoBrowserConsoleIssues } from "./browserConsole";
import {
  expectDetailPanelScrollportFocusVisible,
  expectDetailPanelScrollportWithoutOverflow,
  expectDetailPanelClosingMotion,
  expectDetailPanelRapidReopen,
  expectStableDetailOverlay,
  getDetailPanelMotionSample,
  getDetailOverlaySample,
  sampleDetailOverlay,
  sampleDetailPanelMotion,
  sampleDetailPanelScrollport,
  settleDetailPanelMotion,
  settleDetailOverlayMotion
} from "./detailOverlay";
import {
  expectConnectedDetailSurfaceAcrossPalettes,
  expectConnectedDetailSurfaceResponsiveBoundary,
  expectReducedMotionConnectedDetailSurface
} from "./detailConnectedSurface";
import { expectDetailOutlineMotion, expectReducedMotionDetailOutline } from "./detailOutline";
import { settleDocumentScroll, settleLayout, settlePageEntryMotion } from "./settleLayout";
import { reloadWithStoredTheme } from "./themePreference";
import { expectSettingsActiveViewFit, expectSettingsFocusGutter } from "./videoSettings";


test.beforeEach(async ({ page }) => {
  captureBrowserConsole(page);
});

test.afterEach(async ({ page }) => {
  expectNoBrowserConsoleIssues(page);
});

async function expectResearchProjectsOrEmptyState(page: Page): Promise<Locator | undefined> {
  const projects = page.locator("article.research-project");

  if ((await projects.count()) === 0) {
    await expect(page.getByRole("status")).toContainText("Research entries will appear here when content is available.");
    return undefined;
  }

  return projects;
}

async function getRenderedAbstractTriggers(page: Page): Promise<Locator[]> {
  const allTriggers = page.locator("button.research-abstract__trigger");
  return Array.from({ length: await allTriggers.count() }, (_, index) =>
    allTriggers.nth(index),
  );
}

async function expectResolverOwnedMediaTitles(projects: Locator) {
  const media = projects.locator(".research-video, .research-abstract");
  const mediaCount = await media.count();

  if (mediaCount === 0) return;

  await expect(media.locator(".research-media-title")).toHaveCount(mediaCount);
  for (let index = 0; index < mediaCount; index += 1) {
    const currentMedia = media.nth(index);
    const title = currentMedia.locator(".research-media-title");
    const geometry = await title.evaluate((titleElement) => {
      const mediaElement = titleElement.closest<HTMLElement>(".research-video, .research-abstract");
      const mediumSelector = mediaElement?.classList.contains("research-video")
        ? ".research-video__viewport"
        : ".research-abstract__trigger";
      const renderedMedium = mediaElement?.querySelector<HTMLElement>(mediumSelector);
      const titleBox = titleElement.getBoundingClientRect();
      const mediumBox = renderedMedium?.getBoundingClientRect();

      return {
        clientWidth: titleElement.clientWidth,
        mediumTop: mediumBox?.top,
        scrollWidth: titleElement.scrollWidth,
        text: titleElement.textContent?.trim() ?? "",
        titleBottom: titleBox.bottom
      };
    });

    expect(geometry.text.split(/\s+/).filter(Boolean).length).toBeGreaterThanOrEqual(1);
    expect(geometry.text.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(3);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1);
    expect(geometry.mediumTop).toBeDefined();
    expect(geometry.titleBottom).toBeLessThanOrEqual(geometry.mediumTop! + 1);
  }
}

async function expectDetailModeSwitch(page: Page) {
  const modeControl = page.locator(".detail-mode-control");
  const modeSwitch = modeControl.locator(".detail-mode-switch");
  const buttons = modeSwitch.getByRole("button");

  await expect(modeControl).toHaveCount(1);
  await expect(modeSwitch).toHaveCount(1);
  await expect(buttons).toHaveCount(2);
  for (const button of await buttons.all()) {
    const buttonBox = await button.boundingBox();
    expect(buttonBox).not.toBeNull();
    // Device-pixel rounding can report a 44px CSS target as 43.99998px.
    expect(buttonBox!.width).toBeGreaterThanOrEqual(43.99);
    expect(buttonBox!.height).toBeGreaterThanOrEqual(43.99);
  }
  await expect.poll(() => buttons.evaluateAll((elements) => elements.map((element) => element.getAttribute("aria-pressed"))))
    .toEqual(["true", "false"]);

  const initialMode = await modeSwitch.getAttribute("data-mode");
  expect(initialMode).toBeTruthy();
  await buttons.nth(1).click();
  await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(buttons.nth(0)).toHaveAttribute("aria-pressed", "false");
  await expect(modeSwitch).not.toHaveAttribute("data-mode", initialMode!);
  const liveStatus = modeControl.locator('[aria-live="polite"]');
  await expect(liveStatus).toHaveCount(1);
  await expect(liveStatus).toHaveText("Showing technical details.");
  await expect(liveStatus).toHaveClass(/visually-hidden/);

  return modeSwitch;
}

async function expectNoHorizontalOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
    )
    .toBe(true);
}

async function centerVideoForPointer(player: Locator) {
  await settleDocumentScroll(player.page());
  await player.evaluate((element) => element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
  await settleDocumentScroll(player.page());
}

async function wakeVideoControlsWithPointer(player: Locator) {
  // Center the controls after any prior scroll, before moving the pointer.
  await centerVideoForPointer(player);
  // Keep the pointer away from the edge as the hovered card settles, then
  // move it again to wake controls even when it was already over the player.
  await player.hover({ scroll: "none" });
  const box = await player.boundingBox();
  expect(box).not.toBeNull();
  await player.page().mouse.move(box!.x + box!.width / 2 + 8, box!.y + box!.height / 2);
  await expect(player).toHaveAttribute("data-controls-visible", "true");
  await player.evaluate(async (playerElement) => {
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    const finiteAnimations = playerElement.getAnimations({ subtree: true }).filter((animation) => {
      const iterations = animation.effect?.getTiming().iterations;
      return typeof iterations === "number" && Number.isFinite(iterations);
    });
    await Promise.all(finiteAnimations.map((animation) => animation.finished.catch(() => undefined)));
  });
}

async function expectAbstractFrameGeometry(trigger: Locator) {
  await trigger.scrollIntoViewIfNeeded();
  const geometry = await trigger.evaluate((triggerElement) => {
    const abstract = triggerElement.closest<HTMLElement>(".research-abstract");
    const mediaWrapper = abstract?.closest<HTMLElement>(
      ".research-project__media-row--abstract, .research-project__single-media",
    );
    const title = abstract?.querySelector<HTMLElement>(
      ".research-abstract__title",
    );
    const thumbnail = triggerElement.querySelector<HTMLImageElement>(
      ".research-abstract__thumbnail",
    );
    if (!abstract || !mediaWrapper || !title || !thumbnail)
      throw new Error(
        "The graphical abstract is missing its titled frame, media wrapper, or thumbnail.",
      );

    const abstractBox = abstract.getBoundingClientRect();
    const mediaWrapperBox = mediaWrapper.getBoundingClientRect();
    const triggerBox = triggerElement.getBoundingClientRect();
    const thumbnailBox = thumbnail.getBoundingClientRect();
    const thumbnailStyles = getComputedStyle(thumbnail);
    const titleBox = title.getBoundingClientRect();

    return {
      abstract: {
        clientWidth: abstract.clientWidth,
        height: abstractBox.height,
        scrollWidth: abstract.scrollWidth,
      },
      mediaWrapper: {
        alignContent: getComputedStyle(mediaWrapper).alignContent,
        bottom: mediaWrapperBox.bottom - abstractBox.bottom,
        height: mediaWrapperBox.height,
        isSingle: mediaWrapper.classList.contains("research-project__single-media"),
        left: abstractBox.left - mediaWrapperBox.left,
        paddingBottom: getComputedStyle(mediaWrapper).paddingBottom,
        paddingLeft: getComputedStyle(mediaWrapper).paddingLeft,
        paddingRight: getComputedStyle(mediaWrapper).paddingRight,
        paddingTop: getComputedStyle(mediaWrapper).paddingTop,
        right: mediaWrapperBox.right - abstractBox.right,
        top: abstractBox.top - mediaWrapperBox.top,
      },
      title: { triggerTopAfterTitle: triggerBox.top - titleBox.bottom },
      rowGap: Number.parseFloat(getComputedStyle(abstract).rowGap),
      thumbnail: {
        height: thumbnailBox.height,
        naturalHeight: thumbnail.naturalHeight,
        naturalWidth: thumbnail.naturalWidth,
        objectFit: thumbnailStyles.objectFit,
        width: thumbnailBox.width,
      },
      trigger: {
        clientHeight: triggerElement.clientHeight,
        clientWidth: triggerElement.clientWidth,
        height: triggerBox.height,
        scrollWidth: triggerElement.scrollWidth,
        width: triggerBox.width,
      },
    };
  });

  expect(geometry.mediaWrapper.paddingTop).toBe("16px");
  expect(geometry.mediaWrapper.paddingRight).toBe("16px");
  expect(geometry.mediaWrapper.paddingBottom).toBe("16px");
  expect(geometry.mediaWrapper.paddingLeft).toBe("16px");
  expect(Math.abs(geometry.mediaWrapper.left - geometry.mediaWrapper.right)).toBeLessThanOrEqual(
    1,
  );
  expect(geometry.abstract.clientWidth).toBeLessThanOrEqual(512);
  if (geometry.mediaWrapper.isSingle) {
    if (await trigger.evaluate(() => window.innerWidth > 920)) {
      expect(geometry.mediaWrapper.alignContent).toBe("center");
      expect(Math.abs(geometry.mediaWrapper.top - geometry.mediaWrapper.bottom)).toBeLessThanOrEqual(1);
    } else {
      expect(geometry.mediaWrapper.alignContent).toBe("start");
      expect(geometry.mediaWrapper.top).toBeCloseTo(16, 0);
      expect(geometry.mediaWrapper.bottom).toBeCloseTo(16, 0);
      expect(geometry.mediaWrapper.height).toBeCloseTo(geometry.abstract.height + 32, 0);
    }
  }
  expect(geometry.trigger.height).toBeGreaterThan(0);
  expect(geometry.title.triggerTopAfterTitle).toBeCloseTo(geometry.rowGap, 0);
  expect(geometry.trigger.width).toBeCloseTo(geometry.abstract.clientWidth, 0);
  expect(geometry.trigger.scrollWidth).toBeLessThanOrEqual(
    geometry.trigger.width + 1,
  );
  expect(geometry.abstract.scrollWidth).toBeLessThanOrEqual(
    geometry.abstract.clientWidth + 1,
  );
  expect(geometry.thumbnail.objectFit).toBe("contain");
  expect(geometry.thumbnail.naturalWidth).toBeGreaterThan(0);
  expect(geometry.thumbnail.naturalHeight).toBeGreaterThan(0);
  expect(geometry.thumbnail.width).toBeCloseTo(geometry.trigger.clientWidth, 0);
  expect(geometry.thumbnail.height).toBeCloseTo(
    geometry.trigger.clientHeight,
    0,
  );
}

async function expectCustomPlayerContained(player: Locator) {
  await expect(player).toHaveAttribute("data-enhanced", "true");

  const geometry = await player.evaluate((playerElement) => {
    const playerBox = playerElement.getBoundingClientRect();
    const video = playerElement.querySelector<HTMLVideoElement>("video");
    if (!video) throw new Error("The custom Research player must retain its native video fallback.");

    const videoBox = video.getBoundingClientRect();
    const bottomBar = playerElement.querySelector<HTMLElement>("[data-testid='research-video-bottom-controls']")?.getBoundingClientRect();
    const centerControl = playerElement.querySelector<HTMLElement>(".research-video-player__center-control")?.getBoundingClientRect();
    const timeline = playerElement.querySelector<HTMLElement>(".research-video-player__timeline-row")?.getBoundingClientRect();
    const seek = playerElement.querySelector<HTMLInputElement>('input[aria-label="Seek video"]')?.getBoundingClientRect();
    const time = playerElement.querySelector<HTMLElement>(".research-video-player__time")?.getBoundingClientRect();
    const actions = playerElement.querySelector<HTMLElement>(".research-video-player__actions")?.getBoundingClientRect();
    const actionsLeft = playerElement.querySelector<HTMLElement>(".research-video-player__actions-left")?.getBoundingClientRect();
    const actionsRight = playerElement.querySelector<HTMLElement>(".research-video-player__actions-right")?.getBoundingClientRect();
    const controls = Array.from(playerElement.querySelectorAll<HTMLButtonElement>("button.research-video-player__control")).filter(
      (control) => !control.hidden && !control.closest("[hidden], [aria-hidden=true], [inert]")
    );
    return {
      controls: controls.map((control) => {
        const box = control.getBoundingClientRect();
        const icon = control.querySelector("svg")?.getBoundingClientRect();
        return {
          height: box.height,
          iconCenterY: icon ? icon.y + icon.height / 2 : null,
          left: box.left,
          right: box.right,
          verticalCenterY: box.y + box.height / 2,
          width: box.width
        };
      }),
      bottomBar: bottomBar
        ? { bottom: bottomBar.bottom, height: bottomBar.height, left: bottomBar.left, right: bottomBar.right, top: bottomBar.top, width: bottomBar.width }
        : null,
      center: centerControl
        ? { x: centerControl.x + centerControl.width / 2, y: centerControl.y + centerControl.height / 2 }
        : null,
      coarse: window.matchMedia("(any-pointer: coarse)").matches,
      player: { clientWidth: playerElement.clientWidth, scrollWidth: playerElement.scrollWidth },
      playerBox: { bottom: playerBox.bottom, left: playerBox.left, right: playerBox.right, top: playerBox.top },
      seek: seek ? { centerY: seek.y + seek.height / 2 } : null,
      time: time ? { centerY: time.y + time.height / 2 } : null,
      timeline: timeline ? { top: timeline.top } : null,
      actions: actions ? { top: actions.top } : null,
      actionsLeft: actionsLeft ? { left: actionsLeft.left, right: actionsLeft.right } : null,
      actionsRight: actionsRight ? { left: actionsRight.left, right: actionsRight.right } : null,
      video: { bottom: videoBox.bottom, left: videoBox.left, right: videoBox.right, top: videoBox.top }
    };
  });

  expect(geometry.player.scrollWidth).toBeLessThanOrEqual(geometry.player.clientWidth + 1);
  expect(geometry.video.left).toBeGreaterThanOrEqual(geometry.playerBox.left - 1);
  expect(geometry.video.right).toBeLessThanOrEqual(geometry.playerBox.right + 1);
  expect(geometry.video.top).toBeGreaterThanOrEqual(geometry.playerBox.top - 1);
  expect(geometry.video.bottom).toBeLessThanOrEqual(geometry.playerBox.bottom + 1);
  expect(geometry.bottomBar?.height).toBeGreaterThanOrEqual(60);
  // Touch uses two distinct 44px rows so the scrubber and transport never overlap.
  expect(geometry.bottomBar?.height).toBeLessThanOrEqual(geometry.coarse ? 89 : 74);
  expect(geometry.bottomBar?.left).toBeGreaterThanOrEqual(geometry.playerBox.left - 1);
  expect(geometry.bottomBar?.right).toBeLessThanOrEqual(geometry.playerBox.right + 1);
  expect(Math.abs((geometry.seek?.centerY ?? 0) - (geometry.time?.centerY ?? 0))).toBeLessThanOrEqual(1);
  expect(geometry.actions?.top).toBeGreaterThanOrEqual(geometry.timeline?.top ?? 0);
  expect(geometry.actionsLeft?.left).toBeLessThanOrEqual(geometry.actionsRight?.left ?? Number.POSITIVE_INFINITY);
  expect(geometry.actionsLeft?.right).toBeLessThanOrEqual((geometry.actionsRight?.right ?? 0) + 1);
  expect(geometry.center?.x).toBeCloseTo((geometry.playerBox.left + geometry.playerBox.right) / 2, 0);
  expect(geometry.center?.y).toBeCloseTo((geometry.playerBox.top + geometry.playerBox.bottom) / 2, 0);
  for (const control of geometry.controls) {
    // Browser transforms during modal entry can expose an otherwise exact
    // 44px CSS target as a fractional physical-pixel rectangle.
    expect(control.width).toBeGreaterThanOrEqual(43.99);
    expect(control.height).toBeGreaterThanOrEqual(43.99);
    expect(control.left).toBeGreaterThanOrEqual(geometry.playerBox.left - 1);
    expect(control.right).toBeLessThanOrEqual(geometry.playerBox.right + 1);
    if (control.iconCenterY !== null) {
      expect(Math.abs(control.iconCenterY - control.verticalCenterY)).toBeLessThanOrEqual(1);
    }
  }
}

async function getFirstProjectWithDisclosure(projects: Locator): Promise<Locator | undefined> {
  const projectCount = await projects.count();

  for (let index = 0; index < projectCount; index += 1) {
    const project = projects.nth(index);
    if (await project.locator("button.detail-section__trigger").count()) return project;
  }

  return undefined;
}

async function getExpandableResearchProjectIndexes(projects: Locator): Promise<number[]> {
  const indexes: number[] = [];

  for (let index = 0; index < (await projects.count()); index += 1) {
    if (await projects.nth(index).locator("button.detail-section__trigger").count()) indexes.push(index);
  }

  return indexes;
}

type ResearchOverlayTarget = {
  projectIndex: number;
  triggerIndex: number;
};

async function getResearchOverlayHit(page: Page, panelId: string) {
  return page.evaluate((id) => {
    const panel = document.getElementById(id);
    const project = panel?.closest<HTMLElement>("article.research-project");
    if (!panel || !project) {
      throw new Error("The active Research panel is missing its project.");
    }

    const panelRect = panel.getBoundingClientRect();
    const candidates = Array.from(
      document.querySelectorAll<HTMLElement>(
        "article.research-project, .research-project__resources",
      ),
    ).filter((candidate) => candidate !== project);
    for (const candidate of candidates) {
      const candidateRect = candidate.getBoundingClientRect();
      const left = Math.max(panelRect.left, candidateRect.left, 0);
      const right = Math.min(panelRect.right, candidateRect.right, window.innerWidth);
      const top = Math.max(panelRect.top, candidateRect.top, 0);
      const bottom = Math.min(panelRect.bottom, candidateRect.bottom, window.innerHeight);
      if (right - left < 8 || bottom - top < 8) continue;

      const topElement = document.elementFromPoint(left + 4, top + 4);
      return {
        overlap: true,
        panelOwnsTop: Boolean(topElement && panel.contains(topElement)),
      };
    }

    return { overlap: false, panelOwnsTop: false };
  }, panelId);
}

async function findResearchOverlayTarget(
  page: Page,
  projects: Locator,
  expandableIndexes: readonly number[],
): Promise<ResearchOverlayTarget | undefined> {
  for (const projectIndex of expandableIndexes) {
    const triggers = projects
      .nth(projectIndex)
      .locator("button.detail-section__trigger");

    for (let triggerIndex = (await triggers.count()) - 1; triggerIndex >= 0; triggerIndex -= 1) {
      const trigger = triggers.nth(triggerIndex);
      const panelId = await trigger.getAttribute("aria-controls");
      if (!panelId) continue;

      await trigger.evaluate((element) =>
        element.scrollIntoView({ behavior: "instant", block: "center" }),
      );
      await trigger.focus();
      await page.keyboard.press("Enter");
      await expect(trigger).toHaveAttribute("aria-expanded", "true");

      const panel = page.locator(`#${panelId}`);
      await settleDetailPanelMotion(panel);
      const overlayHit = await getResearchOverlayHit(page, panelId);

      await page.keyboard.press("Escape");
      await expect(trigger).toHaveAttribute("aria-expanded", "false");

      if (overlayHit.overlap) {
        return { projectIndex, triggerIndex };
      }
    }
  }

  return undefined;
}

async function findResearchResourceWithFreeHitTarget(
  page: Page,
): Promise<Locator | undefined> {
  const resources = page.locator(
    'a.research-project__resource[target="_blank"]',
  );

  for (let index = 0; index < (await resources.count()); index += 1) {
    const resource = resources.nth(index);
    await resource.evaluate((element) =>
      element.scrollIntoView({ behavior: "instant", block: "center" }),
    );
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => resolve()),
          ),
        ),
    );
    const canReceivePointer = await resource.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      if (
        rect.width === 0 ||
        rect.height === 0 ||
        rect.left < 0 ||
        rect.right > window.innerWidth ||
        rect.top < 0 ||
        rect.bottom > window.innerHeight
      ) {
        return false;
      }

      const hit = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      return Boolean(hit && element.contains(hit));
    });
    if (canReceivePointer) return resource;
  }

  return undefined;
}

async function expectRenderedCardIdentity(project: Locator, index: number) {
  const projectIndex = project.locator(".research-project__index");
  const organizationLogo = project.locator("img.research-project__organization-logo");
  const pendingResources = project.locator("button.research-project__resource--pending");

  await expect(projectIndex).toHaveText(String(index + 1));

  if (await organizationLogo.count()) {
    await expect(organizationLogo).toHaveCount(1);
    await expect(organizationLogo).toBeVisible();
    expect(await organizationLogo.getAttribute("alt")).toBeTruthy();
  }

  for (let pendingIndex = 0; pendingIndex < (await pendingResources.count()); pendingIndex += 1) {
    const pendingResource = pendingResources.nth(pendingIndex);
    const visibleLabel = (await pendingResource.textContent())?.trim() ?? "";

    await expect(pendingResource).toBeDisabled();
    await expect(pendingResource).toHaveAttribute("aria-label", /— not yet published$/);
    expect(visibleLabel).toBeTruthy();
    expect(visibleLabel).not.toMatch(/forthcoming/i);
  }
}

async function expectDialogFitsViewport(page: Page, dialog: Locator) {
  const dialogRoot = page.getByTestId("research-media-dialog");
  await expect(dialogRoot).toHaveAttribute("data-state", "open");
  const dialogSurface = await dialog.evaluate((frame) => {
    const styles = getComputedStyle(frame);

    return {
      backdropFilter: styles.backdropFilter,
      backgroundColor: styles.backgroundColor,
      backgroundImage: styles.backgroundImage
    };
  });

  expect(dialogSurface.backgroundColor).toMatch(/^rgb\(\d+,\s*\d+,\s*\d+\)$/);
  expect(dialogSurface.backgroundImage).toBe("none");
  expect(dialogSurface.backdropFilter).toBe("none");
  await dialog.evaluate(async (frame) => {
    await Promise.all(frame.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
  });

  const viewport = page.viewportSize();
  const dialogBox = await dialog.boundingBox();
  const figure = dialog.locator(".research-media-dialog__figure");
  const image = dialog.locator(".research-media-dialog__image");
  const closeButton = dialog.locator(".research-media-dialog__close");
  const [figureBox, imageBox, closeBox, overflow] = await Promise.all([
    figure.boundingBox(),
    image.boundingBox(),
    closeButton.boundingBox(),
    dialog.evaluate((frame) => {
      const figureElement = frame.querySelector<HTMLElement>(".research-media-dialog__figure");
      const imageElement = frame.querySelector<HTMLImageElement>(".research-media-dialog__image");

      return {
        figure: figureElement
          ? {
              clientHeight: figureElement.clientHeight,
              clientWidth: figureElement.clientWidth,
              scrollHeight: figureElement.scrollHeight,
              scrollWidth: figureElement.scrollWidth
            }
          : null,
        frame: {
          clientHeight: frame.clientHeight,
          clientWidth: frame.clientWidth,
          scrollHeight: frame.scrollHeight,
          scrollWidth: frame.scrollWidth
        },
        image: imageElement
          ? {
              complete: imageElement.complete,
              naturalHeight: imageElement.naturalHeight,
              naturalWidth: imageElement.naturalWidth
            }
          : null
      };
    })
  ]);

  expect(viewport).not.toBeNull();
  expect(dialogBox).not.toBeNull();
  expect(figureBox).not.toBeNull();
  expect(imageBox).not.toBeNull();
  expect(closeBox).not.toBeNull();
  await expect(closeButton).toHaveCSS("position", "absolute");
  expect(dialogBox!.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.x + dialogBox!.width).toBeLessThanOrEqual(viewport!.width + 1);
  expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(viewport!.height + 1);
  const minimumGutter = viewport!.width >= 768 ? 32 : 16;
  expect(dialogBox!.x).toBeGreaterThanOrEqual(minimumGutter - 1);
  expect(viewport!.width - (dialogBox!.x + dialogBox!.width)).toBeGreaterThanOrEqual(minimumGutter - 1);
  expect(dialogBox!.y).toBeGreaterThanOrEqual(minimumGutter - 1);
  expect(viewport!.height - (dialogBox!.y + dialogBox!.height)).toBeGreaterThanOrEqual(minimumGutter - 1);
  expect(dialogBox!.height).toBeLessThanOrEqual(viewport!.height * 0.84 + 1);
  expect(figureBox!.x).toBeGreaterThanOrEqual(dialogBox!.x);
  expect(figureBox!.y).toBeGreaterThanOrEqual(dialogBox!.y);
  expect(figureBox!.x + figureBox!.width).toBeLessThanOrEqual(dialogBox!.x + dialogBox!.width + 1);
  expect(figureBox!.y + figureBox!.height).toBeLessThanOrEqual(dialogBox!.y + dialogBox!.height + 1);
  expect(imageBox!.x).toBeGreaterThanOrEqual(figureBox!.x);
  expect(imageBox!.y).toBeGreaterThanOrEqual(figureBox!.y);
  expect(imageBox!.x + imageBox!.width).toBeLessThanOrEqual(figureBox!.x + figureBox!.width + 1);
  expect(imageBox!.y + imageBox!.height).toBeLessThanOrEqual(figureBox!.y + figureBox!.height + 1);
  expect(closeBox!.x).toBeGreaterThanOrEqual(dialogBox!.x);
  expect(closeBox!.y).toBeGreaterThanOrEqual(dialogBox!.y);
  expect(closeBox!.x + closeBox!.width).toBeLessThanOrEqual(dialogBox!.x + dialogBox!.width + 1);
  expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(dialogBox!.y + dialogBox!.height + 1);
  expect(closeBox!.width).toBeGreaterThanOrEqual(44);
  expect(closeBox!.height).toBeGreaterThanOrEqual(44);
  expect(overflow.frame.scrollWidth).toBeLessThanOrEqual(overflow.frame.clientWidth + 1);
  expect(overflow.frame.scrollHeight).toBeLessThanOrEqual(overflow.frame.clientHeight + 1);
  expect(overflow.figure).not.toBeNull();
  expect(overflow.figure!.scrollWidth).toBeLessThanOrEqual(overflow.figure!.clientWidth + 1);
  expect(overflow.figure!.scrollHeight).toBeLessThanOrEqual(overflow.figure!.clientHeight + 1);
  expect(overflow.image).toMatchObject({ complete: true });
  expect(overflow.image!.naturalWidth).toBeGreaterThan(0);
  expect(overflow.image!.naturalHeight).toBeGreaterThan(0);
}

test.describe("Research showcase", () => {
  test("keeps alternating project rows and accessible technical disclosures", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);

    const projects = await expectResearchProjectsOrEmptyState(page);
    if (!projects) {
      await expect(page.locator(".detail-mode-control")).toHaveCount(0);
      return;
    }
    await expectResolverOwnedMediaTitles(projects);
    await expectDetailModeSwitch(page);

    for (let index = 0; index < (await projects.count()); index += 1) {
      await expectRenderedCardIdentity(projects.nth(index), index);
    }

    const desktopLayout = await projects.evaluateAll((cards) =>
      cards.map((card, index) => {
        const visual = card.querySelector<HTMLElement>(".research-project__visual")?.getBoundingClientRect();
        const content = card.querySelector<HTMLElement>(".research-project__content")?.getBoundingClientRect();

        return {
          contentX: content?.x,
          index,
          side: card.getAttribute("data-visual-side"),
          visualX: visual?.x
        };
      })
    );

    expect(desktopLayout.length).toBeGreaterThan(0);
    for (const { contentX, index, side, visualX } of desktopLayout) {
      expect(side).toBe(index % 2 === 0 ? "left" : "right");
      expect(visualX).toBeDefined();
      expect(contentX).toBeDefined();

      if (side === "left") {
        expect(visualX!).toBeLessThan(contentX!);
      } else {
        expect(contentX!).toBeLessThan(visualX!);
      }
    }

    const disclosureProject = await getFirstProjectWithDisclosure(projects);
    test.skip(!disclosureProject, "Legacy research content can legitimately omit expandable detail disclosures.");

    const disclosures = disclosureProject!.locator("button.detail-section__trigger");
    const firstDisclosure = disclosures.first();
    await firstDisclosure.click();
    await expect(firstDisclosure).toHaveAttribute("aria-expanded", "true");
    const panelId = await firstDisclosure.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    const panel = page.locator(`#${panelId}`);
    await expect(panel).toHaveAttribute("aria-hidden", "false");
    await expect(panel.getByRole("list").first()).toBeVisible();

    if (await disclosures.count() > 1) {
      const secondDisclosure = disclosures.nth(1);
      await firstDisclosure.focus();
      await page.keyboard.press("Tab");
      await expect(panel.locator(".detail-section__panel-scroll")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(secondDisclosure).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(firstDisclosure).toHaveAttribute("aria-expanded", "false");
      await expect(secondDisclosure).toHaveAttribute("aria-expanded", "true");
      await secondDisclosure.press("Escape");
      await expect(secondDisclosure).toHaveAttribute("aria-expanded", "false");
      await expect(secondDisclosure).toBeFocused();
    } else {
      await firstDisclosure.press("Escape");
      await expect(firstDisclosure).toHaveAttribute("aria-expanded", "false");
      await expect(firstDisclosure).toBeFocused();
    }
  });

  test("clips each desktop visual column at the card's outer corners", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);

    const projects = await expectResearchProjectsOrEmptyState(page);
    if (!projects) return;

    await settlePageEntryMotion(page);
    await expect(projects.first()).toBeVisible();
    const projectCount = await projects.count();
    expect(projectCount).toBeGreaterThan(0);

    // Select and measure in one browser task to avoid stale element handles.
    const clipping = await page.evaluate(() =>
      Array.from(document.querySelectorAll("article.research-project"), (card) => {
        const visual = card.querySelector<HTMLElement>(".research-project__visual");
        if (!visual) throw new Error("Research project is missing its visual column.");

        const cardRect = card.getBoundingClientRect();
        const visualRect = visual.getBoundingClientRect();
        if (!card.isConnected || !visual.isConnected || cardRect.width <= 0 || cardRect.height <= 0 ||
          visualRect.width <= 0 || visualRect.height <= 0) {
          throw new Error("Research project and visual column must have connected, nonzero geometry.");
        }
        const styles = getComputedStyle(visual);
        return {
          card: { left: cardRect.left, right: cardRect.right },
          corners: {
            bottomLeft: parseFloat(styles.borderBottomLeftRadius),
            bottomRight: parseFloat(styles.borderBottomRightRadius),
            topLeft: parseFloat(styles.borderTopLeftRadius),
            topRight: parseFloat(styles.borderTopRightRadius)
          },
          overflow: styles.overflow,
          side: card.getAttribute("data-visual-side"),
          visual: { left: visualRect.left, right: visualRect.right }
        };
      })
    );

    expect(clipping).toHaveLength(projectCount);
    for (const project of clipping) {
      expect(project.overflow).toBe("hidden");
      if (project.side === "left") {
        expect(Math.abs(project.visual.left - project.card.left)).toBeCloseTo(1, 1);
        expect(project.corners.topLeft).toBeGreaterThan(0);
        expect(project.corners.bottomLeft).toBeGreaterThan(0);
        expect(project.corners.topRight).toBe(0);
        expect(project.corners.bottomRight).toBe(0);
      } else {
        expect(Math.abs(project.visual.right - project.card.right)).toBeCloseTo(1, 1);
        expect(project.corners.topRight).toBeGreaterThan(0);
        expect(project.corners.bottomRight).toBeGreaterThan(0);
        expect(project.corners.topLeft).toBe(0);
        expect(project.corners.bottomLeft).toBe(0);
      }
    }
  });

  test("keeps CytoCV abstract-first in two rows and vertically centers abstract-only projects", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);

    const projects = await expectResearchProjectsOrEmptyState(page);
    if (!projects) return;

    const cytocv = page.locator('article.research-project[id="cytocv-miller-lab"]');
    const stack = page.locator('#cytocv-miller-lab .research-media-stack');
    await expect(page.locator(".research-media-stack")).toHaveCount(1);
    await expect(stack).toHaveCount(1);
    const rows = stack.locator(":scope > .research-project__media-row");
    await expect(rows).toHaveCount(2);
    await expect(stack.locator(":scope > .research-project__media-divider")).toHaveCount(1);
    await expect(rows.nth(0)).toHaveClass(/research-project__media-row--abstract/);
    await expect(rows.nth(1)).toHaveClass(/research-project__media-row--video/);
    await expect(rows.nth(0).locator(":scope > .research-abstract")).toHaveCount(1);
    await expect(rows.nth(1).locator(":scope > .research-video")).toHaveCount(1);
    await expect(cytocv.locator(".research-media-title")).toHaveCount(2);

    const stackGeometry = await stack.evaluate((stackElement) => {
      const rows = Array.from(stackElement.querySelectorAll<HTMLElement>(":scope > .research-project__media-row"));
      const divider = stackElement.querySelector<HTMLElement>(":scope > .research-project__media-divider");
      if (rows.length !== 2 || !divider) throw new Error("CytoCV is missing its abstract, divider, or video row.");
      const stackBox = stackElement.getBoundingClientRect();
      const dividerBox = divider.getBoundingClientRect();
      return {
        divider: {
          height: dividerBox.height,
          left: dividerBox.left - stackBox.left,
          right: stackBox.right - dividerBox.right,
        },
        rows: rows.map((row) => {
          const rowBox = row.getBoundingClientRect();
          const medium = row.querySelector<HTMLElement>(":scope > .research-abstract, :scope > .research-video");
          if (!medium) throw new Error("CytoCV media row is empty.");
          const mediumBox = medium.getBoundingClientRect();
          const style = getComputedStyle(row);
          return {
            alignContent: style.alignContent,
            height: rowBox.height,
            left: mediumBox.left - rowBox.left,
            paddingLeft: style.paddingLeft,
            paddingRight: style.paddingRight,
            right: rowBox.right - mediumBox.right,
            width: mediumBox.width,
          };
        }),
      };
    });
    expect(stackGeometry.divider.height).toBeCloseTo(1, 0);
    expect(stackGeometry.divider.left).toBeCloseTo(24, 0);
    expect(stackGeometry.divider.right).toBeCloseTo(24, 0);
    expect(stackGeometry.rows[0]!.height).toBeCloseTo(stackGeometry.rows[1]!.height, 0);
    for (const row of stackGeometry.rows) {
      expect(row.alignContent).toBe("center");
      expect(row.paddingLeft).toBe("16px");
      expect(row.paddingRight).toBe("16px");
      expect(row.width).toBeLessThanOrEqual(512);
      expect(Math.abs(row.left - row.right)).toBeLessThanOrEqual(1);
    }

    const abstractOnlyProjects = projects.filter({ has: page.locator(".research-project__single-media") });
    const abstractOnlyProjectCount = await abstractOnlyProjects.count();
    expect(abstractOnlyProjectCount).toBeGreaterThan(0);
    expect(abstractOnlyProjectCount).toBe((await projects.count()) - 1);
    for (let index = 0; index < abstractOnlyProjectCount; index += 1) {
      const project = abstractOnlyProjects.nth(index);
      const wrapper = project.locator(".research-project__single-media");
      await expect(wrapper).toHaveCount(1);
      await expect(project.locator(".research-abstract")).toHaveCount(1);
      await expect(project.locator(".research-media-title")).toHaveCount(1);
      await expect(project.locator(".research-media-stack, .research-project__media-row, .research-project__media-divider, .research-video")).toHaveCount(0);

      const geometry = await wrapper.evaluate((wrapperElement) => {
        const abstract = wrapperElement.querySelector<HTMLElement>(":scope > .research-abstract");
        const visual = wrapperElement.closest<HTMLElement>(".research-project__visual");
        if (!abstract || !visual) throw new Error("Abstract-only project is missing its media group or visual column.");
        const wrapperBox = wrapperElement.getBoundingClientRect();
        const abstractBox = abstract.getBoundingClientRect();
        const visualBox = visual.getBoundingClientRect();
        const style = getComputedStyle(wrapperElement);
        return {
          alignContent: style.alignContent,
          bottom: wrapperBox.bottom - abstractBox.bottom,
          height: wrapperBox.height,
          left: abstractBox.left - wrapperBox.left,
          padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft],
          right: wrapperBox.right - abstractBox.right,
          top: abstractBox.top - wrapperBox.top,
          visualHeight: visualBox.height,
          width: abstractBox.width,
        };
      });
      expect(geometry.alignContent).toBe("center");
      expect(geometry.padding).toEqual(["16px", "16px", "16px", "16px"]);
      expect(geometry.height).toBeCloseTo(geometry.visualHeight, 0);
      expect(geometry.width).toBeLessThanOrEqual(512);
      expect(Math.abs(geometry.left - geometry.right)).toBeLessThanOrEqual(1);
      expect(Math.abs(geometry.top - geometry.bottom)).toBeLessThanOrEqual(1);
      await expectAbstractFrameGeometry(project.locator(".research-abstract__trigger"));
    }

    await expect(page.locator("[data-research-explainer], .research-explainer__playback-control, svg.research-explainer__diagram")).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });

  test("uses natural abstract-only height on narrow layouts without removed media controls", async ({ page }) => {
    for (const viewport of [{ width: 920, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await page.goto("/research");
      await settleLayout(page);

      const projects = await expectResearchProjectsOrEmptyState(page);
      if (!projects) continue;
      await expect(page.locator("[data-research-explainer], .research-explainer__playback-control, svg.research-explainer__diagram")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Read transcript" })).toHaveCount(0);
      await expect(page.getByText(/read the transcript|transcript for the narrated workflow/i)).toHaveCount(0);

      const abstractOnlyProjects = projects.filter({ has: page.locator(".research-project__single-media") });
      const abstractOnlyProjectCount = await abstractOnlyProjects.count();
      expect(abstractOnlyProjectCount).toBeGreaterThan(0);
      expect(abstractOnlyProjectCount).toBe((await projects.count()) - 1);
      for (let index = 0; index < abstractOnlyProjectCount; index += 1) {
        const project = abstractOnlyProjects.nth(index);
        const wrapper = project.locator(".research-project__single-media");
        await expect(wrapper).toHaveCount(1);
        const geometry = await wrapper.evaluate((wrapperElement) => {
          const abstract = wrapperElement.querySelector<HTMLElement>(":scope > .research-abstract");
          if (!abstract) throw new Error("Abstract-only wrapper has no graphical abstract.");
          const wrapperBox = wrapperElement.getBoundingClientRect();
          const abstractBox = abstract.getBoundingClientRect();
          const style = getComputedStyle(wrapperElement);
          return {
            alignContent: style.alignContent,
            bottom: wrapperBox.bottom - abstractBox.bottom,
            height: wrapperBox.height,
            mediaHeight: abstractBox.height,
            padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft],
            top: abstractBox.top - wrapperBox.top,
          };
        });
        expect(geometry.alignContent).toBe("start");
        expect(geometry.padding).toEqual(["16px", "16px", "16px", "16px"]);
        expect(geometry.top).toBeCloseTo(16, 0);
        expect(geometry.bottom).toBeCloseTo(16, 0);
        expect(geometry.height).toBeCloseTo(geometry.mediaHeight + 32, 0);
        await expectAbstractFrameGeometry(project.locator(".research-abstract__trigger"));
      }

      await expectNoHorizontalOverflow(page);
    }
  });

  test("keeps a long desktop evidence body keyboard-scrollable before Escape restores its summary", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 180 });
    await page.goto("/research");
    await settleLayout(page);

    const projects = await expectResearchProjectsOrEmptyState(page);
    if (!projects) return;
    const trigger = projects.locator("button.detail-section__trigger").first();
    if (!(await trigger.count())) return;

    const panel = page.locator(`#${await trigger.getAttribute("aria-controls")}`);
    const scrollport = panel.locator(".detail-section__panel-scroll");
    await trigger.scrollIntoViewIfNeeded();
    await trigger.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(scrollport).toBeFocused();
    await settleDetailPanelMotion(panel);
    await expectDetailPanelScrollportFocusVisible(scrollport);

    const scrollable = await scrollport.evaluate((element) => element.scrollHeight > element.clientHeight);
    expect(scrollable).toBe(true);
    await page.keyboard.press("PageDown");
    await expect.poll(() => scrollport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");

    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toBeFocused();

    await trigger.press("Enter");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.setViewportSize({ width: 1100, height: 180 });
    await expect(scrollport).toHaveCSS("max-height", "108px");
    await page.setViewportSize({ width: 980, height: 900 });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(panel).toHaveCSS("position", "static");
    await expect(scrollport).toHaveCSS("max-height", "none");
  });

  test("opens each rendered graphical abstract in a fitted dialog and restores the exact trigger", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);

    const abstractTriggers = await getRenderedAbstractTriggers(page);
    if (abstractTriggers.length === 0) return;

    for (const trigger of abstractTriggers) {
      const thumbnail = trigger.locator(".research-abstract__thumbnail");
      await trigger.scrollIntoViewIfNeeded();
      await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
      await expect(thumbnail).toHaveCSS("object-fit", "contain");
      await expect
        .poll(() =>
          thumbnail.evaluate(
            (image) =>
              (image as HTMLImageElement).complete &&
              (image as HTMLImageElement).naturalHeight > 0 &&
              (image as HTMLImageElement).naturalWidth > 0
          )
        )
        .toBe(true);

      await trigger.click();
      const dialog = page.getByRole("dialog", { name: /Graphical abstract for/ });
      await expect(dialog).toBeVisible();
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await expect(dialog.locator(".research-media-dialog__image")).toHaveCSS("object-fit", "contain");
      await expectDialogFitsViewport(page, dialog);

      const closeButton = dialog.getByRole("button", { name: /Close graphical abstract for/ });
      await expect(closeButton).toBeFocused();
      await closeButton.click();
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    }

    const trigger = abstractTriggers[0]!;
    const dialog = page.getByRole("dialog", { name: /Graphical abstract for/ });

    await trigger.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    await trigger.click();
    await expect(dialog).toBeVisible();
    await page.getByTestId("research-media-dialog").click({ position: { x: 2, y: 2 } });
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("anchors full-width graphical abstracts to their local frame at every framing boundary", async ({ page }) => {
    test.slow();

    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 1280, height: 600 },
      { width: 921, height: 900 },
      { width: 920, height: 900 },
      { width: 320, height: 568 },
      { width: 390, height: 568 }
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/research");
      await settleLayout(page);

      for (const trigger of await getRenderedAbstractTriggers(page)) {
        await expectAbstractFrameGeometry(trigger);
      }

      await expectNoHorizontalOverflow(page);
    }
  });

  test("supports keyboard activation, focus trapping, scroll locking, and rapid reopen", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);

    const trigger = (await getRenderedAbstractTriggers(page))[0];
    if (!trigger) return;
    const originalBodyOverflow = await page.evaluate(() => document.body.style.overflow);

    await trigger.scrollIntoViewIfNeeded();
    await trigger.focus();
    await trigger.press("Enter");

    const dialog = page.getByRole("dialog", { name: /Graphical abstract for/ });
    const closeButton = dialog.getByRole("button", { name: /Close graphical abstract for/ });
    await expect(dialog).toBeVisible();
    await expect(closeButton).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("hidden");

    await page.keyboard.press("Tab");
    await expect(closeButton).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(closeButton).toBeFocused();
    await trigger.focus();
    await expect(closeButton).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe(originalBodyOverflow);

    await trigger.press("Space");
    await expect(dialog).toBeVisible();
    await page.getByTestId("research-media-dialog").click({ position: { x: 2, y: 2 } });
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.press("Enter");
    await expect(dialog).toBeVisible();
    await closeButton.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test("stacks rendered projects and detail controls without horizontal overflow on narrow screens", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto("/research");
    await settleLayout(page);

    const abstractTriggers = await getRenderedAbstractTriggers(page);
    const projects = await expectResearchProjectsOrEmptyState(page);

    await expectNoHorizontalOverflow(page);

    if (!projects) {
      await expect(page.locator(".detail-mode-control")).toHaveCount(0);
      return;
    }
    await expectResolverOwnedMediaTitles(projects);

    const modeControl = page.locator(".detail-mode-control");
    const modeSwitch = modeControl.locator(".detail-mode-switch");
    const firstProject = projects.first();

    await expect(modeControl).toBeVisible();

    const [controlBox, switchBox, visualBox, contentBox] = await Promise.all([
      modeControl.boundingBox(),
      modeSwitch.boundingBox(),
      firstProject.locator(".research-project__visual").boundingBox(),
      firstProject.locator(".research-project__content").boundingBox()
    ]);
    expect(controlBox).not.toBeNull();
    expect(switchBox).not.toBeNull();
    expect(visualBox).not.toBeNull();
    expect(contentBox).not.toBeNull();
    expect(switchBox!.width).toBeLessThanOrEqual(controlBox!.width);
    expect(visualBox!.y).toBeLessThan(contentBox!.y);
    expect(Math.abs(visualBox!.x - contentBox!.x)).toBeLessThanOrEqual(1);

    const resourceTargets = await firstProject.locator(".research-project__resource").evaluateAll((resources) =>
      resources.map((resource) => resource.getBoundingClientRect().height)
    );
    for (const height of resourceTargets) expect(height).toBeGreaterThanOrEqual(44);

    for (const abstractTrigger of abstractTriggers) {
      const thumbnail = abstractTrigger.locator(".research-abstract__thumbnail");
      await expectAbstractFrameGeometry(abstractTrigger);
      await expect(abstractTrigger).toHaveCSS("aspect-ratio", "16 / 9");
      await expect(thumbnail).toHaveCSS("object-fit", "contain");
      await expect
        .poll(() => thumbnail.evaluate((image) => (image as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
      await abstractTrigger.click();
      const dialog = page.getByRole("dialog", { name: /Graphical abstract for/ });
      await expect(dialog).toBeVisible();
      await expectDialogFitsViewport(page, dialog);
      await dialog.getByRole("button", { name: /Close graphical abstract for/ }).click();
      await expect(dialog).toBeHidden();
      await expectNoHorizontalOverflow(page);
    }
  });

  test("contains every abstract dialog in short desktop and mobile viewports", async ({ page }) => {
    for (const viewport of [
      { width: 1280, height: 600 },
      { width: 320, height: 568 },
      { width: 390, height: 568 }
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/research");
      await settleLayout(page);

      const abstractTriggers = await getRenderedAbstractTriggers(page);
      for (const trigger of abstractTriggers) {
        await expectAbstractFrameGeometry(trigger);
        await trigger.click();

        const dialog = page.getByRole("dialog", { name: /Graphical abstract for/ });
        await expectDialogFitsViewport(page, dialog);
        await dialog.getByRole("button", { name: /Close graphical abstract for/ }).click();
        await expect(dialog).toHaveCount(0);
      }

      await expectNoHorizontalOverflow(page);
    }
  });

  test("honors the exact research layout breakpoints without overflow", async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });

    for (const width of [921, 920, 621, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/research");
      await settleLayout(page);

      const projects = await expectResearchProjectsOrEmptyState(page);
      await expectNoHorizontalOverflow(page);
      if (!projects) continue;

      const firstProject = projects.first();
      const [visualBox, contentBox] = await Promise.all([
        firstProject.locator(".research-project__visual").boundingBox(),
        firstProject.locator(".research-project__content").boundingBox()
      ]);
      expect(visualBox).not.toBeNull();
      expect(contentBox).not.toBeNull();

      if (width === 921) {
        expect(Math.abs(visualBox!.y - contentBox!.y)).toBeLessThanOrEqual(1);
        expect(visualBox!.x).toBeLessThan(contentBox!.x);
      } else {
        expect(visualBox!.y).toBeLessThan(contentBox!.y);
        expect(Math.abs(visualBox!.x - contentBox!.x)).toBeLessThanOrEqual(1);
      }

      if (width === 621 || width === 620) {
        const resources = firstProject.locator(".research-project__resources");
        if (await resources.count()) {
          await expect(resources).toHaveCSS("flex-direction", width === 620 ? "column" : "row");
        }
      }
    }
  });

  test("renders research visuals and abstract dialogs against solid surfaces in every palette", async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);

    const projects = await expectResearchProjectsOrEmptyState(page);
    if (!projects) return;

    for (const theme of ["navy", "light", "dark"] as const) {
      await reloadWithStoredTheme(page, theme);
      await settleLayout(page);
      const themedProjects = await expectResearchProjectsOrEmptyState(page);
      if (!themedProjects) throw new Error("Research projects disappeared after selecting a stored palette.");

      const visualSurfaces = await themedProjects
        .locator(".research-project__visual > :is(.research-visual, .research-media-stack, .research-project__single-media)")
        .evaluateAll((visuals) => {
        return visuals.map((visual) => {
          const styles = getComputedStyle(visual);
          return {
            backgroundColor: styles.backgroundColor,
            backgroundImage: styles.backgroundImage,
            opacity: styles.opacity
          };
        });
        });

      expect(visualSurfaces).toHaveLength(await themedProjects.count());
      for (const surface of visualSurfaces) {
        expect(surface.backgroundColor).toMatch(/^rgb\(\d+,\s*\d+,\s*\d+\)$/);
        expect(surface.backgroundImage).toBe("none");
        expect(surface.opacity).toBe("1");
      }

      const trigger = (await getRenderedAbstractTriggers(page))[0];
      if (!trigger) continue;
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const dialog = page.getByRole("dialog", { name: /Graphical abstract for/ });
      await expectDialogFitsViewport(page, dialog);
      await expect(dialog).toHaveCSS("box-shadow", /rgba?\(/);
      await dialog.getByRole("button", { name: /Close graphical abstract for/ }).click();
      await expect(dialog).toBeHidden();
    }
  });

  test("removes research detail transitions when reduced motion is requested", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);

    const projects = await expectResearchProjectsOrEmptyState(page);
    await expectNoHorizontalOverflow(page);

    if (!projects) {
      await expect(page.locator(".detail-mode-control")).toHaveCount(0);
      return;
    }

    await expectDetailModeSwitch(page);

    await expect(projects.locator(".research-project__body").first()).toHaveCSS("animation-name", "none");
    await expect(page.locator(".detail-mode-switch__lens")).toHaveCSS("transition-duration", "0s");

    const abstractTrigger = (await getRenderedAbstractTriggers(page))[0];
    if (abstractTrigger) {
      await expect(abstractTrigger).toHaveCSS("transition-duration", "0s");
      await abstractTrigger.click();
      const dialogRoot = page.getByTestId("research-media-dialog");
      await expect(dialogRoot).toHaveAttribute("data-reduced-motion", "true");
      await page.keyboard.press("Escape");
      await expect(dialogRoot).toBeHidden();
    }

    const disclosureProject = await getFirstProjectWithDisclosure(projects);
    if (disclosureProject) {
      const disclosure = disclosureProject.locator("button.detail-section__trigger").first();
      await disclosure.click();
      const panelId = await disclosure.getAttribute("aria-controls");
      expect(panelId).toBeTruthy();
      await expect(page.locator(`#${panelId}`)).toHaveCSS("transition-duration", "0s");
      await disclosure.press("Escape");
      await expectReducedMotionDetailOutline(disclosure);
    }
  });

  test("keeps research evidence overlays out of flow through real keyboard and pointer interactions", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);

    const projects = await expectResearchProjectsOrEmptyState(page);
    if (!projects) return;
    await expectDetailModeSwitch(page);

    const expandableIndexes = await getExpandableResearchProjectIndexes(projects);
    test.skip(expandableIndexes.length === 0, "Overlay regression requires an expandable Research project.");

    const overlayTarget = await findResearchOverlayTarget(
      page,
      projects,
      expandableIndexes,
    );
    test.skip(
      overlayTarget === undefined,
      "Overlay regression requires a rendered Research disclosure with a visible overlap target.",
    );
    if (!overlayTarget) return;

    const activeIndex = overlayTarget.projectIndex;
    const activeProject = projects.nth(activeIndex);
    const activeTrigger = activeProject
      .locator("button.detail-section__trigger")
      .nth(overlayTarget.triggerIndex);
    const panel = page.locator(`#${await activeTrigger.getAttribute("aria-controls")}`);
    const root = page.locator("main");
    const selectors = { card: "article.research-project", resource: ".research-project__resources" };

    await activeTrigger.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    await settleDetailOverlayMotion(root);
    const collapsedLayout = await getDetailOverlaySample(root, selectors);
    const openingSamples = sampleDetailOverlay(root, selectors);
    const openingScrollportSamples = sampleDetailPanelScrollport(panel);
    await activeTrigger.focus();
    await page.keyboard.press("Enter");
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "true");
    await expect(panel).toHaveAttribute("aria-hidden", "false");
    await expect(panel).toHaveCSS("position", "absolute");
    await expect(panel).toHaveCSS("background-image", "none");
    await expect(panel).toHaveCSS("background-color", /^rgb\(/);
    expectStableDetailOverlay(await openingSamples, collapsedLayout);
    expectDetailPanelScrollportWithoutOverflow(await openingScrollportSamples);

    const activePanelId = await panel.getAttribute("id");
    expect(activePanelId).toBeTruthy();
    if (!activePanelId) return;

    const overlayHit = await getResearchOverlayHit(page, activePanelId);
    expect(overlayHit.overlap).toBe(true);
    expect(overlayHit.panelOwnsTop).toBe(true);

    const selectableText = panel.locator(".detail-section__details li").first();
    await selectableText.evaluate((element) =>
      element.scrollIntoView({ behavior: "instant", block: "center" })
    );
    await page.evaluate(
      () => new Promise<void>((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())))
    );
    const textLine = await selectableText.evaluate((element) => {
      const text = Array.from(element.childNodes).find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (!text) throw new Error("The active evidence detail has no text node to select.");

      const range = document.createRange();
      range.selectNodeContents(text);
      const rect = range.getClientRects()[0];
      if (!rect) throw new Error("The active evidence detail has no selectable text geometry.");
      const y = rect.top + rect.height / 2;
      const startX = rect.left + Math.min(8, rect.width / 4);
      const endX = rect.right - Math.min(8, rect.width / 4);
      return {
        endX,
        hitEnd: element.contains(document.elementFromPoint(endX, y)),
        hitStart: element.contains(document.elementFromPoint(startX, y)),
        startX,
        visible: rect.left >= 0 && rect.right <= window.innerWidth && rect.top >= 0 && rect.bottom <= window.innerHeight,
        y
      };
    });
    expect(textLine.visible).toBe(true);
    expect(textLine.hitStart).toBe(true);
    expect(textLine.hitEnd).toBe(true);
    await page.mouse.move(textLine.startX, textLine.y);
    await page.mouse.down();
    await page.mouse.move(
      textLine.endX,
      textLine.y,
      { steps: 12 }
    );
    await page.mouse.up();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const selection = document.getSelection();
          return selection?.type === "Range" && Boolean(selection.toString().trim());
        })
      )
      .toBe(true);
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "true");

    await page.locator("main").click({ position: { x: 5, y: 5 } });
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "false");
    await activeTrigger.press("Enter");
    await panel.locator(".detail-section__panel-content").click();
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "false");

    await activeTrigger.press("Enter");
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "true");
    const resource = await findResearchResourceWithFreeHitTarget(page);
    if (resource) {
      await resource.click();
      await expect(activeTrigger).toHaveAttribute("aria-expanded", "false");
      await activeTrigger.press("Enter");
      await page.mouse.move(0, 0);
      await settleDetailOverlayMotion(root);
    }
    const openedPanelMotion = await getDetailPanelMotionSample(panel);
    const closingPanelMotionSamples = sampleDetailPanelMotion(panel);
    const closingSamples = sampleDetailOverlay(root, selectors);
    const closingScrollportSamples = sampleDetailPanelScrollport(panel);
    await activeTrigger.press("Escape");
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(activeTrigger).toBeFocused();
    expectDetailPanelClosingMotion(await closingPanelMotionSamples, openedPanelMotion);
    expectStableDetailOverlay(await closingSamples, collapsedLayout);
    expectDetailPanelScrollportWithoutOverflow(await closingScrollportSamples);

    await activeTrigger.click();
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "true");
    await settleDetailPanelMotion(panel);
    const openedPointerClosePanelMotion = await getDetailPanelMotionSample(panel);
    const pointerClosePanelMotionSamples = sampleDetailPanelMotion(panel);
    await activeTrigger.click();
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "false");
    expectDetailPanelClosingMotion(await pointerClosePanelMotionSamples, openedPointerClosePanelMotion);

    await activeTrigger.click();
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "true");
    const rapidScrollportSamples = sampleDetailPanelScrollport(panel);
    const rapidPanelMotionSamples = sampleDetailPanelMotion(panel);
    await activeTrigger.press("Escape");
    await activeTrigger.press("Enter");
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "true");
    await settleDetailPanelMotion(panel);
    await expect(activeTrigger.locator("..")).toHaveAttribute("data-visual-state", "open");
    expectDetailPanelRapidReopen(await rapidPanelMotionSamples);
    expectDetailPanelScrollportWithoutOverflow(await rapidScrollportSamples);

    await page.mouse.move(0, 0);
    await settleDetailOverlayMotion(root);

    const globalSwitchIndex = expandableIndexes.find((index) => index !== activeIndex);
    if (globalSwitchIndex !== undefined) {
      const switchTrigger = projects.nth(globalSwitchIndex).locator("button.detail-section__trigger").first();
      const switchPanel = page.locator(`#${await switchTrigger.getAttribute("aria-controls")}`);

      const openedSwitchPanelMotion = await getDetailPanelMotionSample(panel);
      const switchingPanelMotionSamples = sampleDetailPanelMotion(panel);
      await switchTrigger.focus();
      const switchingSamples = sampleDetailOverlay(root, selectors);
      const switchingScrollportSamples = Promise.all([
        sampleDetailPanelScrollport(panel),
        sampleDetailPanelScrollport(switchPanel)
      ]);
      await page.keyboard.press("Enter");
      await expect(activeTrigger).toHaveAttribute("aria-expanded", "false");
      await expect(switchTrigger).toHaveAttribute("aria-expanded", "true");
      expectDetailPanelClosingMotion(await switchingPanelMotionSamples, openedSwitchPanelMotion);
      expectStableDetailOverlay(await switchingSamples, collapsedLayout);
      for (const samples of await switchingScrollportSamples) {
        expectDetailPanelScrollportWithoutOverflow(samples);
      }

      const switchTriggerId = await switchTrigger.getAttribute("id");
      expect(switchTriggerId).toBeTruthy();
      if (!switchTriggerId) throw new Error("The switched Research disclosure needs an id.");
      const openedPointerSwitchPanelMotion = await getDetailPanelMotionSample(switchPanel);
      const pointerSwitchPanelMotionSamples = sampleDetailPanelMotion(switchPanel);
      await activeTrigger.evaluate((button, openTriggerId) => {
        document.documentElement.removeAttribute("data-detail-expanded-at-outside-activation");
        button.addEventListener(
          "click",
          () => {
            document.documentElement.dataset.detailExpandedAtOutsideActivation =
              document.getElementById(openTriggerId)?.getAttribute("aria-expanded") ?? "missing";
          },
          { once: true }
        );
      }, switchTriggerId);
      await activeTrigger.click();
      await expect(page.locator("html")).toHaveAttribute("data-detail-expanded-at-outside-activation", "true");
      await expect(switchTrigger).toHaveAttribute("aria-expanded", "false");
      await expect(activeTrigger).toHaveAttribute("aria-expanded", "true");
      expectDetailPanelClosingMotion(await pointerSwitchPanelMotionSamples, openedPointerSwitchPanelMotion);
    }

    await activeProject.locator(".research-project__header").click();
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "false");
    await activeTrigger.press("Enter");
    await page.getByRole("heading", { level: 1, name: "Research" }).click();
    await expect(activeTrigger).toHaveAttribute("aria-expanded", "false");

    await activeTrigger.press("Enter");
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.mouse.move(0, 0);
    await settleDetailOverlayMotion(root);
    const resizedLayout = await getDetailOverlaySample(root, selectors);
    const resizedCloseSamples = sampleDetailOverlay(root, selectors);
    await activeTrigger.press("Escape");
    expectStableDetailOverlay(await resizedCloseSamples, resizedLayout);

    for (const theme of ["navy", "light", "dark"] as const) {
      await reloadWithStoredTheme(page, theme);
      const themeTrigger = page
        .locator("article.research-project")
        .nth(activeIndex)
        .locator("button.detail-section__trigger")
        .last();
      const themePanel = page.locator(
        `#${await themeTrigger.getAttribute("aria-controls")}`
      );
      await themeTrigger.scrollIntoViewIfNeeded();
      await themeTrigger.click();
      await expect(themePanel).toHaveCSS("background-image", "none");
      await expect(themePanel).toHaveCSS("background-color", /^rgb\(/);
      await themeTrigger.press("Escape");
    }
  });

  test("changes only the research evidence panel at the 981 and 980 boundaries", async ({ page }) => {
    for (const width of [981, 980]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/research");
      await settleLayout(page);
      await settlePageEntryMotion(page);

      const projects = await expectResearchProjectsOrEmptyState(page);
      if (!projects) continue;

      const expandableIndexes = await getExpandableResearchProjectIndexes(projects);
      const projectCount = await projects.count();
      const activeIndex = expandableIndexes.find((index) => index < projectCount - 1);
      if (activeIndex === undefined) continue;

      const trigger = projects.nth(activeIndex).locator("button.detail-section__trigger").first();
      const panel = page.locator(`#${await trigger.getAttribute("aria-controls")}`);
      const followingProject = projects.nth(activeIndex + 1);
      const root = page.locator("main");
      await trigger.scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await settleDetailOverlayMotion(root);
      const followingTop = await followingProject.evaluate((project) => project.getBoundingClientRect().top + window.scrollY);

      await trigger.click();
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await expect(panel).toHaveCSS("position", width === 981 ? "absolute" : "static");
      await settleDetailPanelMotion(panel);
      const nextFollowingTop = await followingProject.evaluate((project) => project.getBoundingClientRect().top + window.scrollY);

      if (width === 981) {
        expect(Math.abs(nextFollowingTop - followingTop)).toBeLessThanOrEqual(1);
      } else {
        expect(nextFollowingTop).toBeGreaterThan(followingTop + 1);
      }
    }
  });

  test("keeps the final evidence row as one connected project surface", async ({ page }) => {
    test.slow();

    const hasDetail = await expectConnectedDetailSurfaceAcrossPalettes(page, {
      cardSelector: "article.research-project",
      pathname: "/research"
    });
    if (!hasDetail) return;

    await expectConnectedDetailSurfaceResponsiveBoundary(page, {
      cardSelector: "article.research-project",
      pathname: "/research"
    });

    await expectReducedMotionConnectedDetailSurface(page, {
      cardSelector: "article.research-project",
      pathname: "/research"
    });
  });

  test("crossfades first, middle, and final evidence outlines with their separators", async ({ page }) => {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/research");
      await settleLayout(page);
      await settlePageEntryMotion(page);

      await expectDetailOutlineMotion(page, "article.research-project");
    }
  });

  test("keeps expanded projects at rest after focus and scrolling in every palette", async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);

    const projects = await expectResearchProjectsOrEmptyState(page);
    if (!projects) return;

    const project = await findFirstExpandableCard(projects);
    test.skip(!project, "Legacy research content can legitimately omit expandable detail disclosures.");

    await expectDisclosureFocusToKeepRestingElevation(page, project!);
  });

  test("enters mouse-opened video settings in keyboard tab order", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);
    const player = page.locator('article.research-project[id="cytocv-miller-lab"]').getByTestId("research-video-player");
    await wakeVideoControlsWithPointer(player);
    const trigger = player.getByRole("button", { name: "Open video settings" });
    const settings = player.getByTestId("video-settings");
    await trigger.click();
    await expect(settings).toHaveAttribute("data-open", "true");
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(settings.getByRole("button", { name: /^Playback speed:/ })).toBeFocused();
    const pip = settings.getByRole("button", { name: /picture in picture/i });
    if (await pip.count()) {
      await page.keyboard.press("Tab");
      await expect(pip).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(settings.getByRole("button", { name: "Open enlarged player" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(player.getByRole("button", { name: "Enter fullscreen" })).toBeFocused();
    await expect(settings).toHaveAttribute("data-open", "false");
    await page.keyboard.press("Shift+Tab");
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(player.getByRole("button", { name: /captions/i })).toBeFocused();
    await trigger.click();
    await expect(settings).toHaveAttribute("data-open", "true");
    await page.keyboard.press("Shift+Tab");
    await expect(player.getByRole("button", { name: /captions/i })).toBeFocused();
  });

  test("plays CytoCV with enhanced caption, seek, setting, fullscreen, and paused dialog handoff controls", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/research");
    await settleLayout(page);

    const project = page.locator('article.research-project[id="cytocv-miller-lab"]');
    const player = project.getByTestId("research-video-player");
    const video = player.locator("video.research-video-player__media");
    await expect(project).toHaveCount(1);
    await expectCustomPlayerContained(player);
    await expect(video).toHaveAttribute("preload", "metadata");
    await expect(video).toHaveAttribute("playsinline", "");
    await expect(video).not.toHaveAttribute("autoplay");
    await expect(video).not.toHaveAttribute("controls");
    await expect(project.getByRole("link", { name: "Read transcript" })).toHaveCount(0);
    await expect(project.getByText(/read the transcript|transcript for the narrated workflow/i)).toHaveCount(0);
    await expect(project.getByRole("link", { name: "Download MP4" })).toHaveCount(0);
    await expect
      .poll(() => video.evaluate((element) => (element as HTMLVideoElement).readyState >= HTMLMediaElement.HAVE_METADATA))
      .toBe(true);

    const bottomControls = player.getByTestId("research-video-bottom-controls");
    const centerControl = player.locator("button.research-video-player__center-control");
    await expect(player).toHaveAttribute("data-controls-visible", "false");
    await expect(bottomControls).toHaveCSS("opacity", "0");
    await expect(bottomControls).toHaveAttribute("aria-hidden", "true");
    await expect(centerControl).toHaveCSS("opacity", "0");
    await expect(centerControl).toHaveCSS("pointer-events", "none");
    await wakeVideoControlsWithPointer(player);
    await expect(bottomControls).toHaveCSS("opacity", "1");
    await expect(centerControl).toHaveCSS("opacity", "1");
    await page.waitForTimeout(4_150);
    await expect(player).toHaveAttribute("data-controls-visible", "false");
    await expect(bottomControls).toHaveCSS("opacity", "0");
    await expect(centerControl).toHaveCSS("opacity", "0");
    await wakeVideoControlsWithPointer(player);
    await expect(bottomControls).toHaveCSS("opacity", "1");
    await expect(centerControl).toHaveCSS("opacity", "1");
    await page.mouse.move(0, 0);
    await expect(player).toHaveAttribute("data-controls-visible", "false");
    await expect(bottomControls).toHaveCSS("opacity", "0");
    await expect(centerControl).toHaveCSS("opacity", "0");
    await centerControl.focus();
    await page.keyboard.press("ArrowRight");
    await expect(player).toHaveAttribute("data-controls-visible", "true");
    await expect(bottomControls).toHaveCSS("opacity", "1");
    await expect(centerControl).toHaveCSS("opacity", "1");

    const soundButton = player.getByRole("button", { name: "Mute video" });
    const volumeRange = player.getByTestId("video-volume-range");
    await soundButton.click();
    await expect(volumeRange).toHaveAttribute("data-open", "true");
    await expect(volumeRange).toHaveCSS("width", "100px");
    const [inlinePlayerBox, inlineSoundBox, inlineVolumeBox] = await Promise.all([
      player.boundingBox(),
      soundButton.boundingBox(),
      volumeRange.boundingBox()
    ]);
    expect(inlinePlayerBox).not.toBeNull();
    expect(inlineSoundBox).not.toBeNull();
    expect(inlineVolumeBox).not.toBeNull();
    expect(inlineVolumeBox!.width).toBeGreaterThanOrEqual(96);
    expect(inlineVolumeBox!.width).toBeLessThanOrEqual(104);
    expect(inlineVolumeBox!.x).toBeGreaterThanOrEqual(inlineSoundBox!.x + inlineSoundBox!.width - 1);
    expect(inlineVolumeBox!.x + inlineVolumeBox!.width).toBeLessThanOrEqual(inlinePlayerBox!.x + inlinePlayerBox!.width + 1);
    await volumeRange.locator('input[aria-label="Volume"]').fill("0.5");
    await page.keyboard.press("Escape");
    await expect(volumeRange).toHaveAttribute("data-open", "false");
    await expect(soundButton).toBeFocused();
    await player.getByRole("button", { name: "Mute video" }).click();
    await expect(player.getByRole("button", { name: "Unmute video" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(volumeRange).toHaveAttribute("data-open", "false");
    await player.getByRole("button", { name: "Play video" }).first().click();
    await expect.poll(() => video.evaluate((element) => !(element as HTMLVideoElement).paused)).toBe(true);
    await expect.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(0.2);
    const raisedCaptions = player.getByTestId("research-video-captions");
    const lowerCaptions = player.locator(".research-video-player__captions--lower");
    await expect(raisedCaptions).toBeVisible();
    await wakeVideoControlsWithPointer(player);
    await expect(raisedCaptions).toHaveCSS("opacity", "1");
    await expect(lowerCaptions).toHaveCSS("opacity", "0");
    const raisedCaptionGeometry = await player.evaluate((playerElement) => {
      const rect = (selector: string) => {
        const element = playerElement.querySelector<HTMLElement>(selector);
        if (!element) throw new Error(`Missing ${selector}`);
        const box = element.getBoundingClientRect();
        return { bottom: box.bottom, top: box.top };
      };
      return {
        bottom: rect("[data-testid='research-video-bottom-controls']"),
        center: rect(".research-video-player__center-control"),
        raised: rect(".research-video-player__captions--raised")
      };
    });
    expect(
      raisedCaptionGeometry.raised.bottom <= raisedCaptionGeometry.center.top + 1 ||
        raisedCaptionGeometry.raised.top >= raisedCaptionGeometry.center.bottom - 1
    ).toBe(true);
    expect(
      raisedCaptionGeometry.raised.bottom <= raisedCaptionGeometry.bottom.top + 1 ||
        raisedCaptionGeometry.raised.top >= raisedCaptionGeometry.bottom.bottom - 1
    ).toBe(true);
    await player.getByRole("button", { name: "Open video settings" }).focus();
    await expect(player).toHaveAttribute("data-controls-visible", "true");
    await player.getByRole("button", { name: "Pause video" }).first().click();
    await expect.poll(() => video.evaluate((element) => (element as HTMLVideoElement).paused)).toBe(true);
    await page.mouse.move(0, 0);
    await expect(player).toHaveAttribute("data-controls-visible", "false");
    await expect(bottomControls).toHaveCSS("opacity", "0");
    await expect(centerControl).toHaveCSS("opacity", "0");
    await expect(lowerCaptions).toHaveCSS("opacity", "1");
    await expect(raisedCaptions).toHaveCSS("opacity", "0");
    const lowerCaptionGeometry = await player.evaluate((playerElement) => {
      const rect = (selector: string) => {
        const element = playerElement.querySelector<HTMLElement>(selector);
        if (!element) throw new Error(`Missing ${selector}`);
        const box = element.getBoundingClientRect();
        return { bottom: box.bottom, top: box.top };
      };
      return {
        center: rect(".research-video-player__center-control"),
        lower: rect(".research-video-player__captions--lower")
      };
    });
    expect(
      lowerCaptionGeometry.lower.bottom <= lowerCaptionGeometry.center.top + 1 ||
        lowerCaptionGeometry.lower.top >= lowerCaptionGeometry.center.bottom - 1
    ).toBe(true);
    await centerControl.focus();
    await page.keyboard.press("ArrowRight");

    const seek = player.locator('input[aria-label="Seek video"]');
    await seek.focus();
    await seek.fill("5");
    await expect.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime)).toBeCloseTo(5, 0);
    await expect(player.getByTestId("research-video-time")).toContainText("0:05");

    await wakeVideoControlsWithPointer(player);
    await player.getByRole("button", { name: "Disable captions" }).click();
    await expect(player).toHaveAttribute("data-caption-exiting", "true");
    await expect(player).toHaveAttribute("data-caption-exiting", "false");
    await expect(player).toHaveAttribute("data-caption-visible", "false");
    await expect(player.getByTestId("research-video-captions")).toHaveCSS("opacity", "0");
    const enableCaptionsButton = player.locator('button[aria-label="Enable captions"]');
    await expect(enableCaptionsButton).toHaveAttribute("aria-pressed", "false");
    await wakeVideoControlsWithPointer(player);
    await enableCaptionsButton.focus();
    await page.keyboard.press("Enter");
    await expect(player).toHaveAttribute("data-caption-visible", "true");
    await expect.poll(() => player.evaluate((playerElement) => {
      const lower = playerElement.querySelector<HTMLElement>(".research-video-player__captions--lower");
      const raised = playerElement.querySelector<HTMLElement>("[data-testid='research-video-captions']");
      if (!lower || !raised) return false;

      const controlsVisible = playerElement.getAttribute("data-controls-visible") === "true";
      const lowerOpacity = getComputedStyle(lower).opacity;
      const raisedOpacity = getComputedStyle(raised).opacity;
      return controlsVisible ? raisedOpacity === "1" && lowerOpacity === "0" : lowerOpacity === "1" && raisedOpacity === "0";
    })).toBe(true);
    await player.evaluate((element) => element.scrollIntoView({ behavior: "smooth", block: "start" }));
    await video.evaluate((element) => {
      const media = element as HTMLVideoElement;
      media.playbackRate = 1.75;
      media.dispatchEvent(new Event("ratechange"));
    });
    const expandButton = player.getByRole("button", { name: "Open video settings" });
    const settings = player.getByTestId("video-settings");
    const speedRow = settings.getByRole("button", { name: /^Playback speed:/ });

    await wakeVideoControlsWithPointer(player);
    await expandButton.click({ scroll: "none" });
    await expect(settings).toHaveAttribute("data-open", "true");
    await settings.evaluate(async (menu) => {
      await Promise.all(menu.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
    });
    await centerVideoForPointer(player);
    await expect(speedRow).toBeVisible();
    await expect(speedRow).toHaveAccessibleName("Playback speed: 1.75x");
    const [gearBox, speedRowBox] = await Promise.all([expandButton.boundingBox(), speedRow.boundingBox()]);
    expect(gearBox).not.toBeNull();
    expect(speedRowBox).not.toBeNull();
    await page.mouse.move(gearBox!.x + gearBox!.width / 2, gearBox!.y + gearBox!.height / 2);
    await page.mouse.move(speedRowBox!.x + speedRowBox!.width / 2, speedRowBox!.y + speedRowBox!.height / 2, { steps: 10 });
    expect(await speedRow.evaluate((row) => row.matches(":hover"))).toBe(true);
    await expect(settings).toHaveAttribute("data-open", "true");
    const rootSettingsBox = await settings.boundingBox();
    expect(rootSettingsBox).not.toBeNull();
    await expectSettingsActiveViewFit(player);
    await expectSettingsFocusGutter(speedRow);
    await speedRow.press("Enter");
    await expect(settings).toHaveAttribute("data-view", "speeds");
    await expect(settings.getByRole("button", { name: "Back to video settings" })).toBeVisible();
    const speedRange = settings.getByRole("slider", { name: "Playback speed" });
    await expect(speedRange).toHaveAttribute("min", "0");
    await expect(speedRange).toHaveAttribute("max", "5");
    await expect(speedRange).toHaveAttribute("step", "1");
    await expect(speedRange).toHaveValue("4");
    await expect(speedRange).toHaveAttribute("aria-valuetext", "1.75x");
    await expect(settings.locator(".research-video-player__speed-rate")).toHaveText("1.75x");
    await expect(speedRange).toBeFocused();
    const speedSettingsBox = await settings.boundingBox();
    expect(speedSettingsBox).not.toBeNull();
    expect(speedSettingsBox!.width).toBeCloseTo(rootSettingsBox!.width, 3);
    await expectSettingsActiveViewFit(player);
    await expectSettingsFocusGutter(speedRange);
    await speedRange.press("Home");
    await expect(speedRange).toHaveAttribute("aria-valuetext", "0.5x");
    await expect.poll(() => video.evaluate((element) => (element as HTMLVideoElement).playbackRate)).toBe(0.5);
    await speedRange.press("ArrowRight");
    await expect(speedRange).toHaveAttribute("aria-valuetext", "0.75x");
    await speedRange.press("End");
    await expect(speedRange).toHaveAttribute("aria-valuetext", "2x");
    await expect(settings).toHaveAttribute("data-open", "true");
    await expect(settings).toHaveAttribute("data-view", "speeds");
    await page.keyboard.press("Escape");
    await expect(settings).toHaveAttribute("data-view", "root");
    await expect(speedRow).toHaveAccessibleName("Playback speed: 2x");
    await expect(speedRow).toBeFocused();
    await expectSettingsActiveViewFit(player);
    await expectSettingsFocusGutter(speedRow);
    await page.keyboard.press("Escape");
    await expect(settings).toHaveAttribute("data-open", "false");

    await expandButton.focus();
    await page.keyboard.press("Enter");
    await expect(settings).toHaveAttribute("role", "group");
    await expect(settings).toHaveAttribute("aria-label", "Video settings");
    await expect(settings).toHaveCSS("opacity", "1");
    await expect(speedRow).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(expandButton).toBeFocused();
    await expect(settings).toHaveAttribute("data-open", "false");
    await page.keyboard.press("Space");
    await expect(speedRow).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(settings).toHaveAttribute("data-view", "speeds");
    const focusedSpeedRange = settings.getByRole("slider", { name: "Playback speed" });
    await expect(focusedSpeedRange).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(settings).toHaveAttribute("data-view", "root");
    await expect(speedRow).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(settings).toHaveAttribute("data-open", "false");
    await expect(expandButton).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(settings).toHaveAttribute("data-open", "true");
    await expect(settings).toHaveAttribute("data-view", "root");

    await player.scrollIntoViewIfNeeded();
    await player.hover();
    await expect(settings).toHaveCSS("opacity", "1");
    const expandFromSettings = settings.getByRole("button", { name: "Open enlarged player" });
    await expect(speedRow).toBeFocused();
    const pictureInPicture = settings.getByRole("button", { name: /picture in picture/i });
    if (await pictureInPicture.count()) {
      await page.keyboard.press("Tab");
      await expect(pictureInPicture).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(expandFromSettings).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(player.getByRole("button", { name: "Enter fullscreen" })).toBeFocused();
    await expect(settings).toHaveAttribute("data-open", "false");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(speedRow).toBeFocused();
    if (await pictureInPicture.count()) await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(expandFromSettings).toBeFocused();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { exact: true, name: "CytoCV supplementary workflow video" });
    const dialogRoot = page.getByTestId("research-media-dialog");
    const dialogPlayer = dialog.getByTestId("research-video-player");
    const dialogVideo = dialogPlayer.locator("video.research-video-player__media");
    await expect(dialog).toBeVisible();
    await expect(dialogRoot).toHaveAttribute("data-state", "open");
    await dialog.evaluate(async (frame) => {
      await Promise.all(frame.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
    });
    await expectCustomPlayerContained(dialogPlayer);
    await expect.poll(() => dialogVideo.evaluate((element) => (element as HTMLVideoElement).paused)).toBe(true);
    await expect.poll(() => dialogVideo.evaluate((element) => (element as HTMLVideoElement).currentTime)).toBeCloseTo(5, 0);

    const [dialogBox, playerBox, closeBox, dialogBarBox] = await Promise.all([
      dialog.boundingBox(),
      dialogPlayer.boundingBox(),
      dialog.getByRole("button", { name: /Close video for CytoCV/ }).boundingBox(),
      dialogPlayer.getByTestId("research-video-bottom-controls").boundingBox()
    ]);
    expect(dialogBox).not.toBeNull();
    expect(playerBox).not.toBeNull();
    expect(closeBox).not.toBeNull();
    expect(dialogBarBox).not.toBeNull();
    expect(dialogBox!.height).toBeLessThanOrEqual(900 * 0.84 + 1);
    expect(dialogBox!.x).toBeGreaterThanOrEqual(31);
    expect(1280 - (dialogBox!.x + dialogBox!.width)).toBeGreaterThanOrEqual(31);
    expect(playerBox!.x).toBeGreaterThanOrEqual(dialogBox!.x - 1);
    expect(playerBox!.x + playerBox!.width).toBeLessThanOrEqual(dialogBox!.x + dialogBox!.width + 1);
    expect(playerBox!.y).toBeGreaterThanOrEqual(closeBox!.y + closeBox!.height - 1);
    expect(playerBox!.y + playerBox!.height).toBeLessThanOrEqual(dialogBox!.y + dialogBox!.height + 1);
    expect(dialogBarBox!.width).toBeCloseTo(Math.max(352, playerBox!.width / 3), 0);
    expect(dialogBarBox!.x + dialogBarBox!.width / 2).toBeCloseTo(playerBox!.x + playerBox!.width / 2, 0);

    await dialogPlayer.scrollIntoViewIfNeeded();
    await dialogPlayer.hover();
    await dialogPlayer.getByRole("button", { name: "Open video settings" }).click();
    await expect(dialogPlayer.getByTestId("video-settings")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialogPlayer.getByTestId("video-settings")).toHaveAttribute("data-open", "false");
    await expect(dialog).toBeVisible();
    await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);

    const fullscreenSupported = await page.evaluate(() => document.fullscreenEnabled);
    if (fullscreenSupported) {
      await dialogPlayer.getByRole("button", { name: "Enter fullscreen" }).click();
      await expect.poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid"))).toBe(
        "research-video-player"
      );
      await dialogPlayer.hover();
      const fullscreenCaptions = dialogPlayer.getByTestId("research-video-captions");
      await expect(fullscreenCaptions).toBeVisible();
      await expect(fullscreenCaptions).toHaveCSS("opacity", "1");
      const [fullscreenPlayerBox, fullscreenBarBox, fullscreenCaptionBox] = await Promise.all([
        dialogPlayer.boundingBox(),
        dialogPlayer.getByTestId("research-video-bottom-controls").boundingBox(),
        fullscreenCaptions.boundingBox()
      ]);
      expect(fullscreenPlayerBox).not.toBeNull();
      expect(fullscreenBarBox).not.toBeNull();
      expect(fullscreenCaptionBox).not.toBeNull();
      expect(fullscreenBarBox!.width).toBeCloseTo(fullscreenPlayerBox!.width / 3, 0);
      expect(fullscreenBarBox!.x + fullscreenBarBox!.width / 2).toBeCloseTo(
        fullscreenPlayerBox!.x + fullscreenPlayerBox!.width / 2,
        0
      );
      expect(fullscreenBarBox!.y - (fullscreenCaptionBox!.y + fullscreenCaptionBox!.height)).toBeGreaterThanOrEqual(7);
      await page.keyboard.press("Escape");
      await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
      await expect(dialog).toBeVisible();
    }

    await dialog.getByRole("button", { name: /Close video for CytoCV/ }).click();
    await expect(dialog).toHaveCount(0);
    await expect(expandButton).toBeFocused();
    await expect.poll(() => video.evaluate((element) => (element as HTMLVideoElement).paused)).toBe(true);
    await expect.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime)).toBeCloseTo(5, 0);
  });

  test("keeps the custom CytoCV controls reachable without horizontal overflow on a narrow touch player", async ({ browser }) => {
    const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { height: 568, width: 320 }
    });

    try {
      const page = await context.newPage();
      await page.goto("/research");
      await settleLayout(page);
      const player = page.locator('article.research-project[id="cytocv-miller-lab"]').getByTestId("research-video-player");
      await expectCustomPlayerContained(player);
      await expect(player).toHaveAttribute("data-controls-visible", "false");
      const centerControl = player.locator("button.research-video-player__center-control");
      const bottomControls = player.getByTestId("research-video-bottom-controls");
      await expect(bottomControls).toHaveCSS("opacity", "0");
      await expect(centerControl).toHaveCSS("opacity", "0");
      await player.locator("video.research-video-player__media").tap({ position: { x: 12, y: 12 } });
      await expect(player).toHaveAttribute("data-controls-visible", "true");
      await expect(bottomControls).toHaveCSS("opacity", "1");
      await expect(centerControl).toHaveCSS("opacity", "1");

      const [playerBox, seekBox, bottomBarBox, centerBox, firstActionBox] = await Promise.all([
        player.boundingBox(),
        player.locator('input[aria-label="Seek video"]').boundingBox(),
        bottomControls.boundingBox(),
        centerControl.boundingBox(),
        player.getByRole("button", { name: "Play video" }).last().boundingBox()
      ]);
      expect(playerBox).not.toBeNull();
      expect(seekBox).not.toBeNull();
      expect(bottomBarBox).not.toBeNull();
      expect(centerBox).not.toBeNull();
      expect(firstActionBox).not.toBeNull();
      expect(playerBox!.height).toBeGreaterThanOrEqual(320);
      expect(centerBox!.x + centerBox!.width / 2).toBeCloseTo(playerBox!.x + playerBox!.width / 2, 0);
      expect(centerBox!.y + centerBox!.height / 2).toBeCloseTo(playerBox!.y + playerBox!.height / 2, 0);
      expect(centerBox!.y + centerBox!.height).toBeLessThanOrEqual(bottomBarBox!.y + 1);
      expect(seekBox!.height).toBeGreaterThanOrEqual(44);
      expect(seekBox!.y + seekBox!.height).toBeLessThanOrEqual(firstActionBox!.y + 1);
      await player.getByRole("button", { name: "Mute video" }).tap();
      const volumeRange = player.getByTestId("video-volume-range");
      await expect(volumeRange).toHaveAttribute("data-open", "true");
      await volumeRange.evaluate(async (range) => {
        await Promise.all(range.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
      });
      await expect(volumeRange).toHaveCSS("width", "100px");
      const soundBox = await volumeRange.boundingBox();
      expect(soundBox).not.toBeNull();
      expect(soundBox!.width).toBeGreaterThanOrEqual(96);
      expect(soundBox!.width).toBeLessThanOrEqual(104);
      expect(soundBox!.x).toBeGreaterThanOrEqual(playerBox!.x - 1);
      expect(soundBox!.x + soundBox!.width).toBeLessThanOrEqual(playerBox!.x + playerBox!.width + 1);
      const [expandedCenterBox, expandedBottomBarBox] = await Promise.all([
        centerControl.boundingBox(),
        bottomControls.boundingBox()
      ]);
      expect(expandedCenterBox).not.toBeNull();
      expect(expandedBottomBarBox).not.toBeNull();
      expect(expandedCenterBox!.y + expandedCenterBox!.height).toBeLessThanOrEqual(expandedBottomBarBox!.y + 1);
      await volumeRange.locator('input[aria-label="Volume"]').fill("0.5");
      await page.keyboard.press("Escape");
      await player.getByRole("button", { name: "Play video" }).first().click();
      const captions = player.getByTestId("research-video-captions");
      await expect(captions).toBeVisible();
      await player.getByRole("button", { name: "Pause video", exact: true }).first().click();
      await player.locator('input[aria-label="Seek video"]').fill("19");
      await expect(captions).toContainText("This red image shows the cell contour");
      const captionOverflow = await captions.evaluate((element) => element.scrollHeight - element.clientHeight);
      expect(captionOverflow).toBeLessThanOrEqual(1);
      const [captionBox, activeCenterBox, activeBottomBarBox, activePlayerBox] = await Promise.all([
        captions.boundingBox(),
        player.locator("button.research-video-player__center-control").boundingBox(),
        player.getByTestId("research-video-bottom-controls").boundingBox(),
        player.boundingBox()
      ]);
      expect(captionBox).not.toBeNull();
      expect(activeCenterBox).not.toBeNull();
      expect(activeBottomBarBox).not.toBeNull();
      expect(activePlayerBox).not.toBeNull();
      // At this narrow width, the long published cue moves to the unobstructed
      // top region; it must remain clear of both the permanent center control
      // and the transport below.
      expect(captionBox!.y).toBeGreaterThanOrEqual(activePlayerBox!.y + 4);
      expect(captionBox!.y + captionBox!.height).toBeLessThanOrEqual(activeCenterBox!.y + 1);
      expect(captionBox!.y + captionBox!.height).toBeLessThanOrEqual(activeBottomBarBox!.y + 1);
      await player.getByRole("button", { name: "Mute video" }).tap();
      await expect(volumeRange).toHaveAttribute("data-open", "true");
      await volumeRange.evaluate(async (range) => {
        await Promise.all(range.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
      });
      const [captionWithVolumeBox, volumeCenterBox, volumePlayerBox] = await Promise.all([
        captions.boundingBox(),
        player.locator("button.research-video-player__center-control").boundingBox(),
        player.boundingBox()
      ]);
      expect(captionWithVolumeBox).not.toBeNull();
      expect(volumeCenterBox).not.toBeNull();
      expect(volumePlayerBox).not.toBeNull();
      expect(captionWithVolumeBox!.y).toBeGreaterThanOrEqual(volumePlayerBox!.y + 4);
      expect(captionWithVolumeBox!.y + captionWithVolumeBox!.height).toBeLessThanOrEqual(volumeCenterBox!.y + 1);
      await page.keyboard.press("Escape");
      await player.locator("video.research-video-player__media").tap({ position: { x: 12, y: 12 } });
      await expect(player).toHaveAttribute("data-controls-visible", "false");
      await expect(bottomControls).toHaveCSS("opacity", "0");
      await expect(centerControl).toHaveCSS("opacity", "0");
      const lowerCaptions = player.locator(".research-video-player__captions--lower");
      const raisedCaptions = player.getByTestId("research-video-captions");
      await expect(lowerCaptions).toHaveCSS("opacity", "1");
      await expect(raisedCaptions).toHaveCSS("opacity", "0");
      const lowerCaptionGeometry = await player.evaluate((playerElement) => {
        const rect = (selector: string) => {
          const element = playerElement.querySelector<HTMLElement>(selector);
          if (!element) throw new Error(`Missing ${selector}`);
          const box = element.getBoundingClientRect();
          return { bottom: box.bottom, left: box.left, right: box.right, top: box.top };
        };
        const player = playerElement.getBoundingClientRect();
        const media = playerElement.querySelector("video") as HTMLVideoElement;
        const ratio = (media.videoWidth || 1710) / (media.videoHeight || 1108);
        const paintedHeight = Math.min(player.height, player.width / ratio);
        const paintedTop = player.top + (player.height - paintedHeight) / 2;
        return {
          lower: rect(".research-video-player__captions--lower"),
          paintedBottom: paintedTop + paintedHeight,
          player
        };
      });
      expect(lowerCaptionGeometry.lower.left).toBeGreaterThanOrEqual(lowerCaptionGeometry.player.left - 1);
      expect(lowerCaptionGeometry.lower.right).toBeLessThanOrEqual(lowerCaptionGeometry.player.right + 1);
      expect(lowerCaptionGeometry.lower.top).toBeGreaterThanOrEqual(lowerCaptionGeometry.player.top - 1);
      expect(lowerCaptionGeometry.lower.bottom).toBeLessThanOrEqual(lowerCaptionGeometry.player.bottom + 1);
      expect(lowerCaptionGeometry.lower.bottom).toBeLessThanOrEqual(lowerCaptionGeometry.paintedBottom + 1);
      expect(lowerCaptionGeometry.lower.bottom).toBeGreaterThanOrEqual(lowerCaptionGeometry.paintedBottom - 16);
      await player.locator("video.research-video-player__media").tap({ position: { x: 12, y: 12 } });
      await expect(player).toHaveAttribute("data-controls-visible", "true");
      await expect(bottomControls).toHaveCSS("opacity", "1");
      await expect(centerControl).toHaveCSS("opacity", "1");
      await expectNoHorizontalOverflow(page);
    } finally {
      await context.close();
    }
  });

  test("wraps the expanded inline volume controls before grouped actions collide at the 351–384px player boundary", async ({ browser }) => {
    const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { height: 568, width: 430 }
    });

    try {
      const page = await context.newPage();
      await page.goto("/research");
      await settleLayout(page);
      const player = page.locator('article.research-project[id="cytocv-miller-lab"]').getByTestId("research-video-player");
      await player.locator("video.research-video-player__media").tap({ position: { x: 12, y: 12 } });
      await player.getByRole("button", { name: "Mute video" }).tap();
      const volumeRange = player.getByTestId("video-volume-range");
      await expect(volumeRange).toHaveAttribute("data-open", "true");
      await volumeRange.evaluate(async (range) => {
        await Promise.all(range.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
      });
      await expect(volumeRange).toHaveCSS("width", "100px");
      const geometry = await player.evaluate((playerElement) => {
        const rect = (selector: string) => {
          const element = playerElement.querySelector<HTMLElement>(selector);
          if (!element) throw new Error(`Missing ${selector}`);
          const box = element.getBoundingClientRect();
          return { bottom: box.bottom, left: box.left, right: box.right, top: box.top, width: box.width };
        };

        return {
          actionsLeft: rect(".research-video-player__actions-left"),
          actionsRight: rect(".research-video-player__actions-right"),
          player: (() => {
            const box = playerElement.getBoundingClientRect();
            return { bottom: box.bottom, left: box.left, right: box.right, top: box.top, width: box.width };
          })()
        };
      });

      expect(geometry.player.width).toBeGreaterThanOrEqual(351);
      expect(geometry.player.width).toBeLessThanOrEqual(384);
      expect(geometry.actionsRight.top).toBeGreaterThanOrEqual(geometry.actionsLeft.top + 43);
      expect(geometry.actionsLeft.left).toBeGreaterThanOrEqual(geometry.player.left - 1);
      expect(geometry.actionsRight.right).toBeLessThanOrEqual(geometry.player.right + 1);
      await expectNoHorizontalOverflow(page);
    } finally {
      await context.close();
    }
  });

  test("keeps the CytoCV custom player and enlarged dialog contained in every palette at short desktop and mobile sizes", async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/research");

    for (const viewport of [
      { height: 600, width: 1280 },
      { height: 568, width: 320 }
    ]) {
      for (const theme of ["navy", "light", "dark"] as const) {
        await page.setViewportSize(viewport);
        await reloadWithStoredTheme(page, theme);
        await settleLayout(page);

        const project = page.locator('article.research-project[id="cytocv-miller-lab"]');
        const player = project.getByTestId("research-video-player");
        await player.scrollIntoViewIfNeeded();
        await expectCustomPlayerContained(player);
        await expect(player).toHaveAttribute("data-controls-visible", "false");
        const centerControl = player.locator("button.research-video-player__center-control");
        await expect(centerControl).toHaveCSS("opacity", "0");
        await wakeVideoControlsWithPointer(player);
        const bottomControls = player.getByTestId("research-video-bottom-controls");
        await expect(bottomControls).toHaveCSS("opacity", "1");
        await expect(centerControl).toHaveCSS("opacity", "1");
        await expect(bottomControls).toHaveCSS("transition-duration", "0s");
        await expect(centerControl).toHaveCSS("transition-duration", "0s");
        await expect(player.getByRole("button", { name: "Open video settings" })).toHaveCSS("color", /rgb\(/);
        const glassSurface = await player.evaluate((playerElement) => {
          const bar = playerElement.querySelector<HTMLElement>("[data-testid='research-video-bottom-controls']");
          const control = playerElement.querySelector<HTMLElement>(".research-video-player__center-control");
          const toolbarControl = bar?.querySelector<HTMLElement>(".research-video-player__control");
          const icon = control?.querySelector<SVGElement>("svg");
          const shell = playerElement.closest<HTMLElement>(".site-shell");
          if (!bar || !control || !toolbarControl || !icon || !shell) throw new Error("Missing a Research video glass surface.");

          const originalGlassEffects = shell.dataset.glassEffects;
          shell.dataset.glassEffects = "true";
          const controlBackground = getComputedStyle(control, "::before").backgroundColor;
          const toolbarBackground = getComputedStyle(toolbarControl, "::before").backgroundColor;
          shell.dataset.glassEffects = "false";
          const opaqueCenterBackground = getComputedStyle(control, "::before").backgroundColor;
          const opaqueToolbarBackground = getComputedStyle(toolbarControl, "::before").backgroundColor;
          if (originalGlassEffects === undefined) delete shell.dataset.glassEffects;
          else shell.dataset.glassEffects = originalGlassEffects;

          return {
            barBackdrop: getComputedStyle(bar).backdropFilter,
            barBackground: getComputedStyle(bar).backgroundColor,
            barBorder: getComputedStyle(bar).borderTopWidth,
            barRadius: getComputedStyle(bar).borderTopLeftRadius,
            barShadow: getComputedStyle(bar).boxShadow,
            barColor: getComputedStyle(bar).color,
            controlBackground,
            toolbarBackground,
            opaqueCenterBackground,
            opaqueToolbarBackground,
            controlColor: getComputedStyle(control).color,
            iconColor: getComputedStyle(icon).color
          };
        });
        expect(glassSurface.barBackdrop).toBe("none");
        expect(glassSurface.barBackground).toMatch(/transparent|rgba\(0,\s*0,\s*0,\s*0\)/);
        expect(glassSurface.barBorder).toBe("0px");
        expect(glassSurface.barRadius).toBe("0px");
        expect(glassSurface.barShadow).toBe("none");
        expect(glassSurface.controlBackground).toMatch(/rgba\([^)]*,\s*0\.\d+\)|\/\s*0\.\d+\)/);
        expect(glassSurface.toolbarBackground).toMatch(/rgba\([^)]*,\s*0\.\d+\)|\/\s*0\.\d+\)/);
        expect(glassSurface.opaqueCenterBackground).toBe("rgb(6, 21, 34)");
        expect(glassSurface.opaqueToolbarBackground).toBe("rgb(6, 21, 34)");
        expect(glassSurface.barColor).toMatch(/^rgb\(/);
        expect(glassSurface.controlColor).toMatch(/^rgb\(/);
        expect(glassSurface.iconColor).toMatch(/^rgb\(/);
        await player.getByRole("button", { name: "Open video settings" }).click();
        const settings = player.getByTestId("video-settings");
        const expandFromSettings = settings.getByRole("button", { name: "Open enlarged player" });
        await expect(settings).toHaveCSS("opacity", "1");
        await settings.getByRole("button", { name: /Playback speed:/ }).click();
        await expect(settings.locator('.research-video-player__settings-speeds[data-open="true"]')).toHaveCSS("transition-duration", "0s");
        await page.keyboard.press("Escape");
        await expect(settings).toHaveAttribute("data-view", "root");
        await settings.evaluate((menu) => menu.scrollTo({ top: menu.scrollHeight }));
        await expect(expandFromSettings).toBeVisible();
        await expandFromSettings.click();

        const dialog = page.getByRole("dialog", { exact: true, name: "CytoCV supplementary workflow video" });
        const dialogPlayer = dialog.getByTestId("research-video-player");
        const close = dialog.getByRole("button", { name: /Close video for CytoCV/ });
        await expect(dialog).toBeVisible();
        await dialog.evaluate(async (frame) => {
          await Promise.all(frame.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
        });
        await expectCustomPlayerContained(dialogPlayer);
        const [dialogBox, closeBox, playerBox, dialogBarBox] = await Promise.all([
          dialog.boundingBox(),
          close.boundingBox(),
          dialogPlayer.boundingBox(),
          dialogPlayer.getByTestId("research-video-bottom-controls").boundingBox()
        ]);
        expect(dialogBox).not.toBeNull();
        expect(closeBox).not.toBeNull();
        expect(dialogBarBox).not.toBeNull();
        expect(dialogBox!.height).toBeLessThanOrEqual(viewport.height * 0.84 + 1);
        expect(dialogBox!.x).toBeGreaterThanOrEqual((viewport.width >= 768 ? 32 : 16) - 1);
        expect(viewport.width - (dialogBox!.x + dialogBox!.width)).toBeGreaterThanOrEqual((viewport.width >= 768 ? 32 : 16) - 1);
        expect(closeBox!.width).toBeGreaterThanOrEqual(44);
        expect(closeBox!.height).toBeGreaterThanOrEqual(44);
        expect(playerBox!.y).toBeGreaterThanOrEqual(closeBox!.y + closeBox!.height - 1);
        expect(playerBox!.y + playerBox!.height).toBeLessThanOrEqual(dialogBox!.y + dialogBox!.height + 1);
        expect(dialogBarBox!.x + dialogBarBox!.width / 2).toBeCloseTo(playerBox!.x + playerBox!.width / 2, 0);
        if (playerBox!.width < 360) {
          expect(Math.abs(dialogBarBox!.width - (playerBox!.width - 32))).toBeLessThanOrEqual(3);
        }
        await close.click();
        await expect(dialog).toHaveCount(0);
        await expectNoHorizontalOverflow(page);
      }
    }
  });

  test("@mobile-video keeps popup captions and same-node fullscreen usable across phone widths and rotation", async ({ browser }) => {
    test.slow();
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { height: 844, width: 390 } });

    try {
      const page = await context.newPage();
      for (const viewport of [{ height: 956, width: 440 }]) {
        await page.setViewportSize(viewport);
        await page.goto("/research");
        await settleLayout(page);
        const inlinePlayer = page.locator('article.research-project[id="cytocv-miller-lab"]').getByTestId("research-video-player");
        await inlinePlayer.scrollIntoViewIfNeeded();
        await inlinePlayer.locator("video.research-video-player__media").tap({ position: { x: 12, y: 12 } });
        await expect(inlinePlayer).toHaveAttribute("data-controls-visible", "true");
        await inlinePlayer.getByRole("button", { name: "Open video settings" }).tap();
        const inlineSettings = inlinePlayer.getByTestId("video-settings");
        await expect(inlineSettings).toHaveAttribute("data-open", "true");
        await inlineSettings.getByRole("button", { name: "Open enlarged player" }).tap();

        const popup = page.getByRole("dialog", { exact: true, name: "CytoCV supplementary workflow video" });
        const popupPlayer = popup.getByTestId("research-video-player");
        const popupVideo = popupPlayer.locator("video.research-video-player__media");
        await expect(popup).toBeVisible();
        await expect(popupPlayer).toHaveAttribute("data-caption-adaptive", "true");
        await expect(popupPlayer).toHaveAttribute("data-caption-handoff", "true");
        await popupVideo.tap({ position: { x: 12, y: 12 } });
        await expect(popupPlayer).toHaveAttribute("data-controls-visible", "true");
        await popupVideo.evaluate((element) => {
          const media = element as HTMLVideoElement;
          media.currentTime = 19;
          media.dispatchEvent(new Event("timeupdate"));
          media.dispatchEvent(new Event("seeked"));
        });
        const captions = popupPlayer.getByTestId("research-video-captions");
        await expect(captions).toContainText("This red image shows the cell contour");
        await expect(captions).toHaveCSS("opacity", "1");
        await expect(captions).toHaveCSS("font-family", /Space Grotesk|sans-serif/);
        await expect(captions).toHaveCSS("font-weight", "400");
        const readCaptionGeometry = (layer: "raised" | "lower" = "raised") => popupPlayer.evaluate((playerElement, captionLayer) => {
          const player = playerElement.getBoundingClientRect();
          const media = playerElement.querySelector("video") as HTMLVideoElement;
          const captions = playerElement.querySelector<HTMLElement>(
            captionLayer === "raised" ? "[data-testid='research-video-captions']" : ".research-video-player__captions--lower"
          )!;
          const bar = playerElement.querySelector<HTMLElement>("[data-testid='research-video-bottom-controls']")!;
          const center = playerElement.querySelector<HTMLElement>(".research-video-player__center-control")!;
          const settings = playerElement.querySelector<HTMLElement>("[data-testid='video-settings']")!;
          const caption = captions.getBoundingClientRect();
          const ratio = (media.videoWidth || 1710) / (media.videoHeight || 1108);
          const paintedWidth = Math.min(player.width, player.height * ratio);
          const paintedHeight = Math.min(player.height, player.width / ratio);
          const paintedLeft = player.left + (player.width - paintedWidth) / 2;
          const paintedRight = paintedLeft + paintedWidth;
          const paintedTop = player.top + (player.height - paintedHeight) / 2;
          const paintedBottom = paintedTop + paintedHeight;
          const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
          return {
            bar: bar.getBoundingClientRect(),
            caption,
            center: center.getBoundingClientRect(),
            clipped: captions.scrollHeight - captions.clientHeight,
            player,
            paintedLeft,
            paintedRight,
            paintedBottom,
            paintedTop,
            raisedPosition: playerElement.getAttribute("data-caption-raised-position"),
            barOverlap: overlaps(caption, bar.getBoundingClientRect()),
            centerOverlap: overlaps(caption, center.getBoundingClientRect()),
            centerVisible: getComputedStyle(center).visibility !== "hidden",
            settingsOverlap: settings.getAttribute("data-open") === "true" && overlaps(caption, settings.getBoundingClientRect())
          };
        }, layer);
        const expectRaisedCaptionWithinPlayerAndNearPicture = (geometry: Awaited<ReturnType<typeof readCaptionGeometry>>) => {
          expect(geometry.caption.left).toBeGreaterThanOrEqual(geometry.paintedLeft - 1);
          expect(geometry.caption.right).toBeLessThanOrEqual(geometry.paintedRight + 1);
          expect(geometry.caption.top).toBeGreaterThanOrEqual(geometry.player.top - 1);
          expect(geometry.caption.bottom).toBeLessThanOrEqual(geometry.player.bottom + 1);

          const isInsidePaintedPicture =
            geometry.caption.top >= geometry.paintedTop - 1 && geometry.caption.bottom <= geometry.paintedBottom + 1;
          if (!isInsidePaintedPicture) {
            expect(geometry.raisedPosition).toBe("upper");
          }
        };
        const shownCaptionGeometry = await readCaptionGeometry();
        expect(shownCaptionGeometry.clipped).toBeLessThanOrEqual(1);
        expectRaisedCaptionWithinPlayerAndNearPicture(shownCaptionGeometry);
        expect(
          !shownCaptionGeometry.barOverlap && !shownCaptionGeometry.centerOverlap && !shownCaptionGeometry.settingsOverlap
        ).toBe(true);
        await popupVideo.tap({ position: { x: 12, y: 12 } });
        await expect(popupPlayer).toHaveAttribute("data-controls-visible", "false");
        await expect(popupPlayer.locator(".research-video-player__captions--lower")).toHaveCSS("opacity", "1");
        await expect(captions).toHaveCSS("opacity", "0");
        await popupVideo.tap({ position: { x: 12, y: 12 } });
        await expect(popupPlayer).toHaveAttribute("data-controls-visible", "true");
        await expect(captions).toHaveCSS("opacity", "1");
        await popupPlayer.getByRole("button", { name: "Open video settings" }).tap();
        await expect(popupPlayer.getByTestId("video-settings")).toHaveAttribute("data-open", "true");
        for (const width of [320, 390, 420, 421, 440]) {
          await page.setViewportSize({ height: 956, width });
          await expect(popup).toBeVisible();
          await expect(captions).toContainText("This red image shows the cell contour");
          if ((await popupPlayer.getByTestId("video-settings").getAttribute("data-open")) !== "true") {
            await popupPlayer.getByRole("button", { name: "Open video settings" }).tap();
          }
          await expect.poll(() => popupPlayer.evaluate((element) => Number.parseFloat(element.style.getPropertyValue("--research-video-caption-inline-end")))).toBeGreaterThan(12);
          const geometry = await readCaptionGeometry();
          expect(geometry.clipped).toBeLessThanOrEqual(1);
          expectRaisedCaptionWithinPlayerAndNearPicture(geometry);
          expect(!geometry.barOverlap && !geometry.settingsOverlap && (!geometry.centerVisible || !geometry.centerOverlap), JSON.stringify(geometry)).toBe(true);
          const layerFonts = await popupPlayer.evaluate((playerElement) => {
            const [raised, lower] = Array.from(playerElement.querySelectorAll<HTMLElement>(".research-video-player__captions"));
            return [getComputedStyle(raised).font, getComputedStyle(lower).font];
          });
          expect(layerFonts[0]).toBe(layerFonts[1]);
          await popupVideo.tap({ position: { x: 12, y: 12 } });
          await expect(popupPlayer.locator(".research-video-player__captions--lower")).toHaveCSS("opacity", "1");
          const hiddenCaptionGeometry = await readCaptionGeometry("lower");
          expect(hiddenCaptionGeometry.caption.left).toBeGreaterThanOrEqual(hiddenCaptionGeometry.paintedLeft - 1);
          expect(hiddenCaptionGeometry.caption.right).toBeLessThanOrEqual(hiddenCaptionGeometry.paintedRight + 1);
          expect(hiddenCaptionGeometry.caption.bottom).toBeLessThanOrEqual(hiddenCaptionGeometry.paintedBottom + 1);
          expect(hiddenCaptionGeometry.caption.bottom).toBeGreaterThanOrEqual(hiddenCaptionGeometry.paintedBottom - 16);
          await popupVideo.tap({ position: { x: 12, y: 12 } });
          await expect(captions).toHaveCSS("opacity", "1");
          await expectNoHorizontalOverflow(page);
        }
        await popupPlayer.getByRole("button", { name: "Mute video" }).tap();
        await expect(popupPlayer.getByTestId("video-volume-range")).toHaveAttribute("data-open", "true");
        await page.keyboard.press("Escape");
        await popupPlayer.getByRole("button", { name: "Open video settings" }).tap();
        await expect(popupPlayer.getByTestId("video-settings")).toHaveAttribute("data-open", "true");
        await expect(captions).toBeVisible();
        await page.keyboard.press("Escape");
        await expectCustomPlayerContained(popupPlayer);

        await page.setViewportSize({ height: 956, width: 320 });
        await popupVideo.evaluate((element) => {
          const media = element as HTMLVideoElement;
          media.currentTime = 19;
          media.dispatchEvent(new Event("timeupdate"));
          media.dispatchEvent(new Event("seeked"));
        });
        await expect(captions).toContainText("This red image shows the cell contour, which was obtained from the DIC image, and the outline");
        await popupVideo.tap({ position: { x: 12, y: 12 } });
        await expect(popupPlayer).toHaveAttribute("data-controls-visible", "false");
        const popupCenterControl = popupPlayer.locator(".research-video-player__center-control");
        await expect(popupCenterControl).toHaveCSS("visibility", "visible");
        await popup.getByRole("button", { name: /Close video for CytoCV/ }).focus();
        const webkitMobile = browser.browserType().name() === "webkit";
        if (webkitMobile) {
          await popupCenterControl.focus();
          await page.keyboard.press("ArrowRight");
        } else {
          await page.keyboard.press("Tab");
        }
        await expect
          .poll(() =>
            popupPlayer.evaluate((playerElement) => {
              const focused = document.activeElement;
              if (!(focused instanceof HTMLElement) || !playerElement.contains(focused)) return false;
              if (focused === playerElement) return true;

              const isTransport = focused.matches(
                ".research-video-player__center-control, .research-video-player__seek, .research-video-player__actions-left button"
              );
              const style = getComputedStyle(focused);
              return isTransport && style.visibility !== "hidden" && style.display !== "none";
            })
          )
          .toBe(true);
        await expect(popupPlayer).toHaveAttribute("data-controls-visible", "true");
        const seek = popupPlayer.getByRole("slider", { name: "Seek video" });
        if (webkitMobile) {
          await seek.focus();
        } else {
          await page.keyboard.press("Tab");
        }
        await expect
          .poll(() =>
            popupPlayer.evaluate((playerElement) => {
              const focused = document.activeElement;
              if (!(focused instanceof HTMLElement) || !playerElement.contains(focused)) return false;
              const isTransport = focused.matches(
                ".research-video-player__center-control, .research-video-player__seek, .research-video-player__actions-left button"
              );
              const style = getComputedStyle(focused);
              return isTransport && style.visibility !== "hidden" && style.display !== "none";
            })
          )
          .toBe(true);
        await page.setViewportSize(viewport);
        await expectNoHorizontalOverflow(page);

        await popupPlayer.evaluate((element) => {
          const player = element as HTMLElement;
          const video = player.querySelector("video") as HTMLVideoElement;
          (window as Window & { __researchVideoNode?: HTMLVideoElement }).__researchVideoNode = video;
          Object.defineProperty(player, "requestFullscreen", {
            configurable: true,
            value: () => Promise.reject(new DOMException("blocked", "NotAllowedError"))
          });
        });
        await popupVideo.evaluate(async (element) => {
          await (element as HTMLVideoElement).play();
        });
        await expect.poll(() => popupVideo.evaluate((element) => (element as HTMLVideoElement).paused)).toBe(false);
        const entryPlaybackTime = await popupVideo.evaluate((element) => (element as HTMLVideoElement).currentTime);
        await popupPlayer.getByRole("button", { name: "Enter fullscreen" }).tap();
        const fullscreen = page.getByRole("dialog", { exact: true, name: "CytoCV supplementary workflow video enlarged fullscreen" });
        await expect(fullscreen).toBeVisible();
        const waitForFullscreenCaptionGeometry = async () => {
          await expect(fullscreen).toHaveAttribute("data-state", "open");
          await expect
            .poll(() =>
              popupPlayer.evaluate(async (playerElement) => {
                const snapshot = () => {
                  const caption = playerElement.querySelector<HTMLElement>("[data-testid='research-video-captions']")!;
                  const player = playerElement.getBoundingClientRect();
                  const captionBox = caption.getBoundingClientRect();
                  return [player.width, player.height, captionBox.left, captionBox.top, captionBox.right, captionBox.bottom];
                };
                const before = snapshot();
                await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
                const after = snapshot();
                return before.every((value, index) => Math.abs(value - after[index]!) <= 0.5);
              })
            )
            .toBe(true);
        };
        await expect(popupPlayer).toHaveAttribute("data-fullscreen-fallback", "true");
        const [portraitFullscreenBox, portraitFullscreenPlayerBox] = await Promise.all([fullscreen.boundingBox(), popupPlayer.boundingBox()]);
        expect(portraitFullscreenBox).not.toBeNull();
        expect(portraitFullscreenPlayerBox).not.toBeNull();
        expect(portraitFullscreenBox!.width).toBeGreaterThanOrEqual(viewport.width - 1);
        expect(portraitFullscreenBox!.height).toBeGreaterThanOrEqual(viewport.height - 1);
        expect(portraitFullscreenPlayerBox!.width).toBeGreaterThanOrEqual(portraitFullscreenBox!.width - 32);
        expect(portraitFullscreenPlayerBox!.height).toBeGreaterThanOrEqual(portraitFullscreenBox!.height - 32);
        await expect.poll(() => popupPlayer.evaluate((element) => {
          const video = element.querySelector("video");
          return video === (window as Window & { __researchVideoNode?: HTMLVideoElement }).__researchVideoNode;
        })).toBe(true);
        await expect.poll(() => popupVideo.evaluate((element) => (element as HTMLVideoElement).paused)).toBe(false);
        await expect.poll(() => popupVideo.evaluate((element) => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(entryPlaybackTime + 0.1);
        await popupVideo.evaluate((element) => {
          const media = element as HTMLVideoElement;
          media.pause();
          media.currentTime = 19;
          media.dispatchEvent(new Event("timeupdate"));
          media.dispatchEvent(new Event("seeked"));
        });
        await expect.poll(() => popupVideo.evaluate((element) => (element as HTMLVideoElement).paused)).toBe(true);
        await expect(captions).toContainText("This red image shows the cell contour");
        await expect.poll(() => popupVideo.evaluate((element) => (element as HTMLVideoElement).currentTime)).toBeCloseTo(19, 0);
        for (const fallbackViewport of [
          { height: 956, width: 320 },
          { height: 956, width: 390 },
          { height: 956, width: 420 },
          { height: 956, width: 421 },
          { height: 956, width: 440 },
          { height: 390, width: 844 }
        ]) {
          await page.setViewportSize(fallbackViewport);
          await expect(fullscreen).toBeVisible();
          await waitForFullscreenCaptionGeometry();
          await expect(captions).toContainText("This red image shows the cell contour");
          const geometry = await readCaptionGeometry();
          expect(geometry.clipped).toBeLessThanOrEqual(1);
          expectRaisedCaptionWithinPlayerAndNearPicture(geometry);
          expect(geometry.barOverlap, JSON.stringify(geometry)).toBe(false);
          expect(geometry.settingsOverlap, JSON.stringify(geometry)).toBe(false);
          if (geometry.centerVisible) expect(geometry.centerOverlap, JSON.stringify(geometry)).toBe(false);
          await expectNoHorizontalOverflow(page);
        }
        const [fullscreenBox, fullscreenPlayerBox] = await Promise.all([fullscreen.boundingBox(), popupPlayer.boundingBox()]);
        expect(fullscreenBox).not.toBeNull();
        expect(fullscreenPlayerBox).not.toBeNull();
        expect(fullscreenPlayerBox!.width).toBeGreaterThanOrEqual(fullscreenBox!.width - 32);
        expect(fullscreenPlayerBox!.height).toBeGreaterThanOrEqual(fullscreenBox!.height - 32);
        await popupVideo.evaluate(async (element) => {
          await (element as HTMLVideoElement).play();
        });
        await expect.poll(() => popupVideo.evaluate((element) => (element as HTMLVideoElement).paused)).toBe(false);
        const exitPlaybackTime = await popupVideo.evaluate((element) => (element as HTMLVideoElement).currentTime);
        if ((await popupPlayer.getAttribute("data-controls-visible")) !== "false") {
          await popupVideo.tap({ position: { x: 12, y: 12 } });
        }
        await expect(popupPlayer).toHaveAttribute("data-controls-visible", "false");
        await expect(popupPlayer.getByTestId("research-video-bottom-controls")).toHaveAttribute("inert", "");
        const fullscreenExit = fullscreen.getByRole("button", { name: "Exit fullscreen" });
        await fullscreenExit.click();
        await expect(fullscreen).not.toBeVisible();
        await expect(popup).toBeVisible();
        await expect(popupPlayer).toHaveAttribute("data-fullscreen-fallback", "false");
        await expect(popupPlayer.getByRole("button", { name: "Enter fullscreen" })).toBeFocused();
        await expect(popupPlayer).toHaveAttribute("data-controls-visible", "true");
        await expect(popupPlayer.getByTestId("research-video-bottom-controls")).not.toHaveAttribute("inert");
        await expect.poll(() => popupVideo.evaluate((element) => (element as HTMLVideoElement).paused)).toBe(false);
        await expect.poll(() => popupVideo.evaluate((element) => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(exitPlaybackTime + 0.1);
        await popupVideo.evaluate((element) => (element as HTMLVideoElement).pause());
        await popup.getByRole("button", { name: /Close video for CytoCV/ }).tap();
        await page.setViewportSize(viewport);
        await expectNoHorizontalOverflow(page);
      }
    } finally {
      await context.close();
    }
  });

});
