import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { InteractiveBlobFooter } from "@/components/layout/InteractiveBlobFooter";
import { siteRoutePaths } from "@/lib/routing/siteRoutes";

const navigationMock = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigationMock.pathname
}));

type ObserverRecord = {
  callback: IntersectionObserverCallback;
  disconnect: Mock<IntersectionObserver["disconnect"]>;
  observe: Mock<IntersectionObserver["observe"]>;
  options?: IntersectionObserverInit;
  targets: Set<Element>;
};

const observerRecords: ObserverRecord[] = [];

class MockIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null;
  readonly rootMargin: string;
  readonly thresholds: readonly number[];
  callback: IntersectionObserverCallback;
  disconnect: Mock<IntersectionObserver["disconnect"]> = vi.fn();
  observe: Mock<IntersectionObserver["observe"]>;
  takeRecords: Mock<IntersectionObserver["takeRecords"]> = vi.fn((): IntersectionObserverEntry[] => []);
  unobserve: Mock<IntersectionObserver["unobserve"]>;

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    const targets = new Set<Element>();

    this.callback = callback;
    this.root = options?.root ?? null;
    this.rootMargin = options?.rootMargin ?? "0px";
    this.thresholds = Array.isArray(options?.threshold) ? options.threshold : [options?.threshold ?? 0];
    this.observe = vi.fn((target: Element) => {
      targets.add(target);
    });
    this.unobserve = vi.fn((target: Element) => {
      targets.delete(target);
    });

    observerRecords.push({
      callback,
      disconnect: this.disconnect,
      observe: this.observe,
      options,
      targets
    });
  }
}

const footerProps = {
  closingStatement:
    "Original portfolio content and media are protected. Site source code is licensed under the MIT License. Third-party names, marks, and materials remain the property of their respective owners.",
  compactCopyright: "© 2026 Nicolas Gioanni. All rights reserved except where otherwise stated.",
  identityDescription: "Software Engineer",
  noticeLinks: [
    { href: "/terms", label: "Site Terms & Accuracy" },
    { href: "/privacy", label: "Privacy Notice" },
    { href: "/security", label: "Security & Responsible Disclosure" }
  ],
  owner: "Nicolas Gioanni",
  resourceLinks: [
    { href: "https://github.com/nicolasgioanni", label: "GitHub" },
    { href: "https://www.linkedin.com/in/nicolas-gioanni", label: "LinkedIn" },
    { href: "https://github.com/nicolasgioanni/Portfolio-New", label: "Source Code" },
    { href: "https://github.com/nicolasgioanni/Portfolio-New/blob/main/LICENSE", label: "MIT License" },
    { href: "mailto:ngioanni@uw.edu", label: "ngioanni@uw.edu" },
    { href: "/contact", label: "Contact Form" }
  ]
};

function setScrollY(scrollY: number) {
  Object.defineProperty(window, "scrollY", { configurable: true, value: scrollY });
}

function setDocumentMetrics({ clientHeight, scrollHeight }: { clientHeight: number; scrollHeight: number }) {
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: clientHeight });
  Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, value: scrollHeight });
}

function findObserver(selector: string): ObserverRecord {
  const record = [...observerRecords]
    .reverse()
    .find(({ targets }) => [...targets].some((target) => target.matches(selector)));

  if (!record) throw new Error(`Missing IntersectionObserver for ${selector}.`);
  return record;
}

function makeRect({ bottom, height, top }: { bottom: number; height: number; top: number }): DOMRectReadOnly {
  return {
    bottom,
    height,
    left: 0,
    right: 1_000,
    top,
    width: 1_000,
    x: 0,
    y: top,
    toJSON: () => ({})
  };
}

function setRunwayRect({ bottom, top }: { bottom: number; top: number }) {
  const sentinel = document.querySelector<HTMLElement>(".blob-footer__runway-sentinel");
  if (!sentinel) throw new Error("Missing runway sentinel.");

  const height = Math.max(bottom - top, 1);
  sentinel.getBoundingClientRect = vi.fn(() => makeRect({ bottom, height, top }));
}

function reportIntersection(
  selector: string,
  {
    bottom = 630,
    isIntersecting = true,
    ratio,
    top = 570
  }: { bottom?: number; isIntersecting?: boolean; ratio: number; top?: number }
) {
  if (selector === ".blob-footer__runway-sentinel") {
    setRunwayRect({ bottom, top });
  }

  const record = [...observerRecords]
    .reverse()
    .find(({ targets }) => [...targets].some((target) => target.matches(selector)));

  if (!record && selector === ".blob-footer__runway-sentinel") return;
  if (!record) throw new Error(`Missing IntersectionObserver for ${selector}.`);

  const target = [...record.targets].find((candidate) => candidate.matches(selector));
  if (!target) throw new Error(`Missing observed target for ${selector}.`);

  const height = Math.max(bottom - top, 1);
  const intersectionHeight = isIntersecting ? height * ratio : 0;

  act(() => {
    record.callback(
      [
        {
          boundingClientRect: makeRect({ bottom, height, top }),
          intersectionRatio: ratio,
          intersectionRect: makeRect({
            bottom: Math.min(bottom, window.innerHeight),
            height: intersectionHeight,
            top: Math.max(top, 0)
          }),
          isIntersecting,
          rootBounds: makeRect({ bottom: window.innerHeight, height: window.innerHeight, top: 0 }),
          target,
          time: 0
        }
      ],
      {} as IntersectionObserver
    );
  });
}

function scrollTo(scrollY: number) {
  const deltaY = scrollY - window.scrollY;
  if (deltaY > 0) fireEvent.wheel(window, { deltaY });
  setScrollY(scrollY);
  fireEvent.scroll(window);
}

function renderFooter() {
  const view = render(<InteractiveBlobFooter {...footerProps} />);
  setRunwayRect({ bottom: 696, top: 648 });
  reportIntersection(".blob-footer__island", { ratio: 1 });
  return view;
}

function enterRunwayDownward() {
  setRunwayRect({ bottom: 588, top: 540 });
  scrollTo(window.scrollY + 40);
  reportIntersection(".blob-footer__runway-sentinel", { bottom: 588, ratio: 1, top: 540 });
}

function retreatRunwayUpward() {
  setRunwayRect({ bottom: 658, top: 610 });
  scrollTo(window.scrollY - 40);
  reportIntersection(".blob-footer__runway-sentinel", {
    bottom: 658,
    isIntersecting: false,
    ratio: 0,
    top: 610
  });
}

function expectFooterState(container: HTMLElement, state: "compact" | "expanded") {
  const footer = container.querySelector(".blob-footer");
  const oppositeState = state === "compact" ? "expanded" : "compact";

  expect(footer).toHaveAttribute("data-footer-state", state);
  expect(footer).toHaveClass(`blob-footer--${state}`);
  expect(footer).not.toHaveClass(`blob-footer--${oppositeState}`);
}

describe("InteractiveBlobFooter", () => {
  beforeEach(() => {
    navigationMock.pathname = "/";
    observerRecords.length = 0;
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
    setDocumentMetrics({ clientHeight: 600, scrollHeight: 4_000 });
    setScrollY(400);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("server-renders accessible native navigation before enhancement", () => {
    const serverMarkup = renderToString(<InteractiveBlobFooter {...footerProps} />);
    expect(serverMarkup).toContain('data-footer-state="compact"');
    expect(serverMarkup).toContain('<details class="blob-footer__native"');
    expect(serverMarkup).toContain('inert=""');
    expect(serverMarkup).toContain('class="blob-footer__runway"');
    expect(serverMarkup).toContain('class="blob-footer__runway-sentinel"');
    expect(serverMarkup).toContain('aria-label="Notices"');
    expect(serverMarkup).toContain('aria-label="Resources"');

    const { container } = renderFooter();
    const toggle = screen.getByRole("button", { name: "Details" });
    const details = container.querySelector<HTMLElement>(".blob-footer__details");

    expectFooterState(container, "compact");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", details?.id);
    expect(details).toHaveAttribute("aria-hidden", "true");
    expect(details).toHaveAttribute("inert");
    expect(screen.getByText(footerProps.compactCopyright)).toBeInTheDocument();
    expect(container.querySelector(".glass-icon-link")).not.toBeInTheDocument();
  });

  it("enhances server-rendered navigation without hydration warnings", async () => {
    const staticContainer = document.createElement("div");
    staticContainer.innerHTML = renderToString(<InteractiveBlobFooter {...footerProps} />);
    document.body.append(staticContainer);

    const staticDetails = staticContainer.querySelector<HTMLElement>(".blob-footer__details");
    expect(staticDetails).toHaveAttribute("aria-hidden", "true");
    expect(staticDetails).toHaveAttribute("inert");

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let root: ReturnType<typeof hydrateRoot> | undefined;

    try {
      await act(async () => {
        root = hydrateRoot(staticContainer, <InteractiveBlobFooter {...footerProps} />);
      });

      const details = staticContainer.querySelector<HTMLElement>(".blob-footer__details");
      const toggle = staticContainer.querySelector<HTMLButtonElement>(".blob-footer__toggle");
      if (!details || !toggle) throw new Error("The hydrated footer controls are missing.");

      expect(details).toHaveAttribute("aria-hidden", "true");
      expect(details).toHaveAttribute("inert");

      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      expect(details).toHaveAttribute("aria-hidden", "false");
      expect(details).not.toHaveAttribute("inert");

      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(details).toHaveAttribute("aria-hidden", "true");
      expect(details).toHaveAttribute("inert");
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      await act(async () => root?.unmount());
      staticContainer.remove();
    }
  });

  it("keeps a focused fallback link available through hydration", async () => {
    const staticContainer = document.createElement("div");
    staticContainer.innerHTML = renderToString(<InteractiveBlobFooter {...footerProps} />);
    document.body.append(staticContainer);
    const nativeDetails = staticContainer.querySelector<HTMLDetailsElement>(".blob-footer__native")!;
    nativeDetails.open = true;
    const link = nativeDetails.querySelector<HTMLAnchorElement>('a[href="/privacy"]');
    link?.focus();
    let root: ReturnType<typeof hydrateRoot> | undefined;

    try {
      await act(async () => {
        root = hydrateRoot(staticContainer, <InteractiveBlobFooter {...footerProps} />);
      });
      expect(link).toHaveFocus();
      expect(nativeDetails).toHaveAttribute("open");
      expect(staticContainer.querySelector(".blob-footer__native")).toBe(nativeDetails);
    } finally {
      await act(async () => root?.unmount());
      staticContainer.remove();
    }
  });

  it("keeps the explicit Details fallback working without IntersectionObserver", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const { container } = render(<InteractiveBlobFooter {...footerProps} />);
    const details = container.querySelector<HTMLElement>(".blob-footer__details");

    expect(observerRecords).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expectFooterState(container, "expanded");
    expect(screen.getByRole("button", { name: "Collapse" })).toHaveAttribute("aria-expanded", "true");
    expect(details).toHaveAttribute("aria-hidden", "false");
    expect(details).not.toHaveAttribute("inert");

    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    expectFooterState(container, "compact");
    expect(screen.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "false");
    expect(details).toHaveAttribute("aria-hidden", "true");
    expect(details).toHaveAttribute("inert");
  });

  it("keeps one hover-enabled disclosure control synchronized through a manual round trip", () => {
    const { container } = renderFooter();
    const details = container.querySelector<HTMLElement>(".blob-footer__details");
    const toggle = screen.getByRole("button", { name: "Details" });

    expect(toggle).toHaveClass("blob-footer__toggle", "hover-base-1", "hover-base-1--compact");
    expect(toggle).toHaveAttribute("aria-controls", details?.id);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(details).toHaveAttribute("aria-hidden", "true");
    expect(details).toHaveAttribute("inert");

    fireEvent.click(toggle);

    expect(screen.getByRole("button", { name: "Collapse" })).toBe(toggle);
    expect(toggle).toHaveClass("blob-footer__toggle", "hover-base-1", "hover-base-1--compact");
    expect(toggle).toHaveAttribute("aria-controls", details?.id);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(details).toHaveAttribute("aria-hidden", "false");
    expect(details).not.toHaveAttribute("inert");
    expectFooterState(container, "expanded");

    fireEvent.click(toggle);

    expect(screen.getByRole("button", { name: "Details" })).toBe(toggle);
    expect(toggle).toHaveClass("blob-footer__toggle", "hover-base-1", "hover-base-1--compact");
    expect(toggle).toHaveAttribute("aria-controls", details?.id);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(details).toHaveAttribute("aria-hidden", "true");
    expect(details).toHaveAttribute("inert");
    expectFooterState(container, "compact");
  });

  it("keeps the disclosure accessibility state synchronized through automatic expansion and collapse", () => {
    const { container } = renderFooter();
    const details = container.querySelector<HTMLElement>(".blob-footer__details");
    const toggle = screen.getByRole("button", { name: "Details" });
    toggle.focus();

    enterRunwayDownward();

    expect(screen.getByRole("button", { name: "Collapse" })).toBe(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(toggle);
    expect(details).toHaveAttribute("aria-hidden", "false");
    expect(details).not.toHaveAttribute("inert");
    expectFooterState(container, "expanded");

    retreatRunwayUpward();

    expect(screen.getByRole("button", { name: "Details" })).toBe(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(toggle);
    expect(details).toHaveAttribute("aria-hidden", "true");
    expect(details).toHaveAttribute("inert");
    expectFooterState(container, "compact");
  });

  it("renders the complete labelled footer content and preserves link order when expanded", () => {
    renderFooter();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));

    const notices = screen.getByRole("navigation", { name: "Notices" });
    const resources = screen.getByRole("navigation", { name: "Resources" });

    expect(screen.getByRole("heading", { name: footerProps.owner })).toBeInTheDocument();
    expect(screen.getByText(footerProps.identityDescription)).toBeInTheDocument();
    expect(screen.getByText(footerProps.closingStatement)).toBeInTheDocument();
    expect(within(notices).getAllByRole("link").map((link) => link.textContent)).toEqual(
      footerProps.noticeLinks.map((link) => link.label)
    );
    expect(within(resources).getAllByRole("link").map((link) => link.textContent)).toEqual(
      footerProps.resourceLinks.map((link) => link.label)
    );
  });

  it("renders a stable runway sentinel and observes the visual island", () => {
    const { container } = renderFooter();
    const runway = container.querySelector(".blob-footer__runway");
    const sentinel = container.querySelector(".blob-footer__runway-sentinel");
    const island = container.querySelector(".blob-footer__island");

    expect(runway).toHaveAttribute("aria-hidden", "true");
    expect(sentinel).toBeInTheDocument();
    expect(findObserver(".blob-footer__island").observe).toHaveBeenCalledWith(island);
    expect(findObserver(".blob-footer__island").options?.threshold ?? 0).toBe(0);
  });

  it("keeps the compact dock visible before the runway sentinel is reached", () => {
    const { container } = renderFooter();

    reportIntersection(".blob-footer__runway-sentinel", {
      bottom: 696,
      isIntersecting: false,
      ratio: 0,
      top: 648
    });

    expectFooterState(container, "compact");
    expect(screen.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "false");
  });

  it("expands on downward scroll when the activation band was already fully visible", () => {
    const { container } = renderFooter();

    reportIntersection(".blob-footer__runway-sentinel", { bottom: 588, ratio: 1, top: 540 });
    expectFooterState(container, "compact");

    setRunwayRect({ bottom: 588, top: 540 });
    scrollTo(440);
    expectFooterState(container, "expanded");
  });

  it("stays compact on downward scroll while the activation band is only partially visible", () => {
    const { container } = renderFooter();

    reportIntersection(".blob-footer__runway-sentinel", { bottom: 624, ratio: 0.5, top: 576 });
    setRunwayRect({ bottom: 624, top: 576 });
    scrollTo(440);

    expectFooterState(container, "compact");
    expect(screen.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "false");
  });

  it("stays compact when a layout shift moves the full runway sentinel into view without scrolling", () => {
    const { container } = renderFooter();

    reportIntersection(".blob-footer__runway-sentinel", {
      bottom: 696,
      isIntersecting: false,
      ratio: 0,
      top: 648
    });
    expect(window.scrollY).toBe(400);
    expectFooterState(container, "compact");

    reportIntersection(".blob-footer__runway-sentinel", { bottom: 588, ratio: 1, top: 540 });

    expect(window.scrollY).toBe(400);
    expectFooterState(container, "compact");
    expect(screen.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "false");
  });

  it("stays compact when a content collapse and upward scroll clamp move the sentinel into view", () => {
    const { container } = renderFooter();

    reportIntersection(".blob-footer__runway-sentinel", {
      bottom: 696,
      isIntersecting: false,
      ratio: 0,
      top: 648
    });

    scrollTo(320);
    reportIntersection(".blob-footer__runway-sentinel", { bottom: 624, ratio: 0.5, top: 576 });
    expectFooterState(container, "compact");

    reportIntersection(".blob-footer__runway-sentinel", { bottom: 588, ratio: 1, top: 540 });

    expect(window.scrollY).toBe(320);
    expectFooterState(container, "compact");
  });

  it("does not treat ordinary upward scrolling as an upward layout shift", () => {
    const { container } = renderFooter();

    reportIntersection(".blob-footer__runway-sentinel", {
      bottom: -10,
      isIntersecting: false,
      ratio: 0,
      top: -58
    });

    scrollTo(100);
    reportIntersection(".blob-footer__runway-sentinel", { bottom: 290, ratio: 1, top: 242 });

    expectFooterState(container, "compact");
  });

  it("does not expand for a restored or programmatic downward scroll without fresh user input", () => {
    const { container } = renderFooter();

    setRunwayRect({ bottom: 588, top: 540 });
    setScrollY(440);
    fireEvent.scroll(window);

    expectFooterState(container, "compact");
    expect(screen.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "false");
  });

  it("expands inside the reserved runway without requiring the hard document bottom", () => {
    const { container } = renderFooter();

    expect(window.scrollY + window.innerHeight).toBeLessThan(document.documentElement.scrollHeight);
    enterRunwayDownward();

    expectFooterState(container, "expanded");
    expect(screen.getByRole("button", { name: "Collapse" })).toHaveAttribute("aria-expanded", "true");
    expect(container.querySelector(".blob-footer__details")).not.toHaveAttribute("inert");
    expect(window.scrollY + window.innerHeight).toBeLessThan(document.documentElement.scrollHeight);
  });

  it("keeps the same sentinel target while expanded geometry changes", () => {
    const { container } = renderFooter();
    const sentinel = container.querySelector(".blob-footer__runway-sentinel");

    enterRunwayDownward();
    reportIntersection(".blob-footer__runway-sentinel", { bottom: 570, ratio: 0.5, top: 522 });
    reportIntersection(".blob-footer__runway-sentinel", { bottom: -10, isIntersecting: false, ratio: 0, top: -58 });

    expectFooterState(container, "expanded");
    expect(container.querySelector(".blob-footer__runway-sentinel")).toBe(sentinel);
  });

  it("stays expanded when the sentinel exits above the viewport in either scroll direction", () => {
    const { container } = renderFooter();
    enterRunwayDownward();

    scrollTo(520);
    reportIntersection(".blob-footer__runway-sentinel", {
      bottom: -10,
      isIntersecting: false,
      ratio: 0,
      top: -58
    });
    expectFooterState(container, "expanded");

    scrollTo(500);
    reportIntersection(".blob-footer__runway-sentinel", {
      bottom: -10,
      isIntersecting: false,
      ratio: 0,
      top: -58
    });
    expectFooterState(container, "expanded");
  });

  it("collapses only after upward scrolling carries the full sentinel below the viewport", () => {
    const { container } = renderFooter();
    enterRunwayDownward();

    setRunwayRect({ bottom: 600, top: 552 });
    scrollTo(420);
    reportIntersection(".blob-footer__runway-sentinel", { bottom: 600, ratio: 0.01, top: 552 });
    expectFooterState(container, "expanded");

    setRunwayRect({ bottom: 648, top: 600 });
    scrollTo(400);
    reportIntersection(".blob-footer__runway-sentinel", {
      bottom: 648,
      isIntersecting: false,
      ratio: 0,
      top: 600
    });
    expectFooterState(container, "compact");
  });

  it("collapses expanded details when the visual footer island leaves the viewport", () => {
    const { container } = renderFooter();
    const details = container.querySelector<HTMLElement>(".blob-footer__details");
    enterRunwayDownward();

    reportIntersection(".blob-footer__island", {
      bottom: -10,
      isIntersecting: false,
      ratio: 0,
      top: -100
    });

    expectFooterState(container, "compact");
    expect(screen.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "false");
    expect(details).toHaveAttribute("aria-hidden", "true");
    expect(details).toHaveAttribute("inert");
  });

  it("keeps manual Collapse suppressed until the visual island exits and later re-enters", () => {
    const { container } = renderFooter();
    enterRunwayDownward();

    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    expectFooterState(container, "compact");

    setRunwayRect({ bottom: 588, top: 540 });
    scrollTo(window.scrollY + 40);
    expectFooterState(container, "compact");

    reportIntersection(".blob-footer__island", {
      bottom: -10,
      isIntersecting: false,
      ratio: 0,
      top: -100
    });
    reportIntersection(".blob-footer__island", { ratio: 1 });
    setRunwayRect({ bottom: 588, top: 540 });
    scrollTo(window.scrollY + 40);
    expectFooterState(container, "expanded");
  });

  it("lets Details override and clear manual suppression", () => {
    const { container } = renderFooter();
    enterRunwayDownward();

    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expectFooterState(container, "expanded");

    retreatRunwayUpward();
    expectFooterState(container, "compact");

    enterRunwayDownward();
    expectFooterState(container, "expanded");
  });

  it("preserves link access and moves focus safely before manual collapse", () => {
    const { container } = renderFooter();
    const toggle = screen.getByRole("button", { name: "Details" });

    fireEvent.click(toggle);
    const details = container.querySelector<HTMLElement>(".blob-footer__details");
    expect(details).toHaveAttribute("aria-hidden", "false");
    expect(within(details!).getByRole("link", { name: "Site Terms & Accuracy" })).toHaveAttribute("href", "/terms");
    expect(within(details!).getByRole("link", { name: "MIT License" })).toHaveAttribute(
      "href",
      "https://github.com/nicolasgioanni/Portfolio-New/blob/main/LICENSE"
    );

    const termsLink = within(details!).getByRole("link", { name: "Site Terms & Accuracy" });
    termsLink.focus();
    fireEvent.click(toggle);

    expect(document.activeElement).toBe(toggle);
    expectFooterState(container, "compact");
  });

  it("defers automatic collapse while details contain focus, then collapses after focus leaves", () => {
    const { container } = renderFooter();
    enterRunwayDownward();

    const termsLink = screen.getByRole("link", { name: "Site Terms & Accuracy" });
    const privacyLink = screen.getByRole("link", { name: "Privacy Notice" });
    termsLink.focus();
    retreatRunwayUpward();
    expectFooterState(container, "expanded");

    fireEvent.blur(termsLink, { relatedTarget: privacyLink });
    privacyLink.focus();
    expectFooterState(container, "expanded");

    reportIntersection(".blob-footer__runway-sentinel", { bottom: 588, ratio: 1, top: 540 });
    expectFooterState(container, "expanded");

    act(() => {
      screen.getByRole("button", { name: "Collapse" }).focus();
    });
    expectFooterState(container, "compact");
  });

  it("expands on the next downward scroll after a route reset when the sentinel is already fully visible", () => {
    const view = renderFooter();
    const previousFooter = view.container.querySelector(".blob-footer");
    enterRunwayDownward();
    expectFooterState(view.container, "expanded");

    setScrollY(0);
    navigationMock.pathname = "/privacy";
    view.rerender(<InteractiveBlobFooter {...footerProps} />);
    expectFooterState(view.container, "compact");
    expect(view.container.querySelector(".blob-footer")).not.toBe(previousFooter);

    reportIntersection(".blob-footer__runway-sentinel", { bottom: 588, ratio: 1, top: 540 });
    expectFooterState(view.container, "compact");

    setRunwayRect({ bottom: 588, top: 540 });
    scrollTo(40);
    expectFooterState(view.container, "expanded");
  });

  it("clears manual-collapse suppression when the route changes", () => {
    const view = renderFooter();
    enterRunwayDownward();

    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    setRunwayRect({ bottom: 588, top: 540 });
    scrollTo(window.scrollY + 40);
    expectFooterState(view.container, "compact");

    navigationMock.pathname = "/privacy";
    view.rerender(<InteractiveBlobFooter {...footerProps} />);
    setRunwayRect({ bottom: 588, top: 540 });
    scrollTo(window.scrollY + 40);

    expectFooterState(view.container, "expanded");
    expect(screen.getByRole("button", { name: "Collapse" })).toHaveAttribute("aria-expanded", "true");
  });

  it.each(siteRoutePaths)("starts %s in a fresh compact route scope even when old details held focus", (targetPath) => {
    navigationMock.pathname = targetPath === "/" ? "/terms" : "/";
    const view = renderFooter();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    const previousFooter = view.container.querySelector(".blob-footer");
    const previousDetails = view.container.querySelector<HTMLElement>(".blob-footer__details");
    screen.getByRole("link", { name: "Site Terms & Accuracy" }).focus();

    navigationMock.pathname = targetPath;
    view.rerender(<InteractiveBlobFooter {...footerProps} />);

    const nextFooter = view.container.querySelector(".blob-footer");
    const nextDetails = view.container.querySelector<HTMLElement>(".blob-footer__details");
    expect(nextFooter).not.toBe(previousFooter);
    expect(previousFooter).not.toBeInTheDocument();
    expect(previousDetails).not.toBeInTheDocument();
    expectFooterState(view.container, "compact");
    expect(screen.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "false");
    expect(nextDetails).toHaveAttribute("aria-hidden", "true");
    expect(nextDetails).toHaveAttribute("inert");
  });

  it("disconnects observers and removes its scroll-intent listeners", () => {
    const addEventListener = vi.spyOn(window, "addEventListener");
    const removeEventListener = vi.spyOn(window, "removeEventListener");
    const addDocumentEventListener = vi.spyOn(document, "addEventListener");
    const removeDocumentEventListener = vi.spyOn(document, "removeEventListener");
    const view = renderFooter();

    const nativeListeners = ["pointerdown", "scroll", "touchstart", "wheel"] as const;
    const listeners = new Map(
      nativeListeners.map((type) => [type, addEventListener.mock.calls.find(([eventType]) => eventType === type)?.[1]])
    );
    for (const [type, listener] of listeners) {
      expect(addEventListener).toHaveBeenCalledWith(type, listener, { passive: true });
      expect(listener).toBeTypeOf("function");
    }
    const keydownListener = addDocumentEventListener.mock.calls.find(([type]) => type === "keydown")?.[1];
    expect(keydownListener).toBeTypeOf("function");

    view.unmount();

    expect(observerRecords.length).toBeGreaterThanOrEqual(1);
    for (const record of observerRecords) expect(record.disconnect).toHaveBeenCalledOnce();
    for (const [type, listener] of listeners) {
      expect(removeEventListener).toHaveBeenCalledWith(type, listener);
    }
    expect(removeDocumentEventListener).toHaveBeenCalledWith("keydown", keydownListener);
  });
});
