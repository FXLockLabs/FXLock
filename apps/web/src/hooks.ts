import { useCallback, useEffect, useRef, useState } from "react";

/** Loads `fn` now and every `intervalMs`; `reload()` forces a refresh. */
export function usePoll<T>(fn: (() => Promise<T>) | null, intervalMs: number, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const reload = useCallback(async () => {
    if (!fnRef.current) return;
    try {
      setData(await fnRef.current());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    setData(null);
    if (!fn) return;
    void reload();
    const t = setInterval(reload, intervalMs);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, reload, ...deps]);

  /** Optimistic local update; the next reload replaces it with server data. */
  const mutate = useCallback((fn: (d: T | null) => T | null) => setData(fn), []);

  return { data, error, reload, mutate };
}

/** Current unix time in seconds, ticking every second. */
export function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}
