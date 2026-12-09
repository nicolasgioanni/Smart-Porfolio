"use client";

import { useEffect, useState } from "react";

export function useEmailCodeCooldown(active: boolean) {
  const [deadline, setDeadline] = useState(0);
  const [secondsRemaining, setSecondsRemaining] = useState(0);

  useEffect(() => {
    if (!deadline || !active) return;
    const update = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsRemaining(remaining);
      if (remaining === 0) window.clearInterval(interval);
    };
    const interval = window.setInterval(update, 1000);
    const initial = window.setTimeout(update, 0);
    return () => { window.clearInterval(interval); window.clearTimeout(initial); };
  }, [active, deadline]);

  function start(value: string | null) {
    const numeric = value ? Number(value) : 0;
    const seconds = value && !Number.isFinite(numeric) ? (Date.parse(value) - Date.now()) / 1000 : numeric;
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    setDeadline(Date.now() + seconds * 1000);
    setSecondsRemaining(Math.ceil(seconds));
  }

  function reset() {
    setDeadline(0);
    setSecondsRemaining(0);
  }

  return { isActive: () => Date.now() < deadline, reset, secondsRemaining, start };
}
