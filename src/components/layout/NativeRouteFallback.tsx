"use client";

import { Component, createContext, useCallback, useContext, useRef, useSyncExternalStore, type ReactNode } from "react";
import { isChunkLoadError } from "@/components/layout/chunkRecovery";

type NativeRouteFallbackProps = {
  children: ReactNode;
  fallback: ReactNode;
};

const serverSnapshot = () => false;
const NativeRouteContext = createContext<ReactNode>(null);

class NativeRouteErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      if (this.props.fallback == null || !isChunkLoadError(this.state.error)) throw this.state.error;
      return this.props.fallback;
    }
    return this.props.children;
  }
}

/** Loading boundaries use native content only during an initial document upgrade. */
export function NativeRouteLoading({ children }: { children: ReactNode }) {
  const fallback = useContext(NativeRouteContext);
  return fallback ?? children;
}

/**
 * Serve usable native controls until this boundary hydrates. Client-side route
 * transitions start with the regular child, preserving its loading boundary.
 * Delay replacement while someone is using the native view.
 */
export function NativeRouteFallback({ children, fallback }: NativeRouteFallbackProps) {
  const fallbackRef = useRef<HTMLDivElement>(null);
  const getSnapshot = useCallback(() => {
    const root = fallbackRef.current;
    if (!root) return true;
    return !root.contains(document.activeElement)
      && !root.querySelector(
        "details[open]:not([data-native-default-open]), details[data-native-default-open]:not([open])"
      )
      && !Array.from(root.querySelectorAll<HTMLMediaElement>("video, audio")).some((media) => (
        !media.paused || media.currentTime > 0 || media.muted || media.volume !== 1 || media.playbackRate !== 1
      ));
  }, []);
  const subscribe = useCallback((notify: () => void) => {
    const root = fallbackRef.current;
    if (!root) return () => {};
    // focusout fires before activeElement changes; check again on the next task.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      clearTimeout(timer);
      timer = setTimeout(notify, 0);
    };
    const events = ["focusout", "toggle", "pause", "ended", "seeked", "volumechange", "ratechange"];
    for (const event of events) root.addEventListener(event, onChange, true);
    return () => {
      clearTimeout(timer);
      for (const event of events) root.removeEventListener(event, onChange, true);
    };
  }, []);
  const enhanced = useSyncExternalStore(subscribe, getSnapshot, serverSnapshot);

  const initialDocument = useRef(!enhanced);
  if (!enhanced) return <div ref={fallbackRef} style={{ display: "contents" }}>{fallback}</div>;

  const nativeFallback = initialDocument.current ? fallback : null;
  return (
    <NativeRouteContext.Provider value={nativeFallback}>
      <NativeRouteErrorBoundary fallback={nativeFallback}>{children}</NativeRouteErrorBoundary>
    </NativeRouteContext.Provider>
  );
}
