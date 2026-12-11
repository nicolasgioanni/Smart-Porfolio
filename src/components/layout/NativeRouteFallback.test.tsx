import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { Component, Suspense, type ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NativeRouteFallback, NativeRouteLoading } from "@/components/layout/NativeRouteFallback";

const route = (
  <NativeRouteFallback fallback={<details><summary>Native controls</summary><p>Details</p></details>}>
    <section>Enhanced route</section>
  </NativeRouteFallback>
);

describe("NativeRouteFallback", () => {
  it("serves only native controls in server markup", () => {
    const markup = renderToString(route);
    expect(markup).toContain("Native controls");
    expect(markup).not.toContain("Enhanced route");
  });

  it("keeps native content when the initial route child suspends", async () => {
    const never = new Promise(() => {});
    function Suspended(): never { throw never; }
    const waitingRoute = (
      <NativeRouteFallback fallback={<p>Native content</p>}>
        <Suspense fallback={<NativeRouteLoading><p>Loading skeleton</p></NativeRouteLoading>}>
          <Suspended />
        </Suspense>
      </NativeRouteFallback>
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(waitingRoute);
    let root: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, waitingRoute); });
    expect(container.textContent).toContain("Native content");
    expect(container.textContent).not.toContain("Loading skeleton");
    await act(async () => root!.unmount());
    container.remove();
  });

  it("restores native content if the initial enhancement throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    function Broken(): never { throw new Error("Failed to load chunk /_next/static/chunks/feature.js"); }
    const brokenRoute = (
      <NativeRouteFallback fallback={<p>Native content</p>}><Broken /></NativeRouteFallback>
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(brokenRoute);
    let root: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, brokenRoute); });
    expect(container.textContent).toContain("Native content");
    await act(async () => root!.unmount());
    container.remove();
    log.mockRestore();
  });

  it("propagates unrelated rendering errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    function Broken(): never { throw new Error("unexpected render error"); }
    class OuterBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
      state = { failed: false };
      static getDerivedStateFromError() { return { failed: true }; }
      render() { return this.state.failed ? <p>Outer error</p> : this.props.children; }
    }
    const brokenRoute = (
      <OuterBoundary>
        <NativeRouteFallback fallback={<p>Native content</p>}><Broken /></NativeRouteFallback>
      </OuterBoundary>
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(brokenRoute);
    let root: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, brokenRoute); });
    expect(container.textContent).toContain("Outer error");
    await act(async () => root!.unmount());
    container.remove();
    log.mockRestore();
  });

  it("keeps the loading skeleton during a client navigation", () => {
    const never = new Promise(() => {});
    function Suspended(): never { throw never; }
    const view = render(
      <NativeRouteFallback fallback={<p>Native content</p>}>
        <Suspense fallback={<NativeRouteLoading><p>Loading skeleton</p></NativeRouteLoading>}>
          <Suspended />
        </Suspense>
      </NativeRouteFallback>
    );
    expect(view.getByText("Loading skeleton")).toBeInTheDocument();
    expect(view.queryByText("Native content")).not.toBeInTheDocument();
  });

  it("upgrades a disclosure that is open by default", async () => {
    const defaultOpenRoute = (
      <NativeRouteFallback fallback={<details data-native-default-open open><summary>Full quote</summary></details>}>
        <section>Enhanced route</section>
      </NativeRouteFallback>
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(defaultOpenRoute);
    let root: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, defaultOpenRoute); });
    expect(container.textContent).toContain("Enhanced route");
    await act(async () => root!.unmount());
    container.remove();
  });

  it("preserves a default-open disclosure closed before hydration", async () => {
    const defaultOpenRoute = (
      <NativeRouteFallback fallback={<details data-native-default-open open><summary>Full quote</summary></details>}>
        <section>Enhanced route</section>
      </NativeRouteFallback>
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(defaultOpenRoute);
    const details = container.querySelector("details")!;
    details.open = false;
    let root: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, defaultOpenRoute); });
    expect(container.textContent).toContain("Full quote");
    expect(details.open).toBe(false);
    await act(async () => {
      details.open = true;
      fireEvent(details, new Event("toggle"));
    });
    await waitFor(() => expect(container.textContent).toContain("Enhanced route"));
    await act(async () => root!.unmount());
    container.remove();
  });

  it("preserves a paused native video with a changed timeline", async () => {
    const videoRoute = (
      <NativeRouteFallback fallback={<video aria-label="Native video" controls />}>
        <section>Enhanced route</section>
      </NativeRouteFallback>
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(videoRoute);
    const video = container.querySelector("video")!;
    video.currentTime = 12;
    let root: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, videoRoute); });
    expect(container.querySelector("video")).toBe(video);
    expect(video.currentTime).toBe(12);
    await act(async () => {
      video.currentTime = 0;
      fireEvent.seeked(video);
    });
    await waitFor(() => expect(container.textContent).toContain("Enhanced route"));
    await act(async () => root!.unmount());
    container.remove();
  });

  it("keeps a focused native control until focus leaves", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(route);
    const summary = container.querySelector("summary")!;
    summary.focus();
    let root: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, route); });
    expect(document.activeElement).toBe(summary);
    expect(container.textContent).toContain("Native controls");
    await act(async () => { summary.blur(); });
    await waitFor(() => expect(container.textContent).toContain("Enhanced route"));
    await act(async () => root!.unmount());
    container.remove();
  });

  it("keeps an open native disclosure until it is closed after hydration", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(route);
    const details = container.querySelector("details")!;
    details.open = true;
    let root: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, route); });
    expect(container.textContent).toContain("Native controls");
    await act(async () => {
      details.open = false;
      fireEvent(details, new Event("toggle"));
    });
    await waitFor(() => expect(container.textContent).toContain("Enhanced route"));
    await act(async () => root!.unmount());
    container.remove();
  });
});
