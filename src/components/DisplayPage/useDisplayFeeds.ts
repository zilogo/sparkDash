import { useEffect, useRef, useState } from "react";

/**
 * Poll a read-only endpoint while the page is visible. The last good value is kept
 * when a poll fails, so one hiccup never blanks a panel; `null` means "not loaded yet".
 */
export function usePolled<T>(fetcher: () => Promise<T>, intervalMs: number): T | null {
  const [value, setValue] = useState<T | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const load = async () => {
      try {
        const next = await fetcherRef.current();
        if (!cancelled) setValue(next);
      } catch {
        /* keep the previous value; the footer shows whether the snapshot is connected */
      }
    };
    const start = () => {
      if (timer == null) timer = setInterval(() => void load(), intervalMs);
    };
    const stop = () => {
      if (timer != null) clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else {
        void load();
        start();
      }
    };
    void load();
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs]);
  return value;
}

/** A clock for display only, refreshed every second. */
export function useClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Aggregation clock: 15 s is plenty for "today" and the hourly windows and keeps re-rollups cheap. */
export function useAggregationClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
