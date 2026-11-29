"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Lightweight cross-panel sync: re-fetches the current server-rendered page on an interval
 * while the tab is visible, and immediately when the tab regains focus. No WebSockets needed.
 */
export function AutoRefresh({ intervalMs = 10_000 }: { intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const t = setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, intervalMs]);
  return null;
}
