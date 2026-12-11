import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SiteShell } from "@/components/layout/SiteShell";

vi.mock("@/components/layout/SiteHeader", () => ({ SiteHeader: () => <header>Header</header> }));
vi.mock("@/components/layout/SiteFooter", () => ({ SiteFooter: () => <footer>Footer</footer> }));

describe("SiteShell", () => {
  it("keeps unrelated route markup free of feature fallback composition", () => {
    const markup = renderToStaticMarkup(
      <SiteShell content={{ siteSettings: { enableGlassEffects: true } } as never} initialTheme="navy">
        <section>Privacy route body</section>
      </SiteShell>
    );

    const page = new DOMParser().parseFromString(markup, "text/html");
    const link = page.querySelector("a");
    const main = page.querySelector("main");
    expect(link?.textContent).toBe("Skip to content");
    expect(link?.hash).toBe(`#${main?.id}`);
    expect(main?.tabIndex).toBe(-1);
    expect(main?.querySelector("section")?.textContent).toBe("Privacy route body");
    expect(markup).not.toContain("noscript");
  });
});
