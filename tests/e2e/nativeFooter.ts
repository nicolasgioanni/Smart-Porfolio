import { expect, type Page } from "@playwright/test";

/** Open the fallback using the same keyboard interaction as a visitor. */
export async function openNativeFooter(page: Page) {
  const details = page.getByRole("contentinfo").locator("details.blob-footer__native");
  const summary = details.locator("summary");
  await expect(summary).toHaveAccessibleName("Details");
  await expect(details).not.toHaveAttribute("open", "");
  await summary.focus();
  await summary.press("Enter");
  await expect(details).toHaveAttribute("open", "");
}
