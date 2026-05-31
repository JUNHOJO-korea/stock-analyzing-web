import { useEffect, useState, useCallback } from "react";

const KEY = "watchlist:v1";

function read(): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === "string");
    return [];
  } catch {
    return [];
  }
}

function write(list: string[]) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function useWatchlist() {
  const [list, setList] = useState<string[]>(() => read());

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) setList(read());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const add = useCallback((ticker: string) => {
    const t = ticker.trim().toUpperCase();
    if (!t) return;
    setList((prev) => {
      if (prev.includes(t)) return prev;
      const next = [t, ...prev].slice(0, 30);
      write(next);
      return next;
    });
  }, []);

  const remove = useCallback((ticker: string) => {
    const t = ticker.trim().toUpperCase();
    setList((prev) => {
      const next = prev.filter((x) => x !== t);
      write(next);
      return next;
    });
  }, []);

  const toggle = useCallback((ticker: string) => {
    const t = ticker.trim().toUpperCase();
    setList((prev) => {
      const next = prev.includes(t) ? prev.filter((x) => x !== t) : [t, ...prev].slice(0, 30);
      write(next);
      return next;
    });
  }, []);

  const has = useCallback((ticker: string) => list.includes(ticker.trim().toUpperCase()), [list]);

  return { list, add, remove, toggle, has };
}
