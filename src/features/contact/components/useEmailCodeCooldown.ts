"use client";

import { useEffect, useRef, useState } from "react";
import { retryAfterSeconds } from "./contactRequest";

export function useEmailCodeCooldown(active: boolean) {
  const [deadline, setDeadline] = useState(0);
  const deadlineRef = useRef(0);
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
    const seconds = retryAfterSeconds(value);
    if (seconds === null) return;
    const nextDeadline = Date.now() + seconds * 1000;
    deadlineRef.current = nextDeadline;
    setDeadline(nextDeadline);
    setSecondsRemaining(Math.ceil(seconds));
  }

  function reset() {
    deadlineRef.current = 0;
    setDeadline(0);
    setSecondsRemaining(0);
  }

  return { isActive: () => Date.now() < deadlineRef.current, reset, secondsRemaining, start };
}
